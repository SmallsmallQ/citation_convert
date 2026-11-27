import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AIProvider,
  Citation,
  CitationStyle,
  CustomApiSettings,
  TargetLanguage,
  ThemeMode,
} from './types';
import { formatCitationByRules, splitInputLines } from './services/citationRules.js';
import { PROVIDER_LABELS, STYLE_LABELS, STYLE_SHORT_LABELS } from './constants';
import QuickGuideModal from './components/QuickGuideModal';
import ApiSettingsModal from './components/ApiSettingsModal';
import './app.css';

const CslEditor = lazy(() => import('./components/CslEditor'));

const STORAGE_KEY = 'law_citation_v10';
const THEME_KEY = 'smallq_citation_theme';
const API_SETTINGS_KEY = 'smallq_citation_api_v1';

const PRESET_EXAMPLES = {
  mixed: `Charles A.Reich,The New Property,73 Yale Law Journal 733,737-738(1964).
申卫星、刘云：《法学研究新范式：计算法学的内涵、范畴与方法》,载《法学研究》2020年第5期，第12页。
[德]卡尔·拉伦茨：《法学方法论》,陈爱娥译,商务印书馆2003年版，第25页。
《民法典》第1224条第1款。`,
  cnki: `[1]申卫星,刘云.法学研究新范式：计算法学的内涵、范畴与方法[J].法学研究,2020,42(05):3-23.
[2]王名扬.美国行政法[M].北京:中国法制出版社,1995:18.
[3]李松锋.游走在上帝与凯撒之间[D].北京:中国政法大学博士学位论文,2013:30.
[4]张文显.推进法治中国建设[N].人民日报,2024-10-12(09).`,
  cases: `包郑照等诉苍南县人民政府强制拆除房屋案，浙江省高级人民法院民事判决书，(1988)浙法民上字7号。
荣宝英诉王阳、永诚财产保险股份有限公司江阴支公司机动车交通事故责任纠纷案，最高人民法院指导案例24号(2014年)。
《国务院关于在全国建立农村最低生活保障制度的通知》(国发[2007]19号),第四节。
刘松山：《失信惩戒立法的三大问题》,载微信公众号“中国法律评论”2019年11月19日，https://mp.weixin.qq.com/s/example。`,
};

function loadHistory(): Citation[] {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(data)
      ? data
          .filter(
            (item) =>
              item &&
              typeof item.id === 'string' &&
              typeof item.formatted === 'string' &&
              typeof item.original === 'string',
          )
          .slice(0, 200)
      : [];
  } catch {
    return [];
  }
}

function loadApiSettings(): CustomApiSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(API_SETTINGS_KEY) || '{}');
    return {
      deepseekKey: typeof raw.deepseekKey === 'string' ? raw.deepseekKey : '',
      geminiKey: typeof raw.geminiKey === 'string' ? raw.geminiKey : '',
      enableRankLookup: raw.enableRankLookup !== false,
    };
  } catch {
    return { deepseekKey: '', geminiKey: '', enableRankLookup: true };
  }
}

const cleanPlainText = (text: string) => text.replace(/\*([^*]+)\*/g, '$1');

const escapeHtml = (str: string) =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const toRichHtmlLine = (markdownText: string) =>
  markdownText
    .split(/(\*[^*]+\*)/g)
    .map((part) =>
      part.startsWith('*') && part.endsWith('*')
        ? `<i>${escapeHtml(part.slice(1, -1))}</i>`
        : escapeHtml(part),
    )
    .join('');

function FormattedText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*[^*]+\*)/g).map((part, index) =>
        part.startsWith('*') && part.endsWith('*') ? (
          <i key={index}>{part.slice(1, -1)}</i>
        ) : (
          <React.Fragment key={index}>{part}</React.Fragment>
        ),
      )}
    </>
  );
}

function downloadFile(content: string, extension: string, mime = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `法学引注_${new Date().toLocaleDateString('sv-SE')}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const SOURCE_BADGES: Record<string, { label: string; cls: string }> = {
  rules: { label: '本地规则', cls: 'source-rules' },
  csl: { label: 'CSL 引擎', cls: 'source-csl' },
  ai: { label: 'AI 辅助', cls: 'source-ai' },
  fallback: { label: '基础清理', cls: 'source-fallback' },
};

export default function App() {
  const [mode, setMode] = useState<'text' | 'csl'>('text');
  const [cslOpened, setCslOpened] = useState(false);
  const [input, setInput] = useState('');
  const [style, setStyle] = useState<CitationStyle>(CitationStyle.LEGAL);
  const [provider, setProvider] = useState<AIProvider>(AIProvider.DEEPSEEK);
  const [isLoading, setIsLoading] = useState(false);
  const [history, setHistory] = useState<Citation[]>(loadHistory);
  const [error, setError] = useState('');
  const [aiBanner, setAiBanner] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'warnings' | 'ranked'>('all');
  const [docTypeFilter, setDocTypeFilter] = useState('all');
  const [numbered, setNumbered] = useState(false);
  const [undo, setUndo] = useState<Citation[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [guideOpen, setGuideOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiSettings, setApiSettings] = useState<CustomApiSettings>(loadApiSettings);
  const [scrolled, setScrolled] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {}
    return 'system';
  });

  const resultRef = useRef<HTMLElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setNotice(msg);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setNotice(''), 2200);
  }, []);

  // Sync theme to documentElement + meta theme-color
  const applyThemeDom = useCallback((nextMode: ThemeMode) => {
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const isDark = nextMode === 'dark' || (nextMode === 'system' && prefersDark);
    if (isDark) {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    const meta = document.getElementById('theme-color-meta');
    if (meta) meta.setAttribute('content', isDark ? '#12151a' : '#f8fafc');
  }, []);

  useEffect(() => {
    applyThemeDom(themeMode);
    try {
      localStorage.setItem(THEME_KEY, themeMode);
    } catch {}
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const listener = () => {
      if (themeMode === 'system') applyThemeDom('system');
    };
    media?.addEventListener?.('change', listener);
    return () => media?.removeEventListener?.('change', listener);
  }, [themeMode, applyThemeDom]);

  const cycleTheme = (e: React.MouseEvent<HTMLButtonElement>) => {
    const next: ThemeMode =
      themeMode === 'system' ? 'light' : themeMode === 'light' ? 'dark' : 'system';
    const doc = document as any;
    if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setThemeMode(next);
      return;
    }
    const x = e.clientX;
    const y = e.clientY;
    const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const transition = doc.startViewTransition(() => {
      applyThemeDom(next);
      setThemeMode(next);
    });
    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`],
          },
          {
            duration: 380,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      })
      .catch(() => {});
  };

  // Sticky header shadow & global Cmd+K shortcut
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGuideOpen((v) => !v);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(0, 200)));
    } catch {
      setError('浏览器本地存储空间不足，本次记录无法持久保存，请及时导出。');
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(API_SETTINGS_KEY, JSON.stringify(apiSettings));
    } catch {}
  }, [apiSettings]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  // Live pre-flight analysis of current input lines
  const preflight = useMemo(() => {
    const lines = splitInputLines(input);
    if (!lines.length) return { total: 0, localMatched: 0 };
    let localMatched = 0;
    for (const line of lines.slice(0, 200)) {
      if (formatCitationByRules(line, style).usedLocalRules) {
        localMatched += 1;
      }
    }
    return { total: lines.length, localMatched };
  }, [input, style]);

  const addResults = (results: Citation[]) => {
    setHistory((prev) => [...results, ...prev].slice(0, 200));
    setUndo([]);
    setSearch('');
    setFilterMode('all');
    setDocTypeFilter('all');
    showToast(`已生成 ${results.length} 条规范引注`);
    if (window.innerWidth <= 900) {
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    }
  };

  const convert = async (overrideInput?: string) => {
    const rawText = typeof overrideInput === 'string' ? overrideInput : input;
    if (!rawText.trim() || isLoading) return;
    const lines = splitInputLines(rawText);
    if (lines.length > 200) {
      setError('单次最多转换 200 条文献，请分批粘贴处理。');
      return;
    }
    setIsLoading(true);
    setError('');
    setAiBanner('');
    try {
      const { processCitationBatch } = await import('./services/aiService');
      const { items, aiNotice } = await processCitationBatch(
        rawText,
        TargetLanguage.ZH,
        style,
        provider,
        apiSettings,
      );
      if (aiNotice) setAiBanner(aiNotice);
      addResults(
        items.map((result, index) => ({
          id: crypto.randomUUID(),
          original: lines[index],
          formatted: result.text,
          level: result.level,
          pubName: result.pubName,
          docType: result.docType,
          docTypeLabel: result.docTypeLabel,
          rankDetail: result.rankDetail,
          source: result.source,
          warnings: result.warnings,
          style,
          provider,
          timestamp: Date.now(),
        })),
      );
    } catch (err) {
      setError((err as Error).message || '转换失败，请稍后重试。');
    } finally {
      setIsLoading(false);
    }
  };

  const copyFormatted = async (markdownLines: string[], rich = true) => {
    if (!markdownLines.length) return;
    const plain = markdownLines.map((line) => cleanPlainText(line)).join('\n');
    try {
      if (rich && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const htmlBody = markdownLines
          .map(
            (line) =>
              `<p style="margin:0 0 4pt;line-height:1.6;font-family:'Songti SC',SimSun,'Times New Roman',serif;font-size:10.5pt;">${toRichHtmlLine(line)}</p>`,
          )
          .join('');
        const item = new ClipboardItem({
          'text/plain': new Blob([plain], { type: 'text/plain' }),
          'text/html': new Blob([htmlBody], { type: 'text/html' }),
        });
        await navigator.clipboard.write([item]);
        showToast(markdownLines.length > 1 ? `已复制 ${markdownLines.length} 条富文本（Word 自动保留斜体）` : '已复制（支持 Word 斜体）');
        return;
      }
      await navigator.clipboard.writeText(plain);
      showToast(markdownLines.length > 1 ? `已复制 ${markdownLines.length} 条纯文本` : '已复制纯文本');
    } catch {
      try {
        await navigator.clipboard.writeText(plain);
        showToast('已复制纯文本');
      } catch {
        setError('浏览器剪贴板受限，请使用导出功能或手动选中文字复制。');
      }
    }
  };

  const availableDocTypes = useMemo(() => {
    const labels = new Set<string>();
    history.forEach((item) => {
      if (item.docTypeLabel) labels.add(item.docTypeLabel);
    });
    return Array.from(labels);
  }, [history]);

  const warningCount = useMemo(() => history.filter((item) => item.warnings?.length).length, [history]);
  const rankedCount = useMemo(
    () => history.filter((item) => item.rankDetail?.tags?.length).length,
    [history],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history.filter((item) => {
      if (filterMode === 'warnings' && !item.warnings?.length) return false;
      if (filterMode === 'ranked' && !item.rankDetail?.tags?.length) return false;
      if (docTypeFilter !== 'all' && item.docTypeLabel !== docTypeFilter) return false;
      if (!q) return true;
      return `${item.formatted} ${item.original} ${item.docTypeLabel || ''} ${item.pubName || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [history, filterMode, docTypeFilter, search]);

  const buildExportLines = (keepMarkdown = true) =>
    filtered.map(
      (item, index) =>
        `${numbered ? `〔${index + 1}〕` : ''}${keepMarkdown ? item.formatted : cleanPlainText(item.formatted)}`,
    );

  const exportWordHtml = () => {
    const rows = buildExportLines(true)
      .map(
        (line) =>
          `<p style="margin:0 0 6pt;line-height:1.75;font-family:'Songti SC',SimSun,'Times New Roman',serif;font-size:10.5pt;">${toRichHtmlLine(line)}</p>`,
      )
      .join('\n');
    const doc = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>法学引注导出</title></head><body style="max-width:760px;margin:32px auto;padding:0 20px;">${rows}</body></html>`;
    downloadFile(doc, 'html', 'text/html;charset=utf-8');
    showToast('已导出 Word 兼容 HTML 文件');
  };

  const deduplicateHistory = () => {
    const seen = new Set<string>();
    const unique: Citation[] = [];
    for (const item of history) {
      const key = cleanPlainText(item.formatted).trim();
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(item);
      }
    }
    const removed = history.length - unique.length;
    if (removed > 0) {
      setHistory(unique);
      showToast(`已合并移除 ${removed} 条重复引注`);
    } else {
      showToast('当前列表没有重复引注');
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startEditing = (item: Citation) => {
    setEditingId(item.id);
    setEditingDraft(item.formatted);
  };

  const saveEdit = (id: string) => {
    if (!editingDraft.trim()) return;
    setHistory((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, formatted: editingDraft.trim(), edited: true } : item,
      ),
    );
    setEditingId(null);
    showToast('已保存引注修改');
  };

  const themeLabel =
    themeMode === 'system' ? '主题：系统' : themeMode === 'light' ? '主题：浅色' : '主题：深色';

  return (
    <div className="site-shell">
      <header className={`site-header ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="header-inner">
          <div className="header-left">
            <a className="brand-link" href="https://www.smallsmallq.com" target="_blank" rel="noreferrer" title="访问小Q的个人网站">
              <span className="brand-logo" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M5 4.5h9.5a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3v-12Z" />
                  <path d="M9 9h5M9 12.5h5M9 16h3" strokeLinecap="round" />
                </svg>
              </span>
              <span className="brand-titles">
                <span className="brand-main">法学引注工作台</span>
                <span className="brand-sub">smallsmallq.com</span>
              </span>
            </a>

            <nav className="primary-nav" aria-label="主导航">
              <button
                type="button"
                className={`nav-pill ${mode === 'text' ? 'active' : ''}`}
                onClick={() => setMode('text')}
              >
                文本转换
              </button>
              <button
                type="button"
                className={`nav-pill ${mode === 'csl' ? 'active' : ''}`}
                onClick={() => {
                  setCslOpened(true);
                  setMode('csl');
                }}
              >
                CSL 精确引注
              </button>
              <button type="button" className="nav-pill" onClick={() => setGuideOpen(true)}>
                体例速查
              </button>
              <span className="nav-divider" aria-hidden="true" />
              <a className="nav-pill external" href="https://www.smallsmallq.com" target="_blank" rel="noreferrer">
                主站首页
              </a>
              <a className="nav-pill external" href="https://www.smallsmallq.com/projects" target="_blank" rel="noreferrer">
                项目工具箱
              </a>
              <a className="nav-pill external" href="https://law.smallsmallq.com" target="_blank" rel="noreferrer">
                法律知识分享
              </a>
            </nav>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="search-trigger"
              onClick={() => setGuideOpen(true)}
              title="查阅《法学引注手册（第二版）》体例速查 (⌘K)"
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <circle cx="9" cy="9" r="5.8" />
                <path d="m16.5 16.5-3.1-3.1" strokeLinecap="round" />
              </svg>
              <span>速查</span>
              <kbd>⌘K</kbd>
            </button>

            <button
              type="button"
              className={`action-icon-btn ${apiSettings.deepseekKey || apiSettings.geminiKey ? 'has-dot' : ''}`}
              onClick={() => setSettingsOpen(true)}
              title="引擎与 API 密钥设置"
              aria-label="引擎与 API 密钥设置"
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <path d="M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
                <path d="M16.2 12.2a1.4 1.4 0 0 0 .28 1.54l.05.05a1.7 1.7 0 1 1-2.4 2.4l-.05-.05a1.4 1.4 0 0 0-1.54-.28 1.4 1.4 0 0 0-.85 1.28v.15a1.7 1.7 0 0 1-3.4 0v-.08a1.4 1.4 0 0 0-.91-1.28 1.4 1.4 0 0 0-1.54.28l-.05.05a1.7 1.7 0 1 1-2.4-2.4l.05-.05a1.4 1.4 0 0 0 .28-1.54 1.4 1.4 0 0 0-1.28-.85h-.15a1.7 1.7 0 0 1 0-3.4h.08a1.4 1.4 0 0 0 1.28-.91 1.4 1.4 0 0 0-.28-1.54l-.05-.05a1.7 1.7 0 1 1 2.4-2.4l.05.05a1.4 1.4 0 0 0 1.54.28h.06a1.4 1.4 0 0 0 .85-1.28v-.15a1.7 1.7 0 0 1 3.4 0v.08a1.4 1.4 0 0 0 .85 1.28 1.4 1.4 0 0 0 1.54-.28l.05-.05a1.7 1.7 0 1 1 2.4 2.4l-.05.05a1.4 1.4 0 0 0-.28 1.54v.06a1.4 1.4 0 0 0 1.28.85h.15a1.7 1.7 0 0 1 0 3.4h-.08a1.4 1.4 0 0 0-1.28.85Z" />
              </svg>
            </button>

            <button
              type="button"
              className="action-icon-btn dark-toggle"
              onClick={cycleTheme}
              title={`${themeLabel}（点击切换）`}
              aria-label={`${themeLabel}（点击切换）`}
            >
              {themeMode === 'light' ? (
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                  <circle cx="10" cy="10" r="3.6" />
                  <path d="M10 2.2v1.8M10 16v1.8M3.8 10H2M18 10h-1.8M5.1 5.1 3.8 3.8M16.2 16.2l-1.3-1.3M14.9 5.1l1.3-1.3M3.8 16.2l1.3-1.3" strokeLinecap="round" />
                </svg>
              ) : themeMode === 'dark' ? (
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                  <path d="M15.8 12.6A6.5 6.5 0 0 1 7.4 4.2a6.6 6.6 0 1 0 8.4 8.4Z" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                  <rect x="2.5" y="3.5" width="15" height="10.5" rx="2" />
                  <path d="M7 17h6M10 14v3" strokeLinecap="round" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="page-main">
        <section className="hero-banner" aria-label="工具简介">
          <div className="hero-copy">
            <span className="eyebrow-text">LEGAL CITATION STUDIO · 法学引注手册（第二版）</span>
            <h1 className="hero-heading">
              法学文献引注整理与 <span className="highlight-text">多体例智能转换</span>
            </h1>
            <p className="hero-desc">
              内置本地确定性规则与 Zotero 原生 CSL 五语种引擎，支持知网 GB/T 7714 文献秒级互转、司法案例与发文字号规范校正、Word 斜体富文本复制及期刊核心等级核验。
            </p>
          </div>

          <div className="hero-presets">
            <span className="preset-caption">快速体验示例：</span>
            <div className="preset-chips">
              <button
                type="button"
                className="pill-chip"
                onClick={() => {
                  setMode('text');
                  setInput(PRESET_EXAMPLES.mixed);
                }}
              >
                中英法条综合
              </button>
              <button
                type="button"
                className="pill-chip"
                onClick={() => {
                  setMode('text');
                  setStyle(CitationStyle.LEGAL);
                  setInput(PRESET_EXAMPLES.cnki);
                }}
              >
                知网 GB/T 转法学脚注
              </button>
              <button
                type="button"
                className="pill-chip"
                onClick={() => {
                  setMode('text');
                  setStyle(CitationStyle.LEGAL);
                  setInput(PRESET_EXAMPLES.cases);
                }}
              >
                案例·文号·公众号
              </button>
            </div>
          </div>
        </section>

        <div className="workspace-grid">
          {/* Left Studio Panel */}
          <section className="surface-card input-studio" aria-label="文献输入与配置">
            <div className="segmented-tabs" role="tablist" aria-label="输入方式">
              <button
                id="text-tab"
                type="button"
                role="tab"
                aria-controls="text-panel"
                aria-selected={mode === 'text'}
                className={mode === 'text' ? 'active' : ''}
                onClick={() => setMode('text')}
              >
                <span>文本批量转换</span>
                <small>规则 + AI</small>
              </button>
              <button
                id="csl-tab"
                type="button"
                role="tab"
                aria-controls="csl-panel"
                aria-selected={mode === 'csl'}
                className={mode === 'csl' ? 'active' : ''}
                onClick={() => {
                  setCslOpened(true);
                  setMode('csl');
                }}
              >
                <span>Zotero CSL 精确引注</span>
                <small>五语种免密钥</small>
              </button>
            </div>

            <div id="text-panel" role="tabpanel" aria-labelledby="text-tab" hidden={mode !== 'text'} className="studio-body">
              <div className="config-grid">
                <label className="field-block">
                  <span className="field-label">目标引注体例</span>
                  <select
                    value={style}
                    disabled={isLoading}
                    onChange={(e) => setStyle(e.target.value as CitationStyle)}
                  >
                    {Object.entries(STYLE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field-block">
                  <span className="field-label">识别与兜底引擎</span>
                  <select
                    value={provider}
                    disabled={isLoading}
                    onChange={(e) => setProvider(e.target.value as AIProvider)}
                  >
                    {Object.entries(PROVIDER_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="code-block-shell input-shell">
                <div className="code-block-header">
                  <label htmlFor="citation-input" className="shell-title">
                    RAW CITATIONS · 原始文献（每行一条）
                  </label>
                  <div className="shell-actions">
                    <button
                      type="button"
                      className="link-btn"
                      disabled={isLoading}
                      onClick={() => setInput(PRESET_EXAMPLES.cnki)}
                    >
                      载入知网示例
                    </button>
                    {input && (
                      <button
                        type="button"
                        className="link-btn muted"
                        disabled={isLoading}
                        onClick={() => {
                          setInput('');
                          setError('');
                        }}
                      >
                        清空
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  id="citation-input"
                  className="citation-textarea"
                  value={input}
                  disabled={isLoading}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    '每行粘贴一条原始文献，自动剥离 [1]、①、〔1〕等序号：\n\n• 知网导出：[1]申卫星,刘云.法学研究新范式[J].法学研究,2020,42(05):3-23.\n• 粗糙引注：王名扬：《美国行政法》,中国法制出版社1995年版，第18页。\n• 外文期刊：Charles A. Reich, The New Property, 73 Yale Law Journal 733, 737-738 (1964).'
                  }
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void convert();
                    }
                  }}
                />

                <div className="input-status-bar">
                  <div className="preflight-info">
                    <span>共 <strong>{preflight.total}</strong> 条文献</span>
                    {preflight.total > 0 && (
                      <span className={`preflight-pill ${preflight.localMatched === preflight.total ? 'all-local' : ''}`}>
                        {preflight.localMatched === preflight.total
                          ? `✓ 全部命中本地规则（秒级免密钥）`
                          : `${preflight.localMatched} 条本地直转 · ${preflight.total - preflight.localMatched} 条待模型辅助`}
                      </span>
                    )}
                  </div>
                  <span className="shortcut-hint"><kbd>⌘</kbd> + <kbd>Enter</kbd> 转换</span>
                </div>
              </div>

              {error && (
                <div className="alert-banner error" role="alert">
                  <span>{error}</span>
                </div>
              )}

              {aiBanner && (
                <div className="alert-banner warning" role="status">
                  <span>{aiBanner}</span>
                  <button type="button" className="link-btn" onClick={() => setSettingsOpen(true)}>
                    配置密钥
                  </button>
                </div>
              )}

              <button
                type="button"
                className="btn-primary generate-cta"
                disabled={isLoading || !input.trim()}
                onClick={() => void convert()}
              >
                <span>{isLoading ? '正在识别与规范化引注…' : `转换引注${preflight.total ? `（${preflight.total} 条）` : ''}`}</span>
                <span aria-hidden="true">{isLoading ? '⋯' : '→'}</span>
              </button>
            </div>

            <div id="csl-panel" role="tabpanel" aria-labelledby="csl-tab" hidden={mode !== 'csl'} className="studio-body">
              {cslOpened && (
                <Suspense fallback={<div className="loading-placeholder">正在载入 CSL 渲染引擎与五语种词库…</div>}>
                  <CslEditor onGenerate={addResults} />
                </Suspense>
              )}
            </div>
          </section>

          {/* Right Results Workbench Panel */}
          <section
            className="surface-card results-studio"
            ref={resultRef}
            aria-label="引注结果工作台"
            aria-busy={isLoading}
          >
            <div className="results-header">
              <div className="results-title-group">
                <h2>引注结果</h2>
                <span className="count-pill">{history.length}</span>
                {warningCount > 0 && (
                  <span className="warn-summary-pill">待核对 {warningCount}</span>
                )}
              </div>

              {history.length > 0 && (
                <div className="results-top-actions">
                  {history.length > 1 && (
                    <button type="button" className="link-btn muted" onClick={deduplicateHistory}>
                      合并去重
                    </button>
                  )}
                  <button
                    type="button"
                    className="link-btn danger"
                    onClick={() => {
                      setUndo(history);
                      setHistory([]);
                      showToast('已清空列表，可点击下方按钮撤销');
                    }}
                  >
                    清空全部
                  </button>
                </div>
              )}
            </div>

            {history.length > 0 && (
              <div className="workbench-controls">
                <div className="filter-search-row">
                  <div className="search-input-wrap">
                    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                      <circle cx="9" cy="9" r="5.6" />
                      <path d="m16.2 16.2-3-3" strokeLinecap="round" />
                    </svg>
                    <input
                      type="search"
                      aria-label="搜索引注结果"
                      placeholder="搜索作者、标题、刊名或原文…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>

                  {availableDocTypes.length > 1 && (
                    <select
                      className="doctype-select"
                      aria-label="按文献类型筛选"
                      value={docTypeFilter}
                      onChange={(e) => setDocTypeFilter(e.target.value)}
                    >
                      <option value="all">全部类型</option>
                      {availableDocTypes.map((label) => (
                        <option key={label} value={label}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="toolbar-strip">
                  <div className="filter-pills">
                    <button
                      type="button"
                      className={`pill-chip sm ${filterMode === 'all' ? 'active' : ''}`}
                      onClick={() => setFilterMode('all')}
                    >
                      全部 ({history.length})
                    </button>
                    {warningCount > 0 && (
                      <button
                        type="button"
                        className={`pill-chip sm warn ${filterMode === 'warnings' ? 'active' : ''}`}
                        onClick={() => setFilterMode((m) => (m === 'warnings' ? 'all' : 'warnings'))}
                      >
                        待核对 ({warningCount})
                      </button>
                    )}
                    {rankedCount > 0 && (
                      <button
                        type="button"
                        className={`pill-chip sm ${filterMode === 'ranked' ? 'active' : ''}`}
                        onClick={() => setFilterMode((m) => (m === 'ranked' ? 'all' : 'ranked'))}
                      >
                        含核心标签 ({rankedCount})
                      </button>
                    )}
                    <label className="number-toggle">
                      <input
                        type="checkbox"
                        checked={numbered}
                        onChange={(e) => setNumbered(e.target.checked)}
                      />
                      <span>加〔1〕序号</span>
                    </label>
                  </div>

                  <div className="export-btns">
                    <button
                      type="button"
                      className="btn-primary-sm"
                      disabled={!filtered.length}
                      onClick={() => void copyFormatted(buildExportLines(true), true)}
                      title="复制到剪贴板，粘贴进 Word / WPS 时自动保留外文斜体"
                    >
                      复制{search || filterMode !== 'all' || docTypeFilter !== 'all' ? '筛选' : '全部'}（含斜体）
                    </button>
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      disabled={!filtered.length}
                      onClick={() => void copyFormatted(buildExportLines(false), false)}
                    >
                      纯文本
                    </button>
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      disabled={!filtered.length}
                      onClick={() => downloadFile(buildExportLines(false).join('\n'), 'txt')}
                    >
                      TXT ↓
                    </button>
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      disabled={!filtered.length}
                      onClick={() => downloadFile(buildExportLines(true).join('\n'), 'md')}
                    >
                      MD ↓
                    </button>
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      disabled={!filtered.length}
                      onClick={exportWordHtml}
                      title="导出保留斜体排版的 HTML 文档，可直接用 Word 打开"
                    >
                      Word ↓
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="citation-list">
              {history.length === 0 ? (
                <div className="empty-workbench">
                  <div className="empty-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d="M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
                      <path d="M9 9h6M9 13h6M9 17h4" strokeLinecap="round" />
                    </svg>
                  </div>
                  <h3>转换后的规范引注将呈现在这里</h3>
                  <p>
                    支持粘贴粗略参考文献、知网 GB/T 7714 题录或导入 Zotero CSL JSON。本机自动保存最近 200 条记录。
                  </p>
                  <div className="empty-actions">
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      onClick={() => {
                        setMode('text');
                        setInput(PRESET_EXAMPLES.mixed);
                        void convert(PRESET_EXAMPLES.mixed);
                      }}
                    >
                      一键运行示例转换
                    </button>
                    {undo.length > 0 && (
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        onClick={() => {
                          setHistory(undo);
                          setUndo([]);
                          showToast('已恢复清空前的引注记录');
                        }}
                      >
                        ↶ 撤销刚才的清空（{undo.length} 条）
                      </button>
                    )}
                  </div>
                </div>
              ) : filtered.length === 0 ? (
                <div className="empty-workbench compact">
                  <h3>没有符合当前筛选条件的引注</h3>
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    onClick={() => {
                      setSearch('');
                      setFilterMode('all');
                      setDocTypeFilter('all');
                    }}
                  >
                    重置筛选条件
                  </button>
                </div>
              ) : (
                filtered.map((item, index) => {
                  const isEditing = editingId === item.id;
                  const isExpanded = expandedIds.has(item.id);
                  const sourceMeta = SOURCE_BADGES[item.source || 'rules'] || SOURCE_BADGES.rules;
                  const displayNum = numbered ? `〔${index + 1}〕` : String(index + 1).padStart(2, '0');
                  const uniqueRankTags = item.rankDetail?.tags?.length
                    ? Array.from(new Set(item.rankDetail.tags.map((t) => t.label))).map((label) => {
                        const matched = item.rankDetail!.tags.filter((t) => t.label === label);
                        const tone = matched.some((t) => t.type === 'negative')
                          ? 'negative'
                          : matched.some((t) => t.type === 'legal_core')
                          ? 'legal-core'
                          : 'standard';
                        return { label, tone };
                      })
                    : [];

                  return (
                    <article
                      className={`citation-item ${item.warnings?.length ? 'has-warning' : ''}`}
                      key={item.id}
                    >
                      <div className="citation-main-row">
                        <span className={`citation-idx ${numbered ? 'bracketed' : ''}`}>{displayNum}</span>

                        <div className="citation-body">
                          {isEditing ? (
                            <div className="inline-editor">
                              <textarea
                                value={editingDraft}
                                onChange={(e) => setEditingDraft(e.target.value)}
                                rows={2}
                                aria-label="编辑引注内容（使用 *星号* 包裹斜体）"
                              />
                              <div className="inline-editor-bar">
                                <span>提示：使用 <code>*Title*</code> 标记外文斜体</span>
                                <div>
                                  <button
                                    type="button"
                                    className="btn-ghost-sm"
                                    onClick={() => setEditingId(null)}
                                  >
                                    取消
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-primary-sm"
                                    onClick={() => saveEdit(item.id)}
                                  >
                                    保存修改
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <p className="citation-serif-text">
                              <FormattedText text={item.formatted} />
                            </p>
                          )}

                          <div className="citation-meta-bar">
                            <div className="meta-badges">
                              {item.docTypeLabel && item.docTypeLabel !== '待判定' && (
                                <span className="badge-tint">{item.docTypeLabel}</span>
                              )}
                              <span className={`meta-source ${sourceMeta.cls}`}>
                                {item.edited ? '已手动校订' : sourceMeta.label}
                              </span>
                              <span className="meta-style-label">{STYLE_SHORT_LABELS[item.style]}</span>

                              {uniqueRankTags.map((tag) => (
                                <span key={tag.label} className={`rank-pill ${tag.tone}`}>
                                  {tag.label}
                                </span>
                              ))}

                              {!!item.warnings?.length && (
                                <button
                                  type="button"
                                  className="warning-pill"
                                  onClick={() => toggleExpand(item.id)}
                                >
                                  ⚠ 核对建议 ({item.warnings.length})
                                </button>
                              )}
                            </div>

                            <div className="card-actions">
                              <button
                                type="button"
                                className="card-action-btn primary"
                                onClick={() =>
                                  void copyFormatted(
                                    [`${numbered ? `〔${index + 1}〕` : ''}${item.formatted}`],
                                    true,
                                  )
                                }
                                title="复制单条引注（粘贴到 Word 自动保留斜体）"
                              >
                                复制
                              </button>
                              {!isEditing && (
                                <button
                                  type="button"
                                  className="card-action-btn"
                                  onClick={() => startEditing(item)}
                                >
                                  编辑
                                </button>
                              )}
                              <button
                                type="button"
                                className={`card-action-btn ${isExpanded ? 'active' : ''}`}
                                onClick={() => toggleExpand(item.id)}
                              >
                                {isExpanded ? '收起核对' : '原文核对'}
                              </button>
                              <button
                                type="button"
                                className="card-action-btn delete"
                                aria-label="删除此条引注"
                                title="删除此条引注"
                                onClick={() =>
                                  setHistory((prev) => prev.filter((entry) => entry.id !== item.id))
                                }
                              >
                                ×
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="code-block-shell inspect-drawer">
                              <div className="code-block-header">
                                <span>ORIGINAL INPUT · 原始输入对照</span>
                                <span>{STYLE_LABELS[item.style]}</span>
                              </div>
                              {!!item.warnings?.length && (
                                <ul className="drawer-warnings">
                                  {item.warnings.map((w, wi) => (
                                    <li key={wi}>{w}</li>
                                  ))}
                                </ul>
                              )}
                              <pre className="drawer-pre">{item.original}</pre>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-top">
            <div className="footer-brand">
              <div className="footer-brand-head">
                <span className="brand-logo sm" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M5 4.5h9.5a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3v-12Z" />
                    <path d="M9 9h5M9 12.5h5M9 16h3" strokeLinecap="round" />
                  </svg>
                </span>
                <strong>小Q的个人网站 · 法学引注工作台</strong>
              </div>
              <p className="footer-tagline">
                一个非典型法学生 · 在法律、技术与内容之间，持续做一些具体而长期的事情。
              </p>
              <p className="footer-credit">
                CSL 模式集成《法学引注手册（第二版）》开源样式（Zeping Lee, CC BY-SA 3.0）与官方多语种词库；期刊等级数据由 easyScholar 接口驱动。
              </p>
            </div>

            <div className="footer-nav-columns">
              <div>
                <h4>站内导航</h4>
                <ul>
                  <li><a href="https://www.smallsmallq.com" target="_blank" rel="noreferrer">官方主页</a></li>
                  <li><a href="https://www.smallsmallq.com/blog" target="_blank" rel="noreferrer">个人博客</a></li>
                  <li><a href="https://www.smallsmallq.com/projects" target="_blank" rel="noreferrer">项目与工具</a></li>
                  <li><a href="https://www.smallsmallq.com/academic" target="_blank" rel="noreferrer">学术主页</a></li>
                </ul>
              </div>
              <div>
                <h4>数字产品</h4>
                <ul>
                  <li><a href="https://law.smallsmallq.com" target="_blank" rel="noreferrer">法律知识分享</a></li>
                  <li><a href="https://judge.smallsmallq.com" target="_blank" rel="noreferrer">法律 AI 系统</a></li>
                  <li><a href="https://docs.smallsmallq.com" target="_blank" rel="noreferrer">资料与笔记分享</a></li>
                  <li><a href="https://www.smallsmallq.com/chat-ai" target="_blank" rel="noreferrer">智能问答助手</a></li>
                </ul>
              </div>
              <div>
                <h4>工作台快捷项</h4>
                <ul>
                  <li><button type="button" onClick={() => setGuideOpen(true)}>《法学引注手册》速查</button></li>
                  <li><button type="button" onClick={() => { setCslOpened(true); setMode('csl'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Zotero CSL 精确模式</button></li>
                  <li><button type="button" onClick={() => setSettingsOpen(true)}>模型密钥与等级设置</button></li>
                </ul>
              </div>
            </div>
          </div>

          <div className="footer-bottom">
            <span>© 2026 小Q · All Rights Reserved · 陕ICP备2026002148号</span>
            <span>记录仅存储于浏览器本地 · 输出结果请结合原文献终审核对</span>
          </div>
        </div>
      </footer>

      <QuickGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onUseExample={(example) => {
          setMode('text');
          setInput((prev) => (prev.trim() ? `${prev.trim()}\n${example}` : example));
          showToast('已将示例追加至输入框');
        }}
      />

      <ApiSettingsModal
        open={settingsOpen}
        settings={apiSettings}
        onSave={(next) => {
          setApiSettings(next);
          showToast('引擎与接口设置已保存');
        }}
        onClose={() => setSettingsOpen(false)}
      />

      <div className={`toast-pill ${notice ? 'visible' : ''}`} role="status" aria-live="polite">
        {notice}
      </div>
    </div>
  );
}
