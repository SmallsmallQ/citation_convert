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
          <h2 id="settings-modal-title">接口设置</h2>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="关闭设置">×</button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body settings-form">
          <label className="field-block">
            <span className="field-label">DeepSeek 密钥</span>
            <input
              type="password"
              autoComplete="off"
              placeholder="选填，留空使用默认接口"
              value={draft.deepseekKey}
              onChange={(e) => setDraft((prev) => ({ ...prev, deepseekKey: e.target.value }))}
            />
          </label>

          <label className="field-block">
            <span className="field-label">Gemini 密钥</span>
            <input
              type="password"
              autoComplete="off"
              placeholder="选填，留空使用默认接口"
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
            <strong>自动标注期刊核心等级</strong>
          </label>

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
              <button type="submit" className="btn-primary-sm">保存</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
