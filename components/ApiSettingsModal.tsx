import React, { useEffect, useState } from 'react';
import { CustomApiSettings, KeyStorageMode } from '../types';

interface ApiSettingsModalProps {
  open: boolean;
  settings: CustomApiSettings;
  onSave: (next: CustomApiSettings) => void;
  onClose: () => void;
}

const STORAGE_MODE_OPTIONS: Array<{ value: KeyStorageMode; label: string }> = [
  { value: 'session', label: '仅本次标签页会话有效（关闭即清除，推荐）' },
  { value: 'memory', label: '仅保存在内存（刷新页面即清除）' },
  { value: 'local', label: '记住在当前浏览器（仅限个人设备）' },
];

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
      keyStorageMode: draft.keyStorageMode,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        className="modal-dialog settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="settings-modal-title">接口设置</h2>
          <button type="button" className="icon-close-btn" onClick={onClose} autoFocus aria-label="关闭设置">×</button>
        </div>

        <div className="modal-body settings-form">
          <label className="field-block">
            <span className="field-label">DeepSeek 密钥</span>
            <input
              type="password"
              autoComplete="off"
              placeholder="留空则使用服务端代理接口"
              value={draft.deepseekKey}
              onChange={(e) => setDraft((prev) => ({ ...prev, deepseekKey: e.target.value }))}
            />
          </label>

          <label className="field-block">
            <span className="field-label">Gemini 密钥</span>
            <input
              type="password"
              autoComplete="off"
              placeholder="留空则使用默认接口"
              value={draft.geminiKey}
              onChange={(e) => setDraft((prev) => ({ ...prev, geminiKey: e.target.value }))}
            />
          </label>

          <label className="field-block">
            <span className="field-label">密钥保存策略</span>
            <select
              value={draft.keyStorageMode}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, keyStorageMode: e.target.value as KeyStorageMode }))
              }
            >
              {STORAGE_MODE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <p className="settings-hint">
            自填密钥仅用于浏览器直连模型接口。公共电脑建议使用「仅本次标签页会话有效」或「仅保存在内存」，避免密钥滞留在本地存储。
          </p>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={draft.enableRankLookup}
              onChange={(e) => setDraft((prev) => ({ ...prev, enableRankLookup: e.target.checked }))}
            />
            <strong>自动标注期刊核心等级</strong>
          </label>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() =>
              setDraft({
                deepseekKey: '',
                geminiKey: '',
                enableRankLookup: true,
                keyStorageMode: 'session',
              })
            }
          >
            清除密钥并恢复默认
          </button>
          <div className="modal-footer-actions">
            <button type="button" className="btn-secondary-sm" onClick={onClose}>取消</button>
            <button type="submit" className="btn-primary-sm">保存设置</button>
          </div>
        </div>
      </form>
    </div>
  );
}
