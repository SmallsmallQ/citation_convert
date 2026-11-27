import React, { useEffect, useState } from 'react';
import { CustomApiSettings } from '../types';

interface ApiSettingsModalProps {
  open: boolean;
  settings: CustomApiSettings;
  onSave: (next: CustomApiSettings) => void;
  onClose: () => void;
}

export default function ApiSettingsModal({ open, settings, onSave, onClose }: ApiSettingsModalProps) {
  const [draft, setDraft] = useState<CustomApiSettings>(settings);

  useEffect(() => {
    if (open) setDraft(settings);
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      deepseekKey: draft.deepseekKey.trim(),
      geminiKey: draft.geminiKey.trim(),
      enableRankLookup: draft.enableRankLookup,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-dialog settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow-text">PREFERENCES &amp; API</span>
            <h2 id="settings-modal-title">引擎与接口设置</h2>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="关闭设置">×</button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body settings-form">
          <div className="callout-box">
            <strong>本地规则优先机制：</strong>
            常见中文图书、期刊、知网 GB/T 条目、法律法规、司法案例及标准英日文献均在浏览器本地秒级完成，无需任何密钥。仅当遇到格式高度残缺或特殊跨体例转换时，才会调用下方 AI 接口兜底。
          </div>

          <label className="field-block">
            <span className="field-label">
              自定义 DeepSeek API Key <small>（可选，留空则使用站点默认代理）</small>
            </span>
            <input
              type="password"
              autoComplete="off"
              placeholder="sk-..."
              value={draft.deepseekKey}
              onChange={(e) => setDraft((prev) => ({ ...prev, deepseekKey: e.target.value }))}
            />
          </label>

          <label className="field-block">
            <span className="field-label">
              自定义 Gemini API Key <small>（可选，留空则使用默认环境变量）</small>
            </span>
            <input
              type="password"
              autoComplete="off"
              placeholder="AIza..."
              value={draft.geminiKey}
              onChange={(e) => setDraft((prev) => ({ ...prev, geminiKey: e.target.value }))}
            />
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={draft.enableRankLookup}
              onChange={(e) => setDraft((prev) => ({ ...prev, enableRankLookup: e.target.checked }))}
            />
            <div>
              <strong>启用期刊核心等级自动核验（easyScholar）</strong>
              <p>识别出期刊或集刊名称时，自动标注 CLSCI、CSSCI、北大核心、SSCI 及负面预警标签。</p>
            </div>
          </label>

          <p className="privacy-hint">
            所有自定义密钥仅保存在您当前浏览器的 <code>localStorage</code> 中，仅在需要 AI 兜底时直连对应模型官方接口。
          </p>

          <div className="modal-footer">
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() => setDraft({ deepseekKey: '', geminiKey: '', enableRankLookup: true })}
            >
              恢复默认
            </button>
            <div className="modal-footer-actions">
              <button type="button" className="btn-secondary-sm" onClick={onClose}>取消</button>
              <button type="submit" className="btn-primary-sm">保存设置</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
