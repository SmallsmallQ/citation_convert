import React, { useMemo, useState } from 'react';
import { getCslWarnings, LOCATOR_LABELS, parseCslInput, renderReferences } from '../services/cslService';
import { Citation, CitationStyle, AIProvider, CslItem, CslReference } from '../types';

const EXAMPLE_CSL = JSON.stringify(
  [
    {
      id: 'book-1',
      type: 'book',
      language: 'zh-CN',
      author: [{ literal: '王名扬' }],
      title: '美国行政法',
      publisher: '中国法制出版社',
      issued: { 'date-parts': [[1995]] },
    },
    {
      id: 'article-1',
      type: 'article-journal',
      language: 'en-US',
      author: [{ given: 'Charles A.', family: 'Reich' }],
      title: 'The New Property',
      'container-title': 'Yale Law Journal',
      volume: '73',
      page: '733-787',
      issued: { 'date-parts': [[1964]] },
    },
    {
      id: 'case-1',
      type: 'legal_case',
      language: 'zh-CN',
      title: '荣宝英诉王阳、永诚财产保险股份有限公司江阴支公司机动车交通事故责任纠纷案',
      'collection-title': '最高人民法院指导案例',
      'collection-number': '24',
      'available-date': { 'date-parts': [[2014]] },
    },
    {
      id: 'law-1',
      type: 'legislation',
      language: 'zh-CN',
      title: '中华人民共和国民法典',
      section: '1224',
    },
  ],
  null,
  2,
);

const LANGUAGES: Record<string, string> = {
  'zh-CN': '中文 (zh-CN)',
  'en-US': 'English (en-US)',
  'de-DE': 'Deutsch (de-DE)',
  'fr-FR': 'Français (fr-FR)',
  'ja-JP': '日本語 (ja-JP)',
};

const CSL_TYPE_LABELS: Record<string, string> = {
  book: '图书',
  'article-journal': '期刊文章',
  'article-newspaper': '报纸文章',
  'article-magazine': '杂志文章',
  chapter: '析出章节/评注',
  thesis: '学位论文',
  'paper-conference': '会议论文',
  legal_case: '司法案例',
  legislation: '法律法规',
  regulation: '规章规范',
  report: '报告/文件',
  webpage: '网络文献',
  post: '帖子/公众号',
  'post-weblog': '博客文章',
};

function inferItemLanguage(item: CslItem): string {
  const sample = [
    item.title,
    item['container-title'],
    item.publisher,
    ...(Array.isArray(item.author) ? item.author.map((a: any) => a?.literal || `${a?.family || ''} ${a?.given || ''}`) : []),
  ]
    .filter(Boolean)
    .join(' ');

  if (/[ぁ-ゟ゠-ヿ]/.test(sample)) return 'ja-JP';
  if (/[\u4e00-\u9fa5]/.test(sample)) return 'zh-CN';
  if (/[äöüßÄÖÜ]/.test(sample)) return 'de-DE';
  if (/[éèêëàâîïôùûçœ]/i.test(sample)) return 'fr-FR';
  return 'en-US';
}

function summarizeAuthor(item: CslItem): string {
  const people = item.author || item.editor || item.compiler;
  if (!Array.isArray(people) || !people.length) return item.authority || '';
  const names = people
    .slice(0, 2)
    .map((p: any) => p.literal || [p.given, p.family].filter(Boolean).join(' '))
    .filter(Boolean);
  return names.join('、') + (people.length > 2 ? ' 等' : '');
}

function PreviewFormatted({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*[^*]+\*)/g).map((part, idx) =>
        part.startsWith('*') && part.endsWith('*') ? (
          <i key={idx}>{part.slice(1, -1)}</i>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        ),
      )}
    </>
  );
}

export default function CslEditor({ onGenerate }: { onGenerate: (items: Citation[]) => void }) {
  const [json, setJson] = useState('');
  const [items, setItems] = useState<CslItem[]>([]);
  const [references, setReferences] = useState<CslReference[]>([]);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [jsonCollapsed, setJsonCollapsed] = useState(false);

  const parse = (value: string, autoCollapse = false) => {
    try {
      const parsed = parseCslInput(value) as CslItem[];
      const prevById = new Map<string, CslItem>(items.map((it) => [it.id, it]));
      const mergedItems: CslItem[] = parsed.map((nextItem) => {
        const prev = prevById.get(nextItem.id);
        // Preserve manual language selection if JSON had no language
        if (!nextItem.language && prev?.language) {
          return { ...nextItem, language: prev.language };
        }
        return nextItem;
      });

      const validIds = new Set(mergedItems.map((it) => it.id));
      const keptRefs = references.filter((ref) => validIds.has(ref.id));
      const existingRefIds = new Set(keptRefs.map((ref) => ref.id));
      const addedRefs: CslReference[] = mergedItems
        .filter((it) => !existingRefIds.has(it.id))
        .map((it) => ({
          key: crypto.randomUUID(),
          id: it.id,
          locator: it.type === 'legislation' && it.section ? String(it.section) : '',
          label: it.type === 'legislation' ? 'section' : 'page',
        }));

      const nextRefs = [...keptRefs, ...addedRefs];
      setItems(mergedItems);
      setReferences(nextRefs.length ? nextRefs : mergedItems.map((it) => ({ key: crypto.randomUUID(), id: it.id, locator: '', label: 'page' })));
      setError('');
      setDirty(false);
      if (autoCollapse && mergedItems.length > 0) {
        setJsonCollapsed(true);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const importFile = async (file?: File) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError('文件超过 2 MB，请分批导出后导入。');
      return;
    }
    try {
      const value = await file.text();
      setJson(value);
      parse(value, true);
    } catch {
      setError('文件读取失败，请确认编码为 UTF-8 JSON。');
    }
  };

  const livePreviews = useMemo(() => {
    if (!items.length || !references.length) return { texts: [] as string[], renderError: '' };
    try {
      return { texts: renderReferences(items, references), renderError: '' };
    } catch (err) {
      return { texts: [], renderError: (err as Error).message };
    }
  }, [items, references]);

  const autoDetectLanguages = () => {
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        language: item.language || inferItemLanguage(item),
      })),
    );
  };

  const fillEmptyAsChinese = () => {
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        language: item.language || 'zh-CN',
      })),
    );
  };

  const generate = () => {
    try {
      const rendered = renderReferences(items, references);
      onGenerate(
        references.map((ref, index) => {
          const item = items.find((it) => it.id === ref.id)!;
          return {
            id: crypto.randomUUID(),
            original: JSON.stringify(item, null, 2),
            formatted: rendered[index],
            docTypeLabel: CSL_TYPE_LABELS[item.type] || item.type,
            pubName: item['container-title'] || item['collection-title'] || '',
            style: CitationStyle.LEGAL,
            provider: AIProvider.LOCAL_ONLY,
            source: 'csl',
            timestamp: Date.now(),
            warnings: getCslWarnings(item, ref.locator),
          };
        }),
      );
      setError('');
    } catch (err) {
      setError(`无法生成引注：${(err as Error).message}`);
    }
  };

  const updateReference = (key: string, patch: Partial<CslReference>) =>
    setReferences((prev) => prev.map((ref) => (ref.key === key ? { ...ref, ...patch } : ref)));

  const missingLangCount = items.filter((it) => !it.language).length;

  return (
    <div className="csl-studio">
      <div className="csl-scroll-body">
        <div
          className={`csl-dropzone ${isDragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void importFile(file);
          }}
        >
          <div className="dropzone-actions">
            <label className="btn-secondary-sm upload-btn">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                <path d="M10 13V3m0 0L6.5 6.5M10 3l3.5 3.5M3.5 13.5v2a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>导入 Zotero CSL JSON</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  void importFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            <div className="dropzone-links">
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setJson(EXAMPLE_CSL);
                  parse(EXAMPLE_CSL, false);
                }}
              >
                载入多语种示例
              </button>
              {items.length > 0 && (
                <button
                  type="button"
                  className="link-btn muted"
                  onClick={() => setJsonCollapsed((v) => !v)}
                >
                  {jsonCollapsed ? '展开 JSON 源码' : '收起 JSON 源码'}
                </button>
              )}
            </div>
          </div>

          {!jsonCollapsed && (
            <div className="code-editor-box">
              <textarea
                aria-label="CSL JSON 文献数据"
                className="csl-json-textarea"
                value={json}
                onChange={(e) => {
                  setJson(e.target.value);
                  setDirty(true);
                }}
                placeholder={'支持拖拽 .json 文件至此，或从 Zotero「导出条目 → CSL JSON」后粘贴：\n[\n  { "id": "1", "type": "book", "language": "zh-CN", "title": "美国行政法", ... }\n]'}
                spellCheck={false}
              />
              <div className="code-editor-footer">
                <span>{dirty ? 'JSON 已修改，点击右侧按钮同步更新文献（保留已填定位）' : '支持中文、英、德、法、日五语种《法学引注手册（第二版）》原生 CSL'}</span>
                <button
                  type="button"
                  className={`btn-secondary-sm ${dirty ? 'highlight-border' : ''}`}
                  disabled={!json.trim()}
                  onClick={() => parse(json)}
                >
                  {items.length && dirty ? '同步 JSON 变更' : '解析 JSON 文献'}
                </button>
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="alert-banner error" role="alert">
            <span>{error}</span>
          </div>
        )}

        {items.length > 0 && (
          <div className="csl-workbench">
            <div className="csl-batch-bar">
              <span className="csl-count-text">
                已载入 <strong>{items.length}</strong> 篇文献 · 共 <strong>{references.length}</strong> 处脚注引用
              </span>
              <div className="csl-batch-actions">
                <button
                  type="button"
                  className="chip-action-btn"
                  onClick={autoDetectLanguages}
                  title="根据标题与作者文字自动补全未填 language 字段"
                >
                  智能识别语种{missingLangCount > 0 ? ` (${missingLangCount})` : ''}
                </button>
                {missingLangCount > 0 && (
                  <button
                    type="button"
                    className="chip-action-btn"
                    onClick={fillEmptyAsChinese}
                    title="将所有未设置 language 的文献设为 zh-CN"
                  >
                    空缺设为中文
                  </button>
                )}
              </div>
            </div>

            <div className="csl-ref-list">
              {references.map((ref, index) => {
                const item = items.find((it) => it.id === ref.id);
                if (!item) return null;
                const previewText = livePreviews.texts[index] || '';
                const itemWarnings = getCslWarnings(item, ref.locator);
                const authorSummary = summarizeAuthor(item);

                return (
                  <div className="csl-ref-card" key={ref.key}>
                    <div className="csl-ref-head">
                      <span className="ref-index">{String(index + 1).padStart(2, '0')}</span>
                      <span className="badge-tint">{CSL_TYPE_LABELS[item.type] || item.type}</span>
                      <div className="csl-ref-title" title={item.title || '未命名文献'}>
                        <strong>{item.title || '（无标题文献 / 法律评注）'}</strong>
                        {authorSummary && <span className="csl-ref-author"> · {authorSummary}</span>}
                      </div>
                      <div className="csl-ref-head-btns">
                        <button
                          type="button"
                          className="link-btn"
                          disabled={references.length >= 200}
                          onClick={() =>
                            setReferences((prev) => [
                              ...prev.slice(0, index + 1),
                              { ...ref, key: crypto.randomUUID(), locator: '' },
                              ...prev.slice(index + 1),
                            ])
                          }
                          title="为同一篇文献新增一处不同页码的引用"
                        >
                          + 再次引用
                        </button>
                        {references.length > 1 && (
                          <button
                            type="button"
                            className="icon-remove-btn"
                            aria-label={`移除第 ${index + 1} 处引用`}
                            title="移除此处引用"
                            onClick={() => setReferences((prev) => prev.filter((r) => r.key !== ref.key))}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="csl-controls-grid">
                      <label className="mini-field">
                        <span>语种规则</span>
                        <select
                          aria-label={`第 ${index + 1} 条文献语言`}
                          value={item.language || ''}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((i) => (i.id === item.id ? { ...i, language: e.target.value } : i)),
                            )
                          }
                        >
                          <option value="">默认 (English)</option>
                          {!Object.prototype.hasOwnProperty.call(LANGUAGES, item.language || '') && item.language && (
                            <option value={item.language}>{item.language}</option>
                          )}
                          {Object.entries(LANGUAGES).map(([code, label]) => (
                            <option key={code} value={code}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="mini-field">
                        <span>定位类型</span>
                        <select
                          aria-label={`第 ${index + 1} 处定位类型`}
                          value={ref.label}
                          onChange={(e) => updateReference(ref.key, { label: e.target.value })}
                        >
                          {Object.entries(LOCATOR_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="mini-field">
                        <span>具体引文定位</span>
                        <input
                          aria-label={`第 ${index + 1} 处引用定位`}
                          value={ref.locator}
                          onChange={(e) => updateReference(ref.key, { locator: e.target.value })}
                          placeholder={ref.label === 'page' ? '如 18 或 737-738' : '如 1224'}
                        />
                      </label>
                    </div>

                    {previewText && (
                      <div className="csl-live-preview">
                        <span className="preview-tag">实时预览</span>
                        <p className="preview-serif">
                          <PreviewFormatted text={previewText} />
                        </p>
                      </div>
                    )}

                    {itemWarnings.length > 0 && (
                      <div className="csl-inline-warnings">
                        {itemWarnings.map((w, wi) => (
                          <span key={wi} className="warn-line">⚠ {w}</span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <details className="csl-guide-details">
          <summary>Zotero CSL 特殊文献字段填写说明</summary>
          <div className="csl-guide-content">
            <p><strong>语种识别：</strong>原样式在 <code>language</code> 留空时默认按英文排版，中文文献请设为 <code>zh-CN</code>（可点击上方“智能识别语种”一键补全）。</p>
            <p><strong>司法案例：</strong>指导性案例填写 <code>collection-title</code>、<code>collection-number</code> 与发布年份 <code>available-date</code>；公报案例填写 <code>container-title</code>、<code>issue</code>、<code>available-date</code>；普通裁判文书填写法院 <code>authority</code>、案号 <code>number</code>、文书类型 <code>genre</code>。</p>
            <p><strong>外文文献：</strong>德文法律评注使用 <code>chapter</code> 类型并留空标题；纪念/祝贺文集书名填入 <code>collection-title</code>。法文及英国判例建议人工复核。</p>
          </div>
        </details>
      </div>

      <button
        type="button"
        className="btn-primary generate-cta"
        disabled={!references.length || Boolean(livePreviews.renderError)}
        onClick={generate}
      >
        <span>生成并写入右侧结果列表{references.length ? `（${references.length} 条）` : ''}</span>
        <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}
