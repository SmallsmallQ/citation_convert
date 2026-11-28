import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MANUAL_QUICK_GUIDE } from '../constants';

interface QuickGuideModalProps {
  open: boolean;
  onClose: () => void;
  onUseExample: (example: string) => void;
}

export default function QuickGuideModal({ open, onClose, onUseExample }: QuickGuideModalProps) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('全部');
  const inputRef = useRef<HTMLInputElement>(null);

  const categories = useMemo(
    () => ['全部', ...Array.from(new Set(MANUAL_QUICK_GUIDE.map((item) => item.category)))],
    [],
  );

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const filtered = MANUAL_QUICK_GUIDE.filter((item) => {
    const matchCategory = activeCategory === '全部' || item.category === activeCategory;
    if (!matchCategory) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return `${item.category} ${item.title} ${item.rule} ${item.example} ${item.note || ''}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-dialog guide-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="引注体例速查"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-search-bar">
          <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索引注体例，如：译著、指导案例、公众号…"
            aria-label="搜索引注体例"
          />
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="关闭">×</button>
        </div>

        <div className="guide-category-bar" role="tablist" aria-label="文献类别筛选">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={activeCategory === cat}
              className={`pill-chip ${activeCategory === cat ? 'active' : ''}`}
              onClick={() => setActiveCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="modal-body guide-list">
          {filtered.length === 0 ? (
            <div className="modal-empty">未找到匹配的体例说明，试试搜索“期刊”“案例”或“文号”。</div>
          ) : (
            filtered.map((item) => (
              <div className="guide-card" key={item.title}>
                <div className="guide-card-head">
                  <div>
                    <span className="badge-tint">{item.category}</span>
                    <h3>{item.title}</h3>
                  </div>
                  <button
                    type="button"
                    className="btn-ghost-sm"
                    onClick={() => {
                      onUseExample(item.example.replace(/\*([^*]+)\*/g, '$1'));
                      onClose();
                    }}
                  >
                    填入示例 ↗
                  </button>
                </div>
                <p className="guide-rule">{item.rule}</p>
                <div className="code-shell-mini">
                  {item.example.split(/(\*[^*]+\*)/g).map((part, idx) =>
                    part.startsWith('*') && part.endsWith('*') ? (
                      <i key={idx}>{part.slice(1, -1)}</i>
                    ) : (
                      <React.Fragment key={idx}>{part}</React.Fragment>
                    ),
                  )}
                </div>
                {item.note && <p className="guide-note">{item.note}</p>}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
