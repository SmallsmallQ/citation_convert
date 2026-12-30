import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AIProvider,
  Citation,
  CitationStyle,
  CustomApiSettings,
  TargetLanguage,
  ThemeMode,
} from './types';
import { fetchPublicationRank, shouldLookupPublicationRank } from './services/easyScholarService';
import { splitInputLines } from './services/citationRules.js';
import { auditCitation, auditRawCitation, formatAuditReportMarkdown } from './services/citationAudit.js';
import { loadApiSettings, saveApiSettings } from './services/apiSettingsStorage';
import { PROVIDER_LABELS, STYLE_LABELS, STYLE_SHORT_LABELS } from './constants';
import QuickGuideModal from './components/QuickGuideModal';
import ApiSettingsModal from './components/ApiSettingsModal';
import './app.css';

const CslEditor = lazy(() => import('./components/CslEditor'));

const STORAGE_KEY = 'law_citation_v10';
const THEME_KEY = 'smallq_citation_theme';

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

type RankPillTone = 'negative' | 'tier-top' | 'tier-core' | 'tier-muted';

const RANK_PRIORITY: Record<string, { order: number; tone: RankPillTone }> = {
  预警期刊: { order: 1, tone: 'negative' },
  华政负面: { order: 2, tone: 'negative' },
  CLSCI: { order: 10, tone: 'tier-top' },
  SSCI: { order: 11, tone: 'tier-top' },
  SCI: { order: 12, tone: 'tier-top' },
  南大核心: { order: 20, tone: 'tier-core' },
  CSSCI: { order: 20, tone: 'tier-core' },
  法C扩: { order: 22, tone: 'tier-core' },
  法C集: { order: 23, tone: 'tier-core' },
  CSSCI集刊: { order: 24, tone: 'tier-core' },
  北大核心: { order: 25, tone: 'tier-core' },
  CSCD: { order: 30, tone: 'tier-muted' },
  科技核心: { order: 31, tone: 'tier-muted' },
  EI: { order: 32, tone: 'tier-muted' },
  IF: { order: 35, tone: 'tier-muted' },
};

function getOrderedRankTags(
  tags?: Array<{ label: string; value: string; type: string }>,
): Array<{ label: string; tone: RankPillTone }> {
  if (!tags?.length) return [];

  // Deduplicate synonymous CSSCI / 南大核心 tags (keep 南大核心 when both appear)
  const rawLabels = Array.from(new Set(tags.map((t) => t.label)));
  const hasNjuCore = rawLabels.includes('南大核心');
  const dedupedLabels = rawLabels.filter((label) => !(hasNjuCore && label === 'CSSCI'));

  return dedupedLabels
    .map((label) => {
      const matched = tags.filter((t) => t.label === label);
      const isNegative = matched.some((t) => t.type === 'negative');
      const isLegalCore = matched.some((t) => t.type === 'legal_core');
      const preset = RANK_PRIORITY[label];

      let tone: RankPillTone = preset?.tone || (isLegalCore ? 'tier-core' : 'tier-muted');
      let order = preset?.order ?? (isLegalCore ? 26 : 40);

      if (isNegative) {
        tone = 'negative';
        order = Math.min(order, 5);
      }

      return { label, tone, order };
    })
    .sort((a, b) => a.order - b.order)
    .map(({ label, tone }) => ({ label, tone }));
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

const PROVIDER_SHORT_LABELS = {
  [AIProvider.DEEPSEEK]: 'DeepSeek 辅助',
  [AIProvider.GEMINI]: 'Gemini 辅助',
  [AIProvider.LOCAL_ONLY]: '仅本地',
};

function SettingRow<T extends string>({ label, value, options, summary, disabled, onChange }: {
  label: string;
  value: T;
  options: Record<T, string>;
  summary: string;
  disabled: boolean;
  onChange: (next: T) => void;
}) {
  return (
    <label className="setting-row">
      <span>{label}</span>
      <span className="setting-value" aria-hidden="true">
        {summary}
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 6 3-3 3 3m-6 4 3 3 3-3"/>
        </svg>
      </span>
      <select aria-label={label} value={value} disabled={disabled}
        onChange={event => onChange(event.target.value as T)}>
        {(Object.keys(options) as T[]).map(key => (
          <option key={key} value={key}>{options[key]}</option>
        ))}
      </select>
    </label>
  );
}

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
  const [filterMode, setFilterMode] = useState<'all' | 'warnings' | 'uncertain' | 'ranked'>('all');
  const [docTypeFilter, setDocTypeFilter] = useState('all');
  const [numbered, setNumbered] = useState(false);
  const [undo, setUndo] = useState<Citation[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<'guide' | 'settings' | null>(null);
  const [apiSettings, setApiSettings] = useState<CustomApiSettings>(loadApiSettings);
  const [docxMeta, setDocxMeta] = useState<{
    fileName: string;
    notes: Array<{ number: number; source: 'footnote' | 'endnote' }>;
  } | null>(null);
  const [isDraggingDocx, setIsDraggingDocx] = useState(false);
  const docxInputRef = useRef<HTMLInputElement>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {}
    return 'system';
  });

  const [collapsed, setCollapsed] = useState(() => history.length > 0 && window.innerWidth < 680);
  const [showFilters, setShowFilters] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore missing ranks on reload or when automatic lookup is switched on.
  const historyRef = useRef(history);
  useEffect(() => { historyRef.current = history; }, [history]);
  useEffect(() => {
    if (!apiSettings.enableRankLookup) return;
    let cancelled = false;
    const names = new Set<string>();
    for (const item of historyRef.current) {
      if (item.pubName && item.docType && !item.rankDetail?.tags?.length &&
          shouldLookupPublicationRank(item.docType, item.pubName)) {
        names.add(item.pubName);
      }
    }
    const restoreRanks = async () => {
      for (const name of names) {
        const rank = await fetchPublicationRank(name);
        if (cancelled) return;
        if (!rank.tags.length) continue;
        setHistory(current => current.map(item =>
          item.pubName === name && !item.rankDetail?.tags?.length &&
          item.docType && shouldLookupPublicationRank(item.docType, name)
            ? { ...item, rankDetail: { ...rank, isNegative: rank.isNegative || item.rankDetail?.isNegative } }
            : item
        ));
      }
    };
    void restoreRanks();
    return () => { cancelled = true; };
  }, [apiSettings.enableRankLookup]);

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
    if (meta) meta.setAttribute('content', isDark ? '#151517' : '#f5f5f7');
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

  // Global Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDialog(current => current === 'settings' ? current : current ? null : 'guide');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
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
    saveApiSettings(apiSettings);
  }, [apiSettings]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const lineCount = useMemo(() => splitInputLines(input).length, [input]);

  const addResults = (results: Citation[]) => {
    setHistory((prev) => [...results, ...prev].slice(0, 200));
    setUndo([]);
    setSearch('');
    setFilterMode('all');
    setDocTypeFilter('all');
    setNotice('');
    setShowFilters(false);
    setCollapsed(window.innerWidth < 680);
    listRef.current?.scrollTo(0, 0);
    if (window.innerWidth < 680) window.scrollTo(0, 0);
  };

  const handleDocxFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.docx')) {
      setError('请选择 .docx 格式的 Word 文档（不支持旧版 .doc）。');
      return;
    }
    setError('');
    setAiBanner('');
    try {
      const { parseDocxFootnotes } = await import('./services/docxFootnoteParser.js');
      const parsed = await parseDocxFootnotes(await file.arrayBuffer());
      if (!parsed.all.length) {
        setError(`在「${file.name}」中未检测到脚注或尾注。`);
        return;
      }
      const normalizedLines = parsed.all.map((note: any) => note.text.replace(/\s*\n+\s*/g, ' ').trim());
      setInput(normalizedLines.join('\n'));
      setDocxMeta({
        fileName: file.name,
        notes: parsed.all.map((note: any) => ({ number: note.number, source: note.source })),
      });
      const detail = [
        parsed.stats.footnoteCount ? `${parsed.stats.footnoteCount} 条脚注` : '',
        parsed.stats.endnoteCount ? `${parsed.stats.endnoteCount} 条尾注` : '',
      ]
        .filter(Boolean)
        .join('、');
      showToast(`已从 ${file.name} 导入 ${detail}`);
    } catch (err) {
      setError((err as Error).message || 'Word 脚注解析失败，请确认文件未加密或损坏。');
    }
  };

  const auditOnly = () => {
    const rawText = input;
    if (!rawText.trim() || isLoading) return;
    const lines = splitInputLines(rawText);
    if (lines.length > 200) {
      setError('单次最多审计 200 条文献，请分批处理。');
      return;
    }
    setError('');
    setAiBanner('');
    const results: Citation[] = lines.map((line: string, index: number) => {
      const audited = auditRawCitation(line, style);
      const noteInfo = docxMeta && docxMeta.notes.length === lines.length ? docxMeta.notes[index] : undefined;
      return {
        id: crypto.randomUUID(),
        original: line,
        formatted: audited.text,
        pubName: audited.pubName,
        docType: audited.docType,
        docTypeLabel: audited.docTypeLabel,
        source: 'rules',
        warnings: audited.warnings,
        audit: audited.audit,
        uncertainFields: audited.uncertainFields,
        footnoteNumber: noteInfo?.number,
        footnoteSource: noteInfo?.source,
        style,
        provider: AIProvider.LOCAL_ONLY,
        timestamp: Date.now(),
      };
    });
    addResults(results);
    const issueTotal = results.filter((r) => !r.audit?.passed).length;
    showToast(
      issueTotal > 0
        ? `已完成 ${results.length} 条引注审计，发现 ${issueTotal} 条需核对`
        : `已完成 ${results.length} 条引注审计，全部符合规范`,
    );
  };

  const convert = async () => {
    const rawText = input;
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
      if (aiNotice && provider !== AIProvider.LOCAL_ONLY) setAiBanner(aiNotice);
      addResults(
        items.map((result, index) => {
          const noteInfo = docxMeta && docxMeta.notes.length === lines.length ? docxMeta.notes[index] : undefined;
          return {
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
            audit: result.audit,
            uncertainFields: result.uncertainFields,
            footnoteNumber: noteInfo?.number,
            footnoteSource: noteInfo?.source,
            style,
            provider,
            timestamp: Date.now(),
          };
        }),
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
        showToast('无法访问剪贴板，请手动复制或下载文件');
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

  const warningCount = useMemo(
    () => history.filter((item) => item.warnings?.length || item.audit?.issues?.length).length,
    [history],
  );
  const uncertainCount = useMemo(
    () => history.filter((item) => item.uncertainFields?.length || item.audit?.uncertainFields?.length).length,
    [history],
  );
  const rankedCount = useMemo(
    () => history.filter((item) => item.rankDetail?.tags?.length).length,
    [history],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history.filter((item) => {
      if (filterMode === 'warnings' && !(item.warnings?.length || item.audit?.issues?.length)) return false;
      if (filterMode === 'uncertain' && !(item.uncertainFields?.length || item.audit?.uncertainFields?.length)) return false;
      if (filterMode === 'ranked' && !item.rankDetail?.tags?.length) return false;
      if (docTypeFilter !== 'all' && item.docTypeLabel !== docTypeFilter) return false;
      if (!q) return true;
      return `${item.formatted} ${item.original} ${item.docTypeLabel || ''} ${item.pubName || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [history, filterMode, docTypeFilter, search]);

  const filtering = Boolean(search || filterMode !== 'all' || docTypeFilter !== 'all');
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

  const exportAuditReport = () => {
    const enriched = filtered.map((item) =>
      item.audit
        ? item
        : {
            ...item,
            audit: auditCitation({
              original: item.original,
              formatted: item.formatted,
              docType: item.docType,
              style: item.style,
              source: item.source || 'rules',
            }),
          },
    );
    const md = formatAuditReportMarkdown(enriched);
    downloadFile(md, 'md', 'text/markdown;charset=utf-8');
    showToast('已导出法学引注审计报告 (.md)');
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
    const nextText = editingDraft.trim();
    setHistory((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextAudit = auditCitation({
          original: item.original,
          formatted: nextText,
          docType: item.docType,
          style: item.style,
          source: 'rules',
        });
        return {
          ...item,
          formatted: nextText,
          edited: true,
          audit: nextAudit,
          warnings: nextAudit.issues.map((issue: { message: string }) => issue.message),
          uncertainFields: nextAudit.uncertainFields,
        };
      }),
    );
    setEditingId(null);
    showToast('已保存引注并重新审计');
  };

  const themeLabel =
    themeMode === 'system' ? '主题：系统' : themeMode === 'light' ? '主题：浅色' : '主题：深色';

  return (
    <div className="site-shell">
      <header className="site-header" inert={!!dialog}>
        <div className="header-inner">
          <h1><span className="brand-logo" aria-hidden="true">❞</span>法学引注转换</h1>
            <div className="segmented-tabs" role="tablist" aria-label="输入方式">
              <button
                id="text-tab"
                type="button"
                role="tab"
                aria-controls="text-panel"
                aria-selected={mode === 'text'}
                className={mode === 'text' ? 'active' : ''}
                onClick={() => { setMode('text'); setCollapsed(false); }}
              >
                文本转换
              </button>
              <button
                id="csl-tab"
                type="button"
                role="tab"
                aria-controls="csl-panel"
                aria-selected={mode === 'csl'}
                className={mode === 'csl' ? 'active' : ''}
                onClick={() => {
                  setCollapsed(false);
                  setCslOpened(true);
                  setMode('csl');
                }}
              >
                题录导入
              </button>
            </div>

          <div className="header-actions">
            <button
              type="button"
              className="search-trigger"
              onClick={() => setDialog('guide')}
              title="查阅《法学引注手册（第二版）》体例速查 (⌘K)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5Q16 3 12 6v14Z" strokeLinejoin="round"/>
              </svg>
              体例速查
            </button>

            <button
              type="button"
              className="action-icon-btn"
              onClick={() => setDialog('settings')}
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

      <main className="page-main" inert={!!dialog}>
        <div className={`workspace-grid ${collapsed && (history.length || undo.length) ? 'collapsed' : ''}`}>
          {/* Left Studio Panel */}
          <section id="input-studio" className="surface-card input-studio" aria-label="文献输入">
            <div id="text-panel" role="tabpanel" aria-labelledby="text-tab" hidden={mode !== 'text'} className="studio-body">
              <div
                className={`input-shell ${isDraggingDocx ? 'dragging' : ''}`}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('Files')) {
                    e.preventDefault();
                    setIsDraggingDocx(true);
                  }
                }}
                onDragLeave={() => setIsDraggingDocx(false)}
                onDrop={(e) => {
                  setIsDraggingDocx(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file && file.name.toLowerCase().endsWith('.docx')) {
                    e.preventDefault();
                    void handleDocxFile(file);
                  }
                }}
              >
                <input
                  ref={docxInputRef}
                  type="file"
                  accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleDocxFile(file);
                    e.target.value = '';
                  }}
                />
                <div className="code-block-header">
                  <h2><label htmlFor="citation-input">原文</label></h2>
                  <div className="shell-actions">
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => docxInputRef.current?.click()}
                      title="直接导入 Word (.docx) 论文中的全部脚注与尾注"
                    >
                      <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" aria-hidden="true">
                        <path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7Z" strokeLinejoin="round" />
                        <path d="M14 2v5h5M9 13h6M9 17h4" strokeLinecap="round" />
                      </svg>
                      导入 Word
                    </button>
                    <button aria-label={input.trim() ? '从剪贴板追加' : '从剪贴板粘贴'} disabled={isLoading} onClick={async () => {
                      const field = document.getElementById('citation-input') as HTMLTextAreaElement;
                      try {
                        const text = await navigator.clipboard.readText();
                        if (text) {
                          setDocxMeta(null);
                          setInput(prev => [prev.trim(), text].filter(Boolean).join('\n'));
                        } else showToast('剪贴板里没有文字');
                      } catch { showToast('请在输入区手动粘贴'); }
                      field.focus();
                    }}>
                      <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" aria-hidden="true">
                        <rect x="8" y="2" width="8" height="5" rx="2"/><path d="M8 5H6q-2 0-2 2v13q0 2 2 2h12q2 0 2-2V7q0-2-2-2h-2M8 12h8m-8 4h5"/>
                      </svg>
                      {input.trim() ? '追加' : '粘贴'}
                    </button>
                    <select className="examples" aria-label={input.trim() ? '追加示例' : '填入示例'} value="" disabled={isLoading}
                      onChange={e => {
                        const key = e.target.value as keyof typeof PRESET_EXAMPLES;
                        setDocxMeta(null);
                        setInput(prev => [prev.trim(), PRESET_EXAMPLES[key]].filter(Boolean).join('\n'));
                        setError('');
                        document.getElementById('citation-input')?.focus();
                      }}>
                      <option value="" disabled>示例</option>
                      <option value="mixed">中外文混合</option>
                      <option value="cnki">知网题录</option>
                      <option value="cases">案例与公文</option>
                    </select>
                  </div>
                </div>

                <textarea
                  id="citation-input"
                  className="citation-textarea"
                  value={input}
                  disabled={isLoading}
                  onChange={(e) => {
                    setInput(e.target.value);
                    setAiBanner('');
                    setError('');
                    if (docxMeta && splitInputLines(e.target.value).length !== docxMeta.notes.length) {
                      setDocxMeta(null);
                    }
                  }}
                  placeholder="每行输入一条文献，或拖入 Word (.docx) 文档提取脚注"
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void convert();
                    }
                  }}
                />

                {input && (
                  <div className="input-status-bar">
                    <span>
                      {docxMeta ? `${docxMeta.fileName} · ` : ''}
                      {lineCount} 条
                    </span>
                    <button className="muted" disabled={isLoading} onClick={() => {
                      setInput('');
                      setDocxMeta(null);
                      setError('');
                      setAiBanner('');
                    }}>清空输入</button>
                  </div>
                )}
              </div>
              <div className="config-grid">
                <SettingRow<CitationStyle> label="引注体例" value={style} options={STYLE_LABELS}
                  summary={STYLE_SHORT_LABELS[style]} disabled={isLoading} onChange={setStyle} />
                <SettingRow<AIProvider> label="解析方式" value={provider} options={PROVIDER_LABELS}
                  summary={PROVIDER_SHORT_LABELS[provider]} disabled={isLoading} onChange={setProvider} />
              </div>

              {error && (
                <div className="alert-banner error" role="alert">
                  <span>{error}</span>
                </div>
              )}

              <div className="cta-row">
                <button
                  type="button"
                  className="btn-secondary-sm audit-cta"
                  disabled={isLoading || !input.trim()}
                  onClick={auditOnly}
                  title="不改写原文，逐条检查作者、年份、页码、刊名与斜体规则"
                >
                  仅审计原文
                </button>
                <button
                  type="button"
                  className="btn-primary generate-cta"
                  disabled={isLoading || !input.trim()}
                  onClick={() => void convert()}
                >
                  {isLoading ? '正在转换…' : '转换并审计'}
                  <kbd>⌘ ↵</kbd>
                </button>
              </div>
            </div>

            <div id="csl-panel" role="tabpanel" aria-labelledby="csl-tab" hidden={mode !== 'csl'} className="studio-body">
              {cslOpened && (
                <Suspense fallback={<div className="loading-placeholder" role="status" aria-label="正在载入题录编辑器"><span/><span/></div>}>
                  <CslEditor onGenerate={items => { setAiBanner(''); addResults(items); }} />
                </Suspense>
              )}
            </div>
          </section>

          {/* Right Results Workbench Panel */}
          <section
            className="surface-card results-studio"
            aria-label="引注结果工作台"
            aria-busy={isLoading}
          >
            <div className="results-header">
              <div className="results-title-group">
                {(!!history.length || collapsed) && <button className="collapse-input" aria-expanded={!collapsed}
                  aria-controls="input-studio" title={collapsed ? '展开输入区' : '收起输入区'}
                  aria-label={collapsed ? '展开输入区' : '收起输入区'} onClick={() => setCollapsed(!collapsed)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                    <rect x="2" y="4" width="20" height="16" rx="3"/><path d="M9 4v16"/>
                    <path d={collapsed ? 'M14 9l3 3-3 3' : 'M17 9l-3 3 3 3'}/>
                  </svg>
                </button>}
                <h2>引注结果</h2>
                {!!history.length && <span aria-live="polite">{filtering ? `${filtered.length}/` : ''}{history.length} 条</span>}
              </div>

              {history.length > 0 && (
                <div className="results-top-actions">
                  <button type="button" className="clear-results" title="清空全部引注"
                    aria-label="清空全部引注" disabled={isLoading} onClick={() => {
                      setUndo(history);
                      setHistory([]);
                      setAiBanner('');
                    }}>
                    清空{filtering && '全部'}
                  </button>
                  <button className="filter-toggle" aria-expanded={showFilters} aria-controls="filters"
                    onClick={() => setShowFilters(v => !v)}>
                    {showFilters ? '收起' : filtering ? '已筛选' : '筛选'}
                  </button>
                  <button className="btn-primary-sm" disabled={!filtered.length}
                    onClick={() => void copyFormatted(buildExportLines(), true)}>
                    {filtering ? '复制结果' : '复制全部'}
                  </button>
                  <select className="more" aria-label="更多引注操作" value="" onChange={e => {
                    switch (e.target.value) {
                      case 'plain': void copyFormatted(buildExportLines(false), false); break;
                      case 'txt': downloadFile(buildExportLines(false).join('\n'), 'txt'); break;
                      case 'word': exportWordHtml(); break;
                      case 'audit-report': exportAuditReport(); break;
                      case 'number': setNumbered(!numbered); break;
                      case 'dedup': deduplicateHistory(); break;
                    }
                  }}>
                    <option value="" disabled>•••</option>
                    <option value="plain" disabled={!filtered.length}>复制纯文本</option>
                    <option value="txt" disabled={!filtered.length}>下载 TXT</option>
                    <option value="word" disabled={!filtered.length}>下载 Word</option>
                    <option value="audit-report" disabled={!filtered.length}>导出审计报告</option>
                    <option value="number">{numbered ? '去掉序号' : '添加序号'}</option>
                    {history.length > 1 && <option value="dedup">删除重复项</option>}
                  </select>
                </div>
              )}
            </div>

            {history.length > 0 && (
              <div id="filters" hidden={!showFilters} className="workbench-controls">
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
                      全部
                    </button>
                    {warningCount > 0 && (
                      <button
                        type="button"
                        className={`pill-chip sm warn ${filterMode === 'warnings' ? 'active' : ''}`}
                        onClick={() => setFilterMode((m) => (m === 'warnings' ? 'all' : 'warnings'))}
                      >
                        审计异常 ({warningCount})
                      </button>
                    )}
                    {uncertainCount > 0 && (
                      <button
                        type="button"
                        className={`pill-chip sm warn ${filterMode === 'uncertain' ? 'active' : ''}`}
                        onClick={() => setFilterMode((m) => (m === 'uncertain' ? 'all' : 'uncertain'))}
                      >
                        字段待补 ({uncertainCount})
                      </button>
                    )}
                    {rankedCount > 0 && (
                      <button
                        type="button"
                        className={`pill-chip sm ${filterMode === 'ranked' ? 'active' : ''}`}
                        onClick={() => setFilterMode((m) => (m === 'ranked' ? 'all' : 'ranked'))}
                      >
                        核心期刊 ({rankedCount})
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="citation-list" ref={listRef}>
              {aiBanner && history.length > 0 && (
                <div className="alert-banner warning" role="status">
                  {aiBanner}
                  <button type="button" onClick={() => setDialog('settings')}>打开接口设置</button>
                </div>
              )}
              {history.length === 0 ? (
                <div className="empty-workbench">
                  <div className="papers" aria-hidden="true"><span>❞</span></div>
                  <h3>{isLoading ? '正在整理文献…' : '还没有引注'}</h3>
                  <div className="empty-actions">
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
                        撤销清空（{undo.length}）
                      </button>
                    )}
                  </div>
                </div>
              ) : filtered.length === 0 ? (
                <div className="empty-workbench compact">
                  <h3>无匹配结果</h3>
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    onClick={() => {
                      setSearch('');
                      setFilterMode('all');
                      setDocTypeFilter('all');
                    }}
                  >
                    重置筛选
                  </button>
                </div>
              ) : (
                filtered.map((item, index) => {
                  const isEditing = editingId === item.id;
                  const isExpanded = expandedIds.has(item.id);
                  const displayNum = item.footnoteNumber
                    ? `注${item.footnoteNumber}`
                    : numbered
                    ? `〔${index + 1}〕`
                    : String(index + 1).padStart(2, '0');
                  const auditIssues = item.audit?.issues || [];
                  const uncertainFields = item.uncertainFields || item.audit?.uncertainFields || [];
                  const issueCount = auditIssues.length || item.warnings?.length || 0;
                  const hasAuditError = Boolean(item.audit?.errorCount);
                  const uniqueRankTags = getOrderedRankTags(item.rankDetail?.tags);

                  return (
                    <article
                      className={`citation-item ${issueCount ? 'has-warning' : ''}`}
                      key={item.id}
                    >
                      <div className="citation-main-row">
                        <span className={`citation-idx ${numbered || item.footnoteNumber ? 'bracketed' : ''}`}>{displayNum}</span>

                        <div className="citation-body">
                          {isEditing ? (
                            <div className="inline-editor">
                              <textarea
                                value={editingDraft}
                                onChange={(e) => setEditingDraft(e.target.value)}
                                rows={2}
                                aria-label="编辑引注内容"
                              />
                              <div className="inline-editor-bar">
                                <span><code>*文字*</code> 斜体</span>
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
                                    保存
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
                              {item.edited && <span className="meta-source">已校订</span>}

                              {uniqueRankTags.map((tag) => (
                                <span key={tag.label} className={`rank-pill ${tag.tone}`}>
                                  {tag.label}
                                </span>
                              ))}

                              {issueCount > 0 && (
                                <button
                                  type="button"
                                  className={`warning-pill ${hasAuditError ? 'is-error' : ''}`}
                                  onClick={() => toggleExpand(item.id)}
                                >
                                  {hasAuditError ? `发现问题 (${issueCount})` : `待核对 (${issueCount})`}
                                </button>
                              )}

                              {uncertainFields.length > 0 && (
                                <button
                                  type="button"
                                  className="warning-pill"
                                  onClick={() => toggleExpand(item.id)}
                                >
                                  待补字段 ({uncertainFields.length})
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
                                {isExpanded ? '收起详情' : '审计与原文'}
                              </button>
                              <button
                                type="button"
                                className="card-action-btn delete"
                                aria-label="删除此条引注"
                                title="删除"
                                onClick={() => {
                                  if (history.length === 1) setCollapsed(false);
                                  setHistory(prev => prev.filter(entry => entry.id !== item.id));
                                }}
                              >
                                ×
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="code-block-shell inspect-drawer">
                              <div className="code-block-header">
                                <span>原始文献</span>
                                <span>{STYLE_LABELS[item.style]}</span>
                              </div>
                              {auditIssues.length > 0 ? (
                                <ul className="drawer-warnings">
                                  {auditIssues.map((issue, wi) => (
                                    <li key={wi} className={issue.severity === 'error' ? 'issue-error' : ''}>
                                      <strong>[{issue.categoryLabel}]</strong> {issue.message}
                                      {issue.suggestion ? `（${issue.suggestion}）` : ''}
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                !!item.warnings?.length && (
                                  <ul className="drawer-warnings">
                                    {item.warnings.map((w, wi) => (
                                      <li key={wi}>{w}</li>
                                    ))}
                                  </ul>
                                )
                              )}
                              {uncertainFields.length > 0 && (
                                <div className="drawer-uncertain">
                                  <span className="drawer-uncertain-title">不确定字段（未自动补全）</span>
                                  <ul>
                                    {uncertainFields.map((uf, ui) => (
                                      <li key={ui}>
                                        <strong>{uf.label}</strong> · {uf.reason}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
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

      <QuickGuideModal
        open={dialog === 'guide'}
        onClose={() => setDialog(null)}
        onUseExample={(example) => {
          setMode('text');
          setCollapsed(false);
          setInput((prev) => (prev.trim() ? `${prev.trim()}\n${example}` : example));
          showToast('已将示例追加至输入框');
        }}
      />

      <ApiSettingsModal
        open={dialog === 'settings'}
        settings={apiSettings}
        onSave={(next) => {
          setApiSettings(next);
          showToast('设置已保存');
        }}
        onClose={() => setDialog(null)}
      />

      <div className={`toast-pill ${notice ? 'visible' : ''}`} role="status" aria-live="polite">
        {notice}
      </div>
    </div>
  );
}
