import { CustomApiSettings, KeyStorageMode } from '../types';

const LEGACY_API_SETTINGS_KEY = 'smallq_citation_api_v1';
const PREFS_STORAGE_KEY = 'smallq_citation_prefs_v2';
const SESSION_KEYS_STORAGE_KEY = 'smallq_citation_keys_session_v2';
const LOCAL_KEYS_STORAGE_KEY = 'smallq_citation_keys_local_v2';

const DEFAULT_SETTINGS: CustomApiSettings = {
  deepseekKey: '',
  geminiKey: '',
  enableRankLookup: true,
  keyStorageMode: 'session',
};

const isValidMode = (value: unknown): value is KeyStorageMode =>
  value === 'session' || value === 'memory' || value === 'local';

const readJson = (storage: Storage | undefined, key: string): Record<string, unknown> => {
  if (!storage) return {};
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const clearStoredApiKeys = (): void => {
  try {
    sessionStorage.removeItem(SESSION_KEYS_STORAGE_KEY);
  } catch {}
  try {
    localStorage.removeItem(LOCAL_KEYS_STORAGE_KEY);
    localStorage.removeItem(LEGACY_API_SETTINGS_KEY);
  } catch {}
};

export const loadApiSettings = (): CustomApiSettings => {
  try {
    const prefs = readJson(typeof localStorage !== 'undefined' ? localStorage : undefined, PREFS_STORAGE_KEY);
    const hasV2Prefs = Object.keys(prefs).length > 0;

    if (!hasV2Prefs) {
      // One-time migration from legacy localStorage blob: move keys out of localStorage into sessionStorage
      const legacy = readJson(typeof localStorage !== 'undefined' ? localStorage : undefined, LEGACY_API_SETTINGS_KEY);
      if (Object.keys(legacy).length > 0) {
        const migrated: CustomApiSettings = {
          deepseekKey: typeof legacy.deepseekKey === 'string' ? legacy.deepseekKey : '',
          geminiKey: typeof legacy.geminiKey === 'string' ? legacy.geminiKey : '',
          enableRankLookup: legacy.enableRankLookup !== false,
          keyStorageMode: 'session',
        };
        saveApiSettings(migrated);
        try {
          localStorage.removeItem(LEGACY_API_SETTINGS_KEY);
        } catch {}
        return migrated;
      }
      return { ...DEFAULT_SETTINGS };
    }

    const keyStorageMode: KeyStorageMode = isValidMode(prefs.keyStorageMode) ? prefs.keyStorageMode : 'session';
    const enableRankLookup = prefs.enableRankLookup !== false;

    if (keyStorageMode === 'memory') {
      return { deepseekKey: '', geminiKey: '', enableRankLookup, keyStorageMode };
    }

    const keyStore =
      keyStorageMode === 'local'
        ? readJson(typeof localStorage !== 'undefined' ? localStorage : undefined, LOCAL_KEYS_STORAGE_KEY)
        : readJson(typeof sessionStorage !== 'undefined' ? sessionStorage : undefined, SESSION_KEYS_STORAGE_KEY);

    return {
      deepseekKey: typeof keyStore.deepseekKey === 'string' ? keyStore.deepseekKey : '',
      geminiKey: typeof keyStore.geminiKey === 'string' ? keyStore.geminiKey : '',
      enableRankLookup,
      keyStorageMode,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
};

export const saveApiSettings = (settings: CustomApiSettings): void => {
  const mode: KeyStorageMode = isValidMode(settings.keyStorageMode) ? settings.keyStorageMode : 'session';

  try {
    localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({
        enableRankLookup: settings.enableRankLookup,
        keyStorageMode: mode,
      }),
    );
    localStorage.removeItem(LEGACY_API_SETTINGS_KEY);
  } catch {}

  // Always clear both key stores first so switching to stricter mode immediately purges old keys
  try {
    sessionStorage.removeItem(SESSION_KEYS_STORAGE_KEY);
  } catch {}
  try {
    localStorage.removeItem(LOCAL_KEYS_STORAGE_KEY);
  } catch {}

  const hasKey = Boolean(settings.deepseekKey.trim() || settings.geminiKey.trim());
  if (!hasKey || mode === 'memory') return;

  const payload = JSON.stringify({
    deepseekKey: settings.deepseekKey.trim(),
    geminiKey: settings.geminiKey.trim(),
  });

  try {
    if (mode === 'session') {
      sessionStorage.setItem(SESSION_KEYS_STORAGE_KEY, payload);
    } else if (mode === 'local') {
      localStorage.setItem(LOCAL_KEYS_STORAGE_KEY, payload);
    }
  } catch {}
};
