#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

REMOTE_HOST="${DEPLOY_HOST:-yun}"
REMOTE_DIR="${DEPLOY_DIR:-/opt/citation-convert}"
PUBLIC_HEALTH_URL="${DEPLOY_HEALTH_URL:-https://cn.smallsmallq.com/cite/healthz}"

MODE="auto" # auto | fe | be | full
SKIP_VERIFY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --fe|--frontend)
      MODE="fe"
      shift
      ;;
    --be|--backend)
      MODE="be"
      shift
      ;;
    --full|-f)
      MODE="full"
      shift
      ;;
    --skip-verify)
      SKIP_VERIFY=1
      shift
      ;;
    -h|--help)
      cat <<'EOF'
用法: ./deploy.sh [选项]

默认无参数运行即为【智能增量一键部署】：
  - 执行本地规则、CSL 与 easyScholar 缓存回归校验
  - 构建前端静态产物 dist/ 并校验无密钥泄漏
  - 增量同步 dist/、api/、server/ 至云服务器 (保留远端 data/ 持久化缓存)
  - 后端变更时自动平滑重启 citation-convert.service 并执行本地 + 公网健康检查

可选参数:
  --fe, --frontend   仅构建并同步前端静态资源
  --be, --backend    仅同步后端代码并按需重启服务
  --full, -f         全量重构建 + 同步 + 强制重启后端服务
  --skip-verify      跳过本地回归测试脚本
  -h, --help         查看帮助说明
EOF
      exit 0
      ;;
    *)
      echo "[ERROR] 未知参数: $1"
      exit 1
      ;;
  esac
done

SSH_CTL="/tmp/ssh-cite-%r@%h:%p"
SSH_OPTS="-o BatchMode=yes -o ControlMaster=auto -o ControlPath=${SSH_CTL} -o ControlPersist=10m"
export RSYNC_RSH="ssh ${SSH_OPTS}"

printf "\033[1;34m==> 法学引注转换工作台 · 一键部署 (%s -> %s:%s)\033[0m\n" "$MODE" "$REMOTE_HOST" "$REMOTE_DIR"

if [[ "$SKIP_VERIFY" -eq 0 ]]; then
  echo "==> [校验] 运行本地样例、CSL 与缓存回归测试..."
  npm run verify-samples
  npm run verify-csl
  npm run verify-cache
fi

# shellcheck disable=SC2086
ssh $SSH_OPTS "$REMOTE_HOST" "install -d -m 0755 '${REMOTE_DIR}/dist' && install -d -m 0750 -o www -g www '${REMOTE_DIR}/data'"

if [[ "$MODE" != "be" ]]; then
  echo "==> [前端] 正在执行类型检查与 Vite 构建..."
  npm run build

  if grep -rqE 'sk-[A-Za-z0-9]{20,}' "$ROOT_DIR/dist/"; then
    echo "[ERROR] 检测到 dist/ 构建产物中疑似包含密钥字符串，已中止部署！"
    exit 1
  fi

  echo "==> [前端] 正在增量同步 dist/..."
  rsync -azci --delete \
    --chmod=Du=rwx,Dg=rx,Do=rx,Fu=rw,Fg=r,Fo=r \
    "$ROOT_DIR/dist/" "${REMOTE_HOST}:${REMOTE_DIR}/dist/" >/dev/null
fi

NEED_RESTART=0
if [[ "$MODE" != "fe" ]]; then
  echo "==> [后端] 正在增量同步 api/ 与 server/..."
  BE_OUT="$(rsync -azci --delete \
    --chmod=Du=rwx,Dg=rx,Do=rx,Fu=rw,Fg=r,Fo=r \
    "$ROOT_DIR/api" "$ROOT_DIR/server" "$ROOT_DIR/package.json" \
    "${REMOTE_HOST}:${REMOTE_DIR}/")"

  if [[ -n "$(printf '%s\n' "$BE_OUT" | grep -E '^[<>ch*]' || true)" ]]; then
    NEED_RESTART=1
  fi
fi

if [[ "$MODE" == "full" ]]; then
  NEED_RESTART=1
fi

if [[ "$NEED_RESTART" -eq 1 ]]; then
  echo "==> [远端] 正在重启 citation-convert.service 并等待健康检查..."
  # shellcheck disable=SC2086
  ssh $SSH_OPTS "$REMOTE_HOST" "
    systemctl restart citation-convert.service &&
    for _ in \$(seq 1 25); do
      curl -fsS http://127.0.0.1:30030/healthz >/dev/null 2>&1 && exit 0
      sleep 0.4
    done
    systemctl status citation-convert.service --no-pager -n 25
    exit 1
  "
else
  echo "==> [远端] 后端无改动，保持在线零停机运行"
fi

echo "==> [验收] 检查公网 HTTPS 健康探针: ${PUBLIC_HEALTH_URL}"
curl -fsS "${PUBLIC_HEALTH_URL}"
echo ""
printf "\033[1;32m✓ 部署完成！访问地址: https://cn.smallsmallq.com/cite/\033[0m\n"
