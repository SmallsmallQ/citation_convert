# 法学引注转换工作台

依据《法学引注手册（第二版）》整理与转换法学文献引注，界面与交互对齐 [smallsmallq.com](https://www.smallsmallq.com) 设计体系，支持浅色 / 深色 / 跟随系统三态主题。

## 核心能力

- **本地确定性规则优先**：常见中文专著/译著（自动规范六角括号 `〔〕`）、期刊、集刊、报纸、学位论文、法律法规、发文字号、司法案例（自动校正“法院 + 案号 + 文书类型”顺序）、微信公众号与标准英日文献均在本地秒级完成，无需 API 密钥。
- **知网 GB/T 7714 双向互转**：支持直接粘贴知网导出的 `[J]`、`[M]`、`[D]`、`[N]`、`[C]//` 题录一键转为《法学引注手册（第二版）》脚注，或反向导出 GB/T 7714-2015 与《中国社会科学》体例。
- **Zotero CSL 多语种精确引擎**：内置《法学引注手册（第二版）》原生 CSL 样式与中、英、德、法、日五语种词库。支持拖拽导入 JSON、一键智能识别语种、实时预览引注、同文献多页码重复引用及字段完整性诊断。
- **优雅降级与自定义密钥**：支持 DeepSeek / Gemini 辅助解析疑难文献及纯本地离线模式；当服务端未配置密钥或网络异常时，已命中的本地规则结果完整保留，其余条目安全降级为基础标点清理。
- **Word 斜体富文本与工作台管理**：支持粘贴至 Word / WPS 自动保留外文斜体的富文本复制、单条行内编辑、原文对照核对、`⌘K` 体例速查面板、去重、清空撤销，以及 TXT / Markdown / Word HTML 导出。
- **核心期刊等级核验**：集成 easyScholar 接口（带服务端文件级持久化缓存 + 浏览器 `localStorage` 双层去重缓存与 QPS 节流），自动标注 CLSCI、南大核心、北大核心、SSCI 及负面预警信息，同一刊物无需重复请求。

## 本地运行与构建

```sh
npm install
npm run dev
```

可选服务端环境变量写入 `.env.local`（也可在页面右上角“引擎与接口设置”中本地填入密钥）：

```env
DEEPSEEK_API_KEY=your_deepseek_key
EASY_SCHOLAR_SECRET=your_easyscholar_secret
GEMINI_API_KEY=your_gemini_key
```

验证与构建：

```sh
npm run verify-samples
npm run verify-csl
npm run build
```

## 样式与词库许可

- `styles/legal-manual.csl`：《法学引注手册（第二版，多语言，重复引用不省略，标注页码）》，作者 Zeping Lee，采用 CC BY-SA 3.0 许可发布。
- `styles/locales/`：来自 [CSL 官方语言库](https://github.com/citation-style-language/locales)（CC BY-SA 3.0），由 [citeproc-js](https://github.com/Juris-M/citeproc-js) 驱动。
