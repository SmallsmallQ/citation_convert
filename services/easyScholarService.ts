import { CitationDocType } from '../types';
import { resolveApiPath } from './apiBase';

export const shouldLookupPublicationRank = (docType: CitationDocType, pubName: string) => {
  if (!pubName) return false;
  if (pubName.includes("出版社") || pubName.includes("印书馆") || pubName.includes("书局")) return false;

  return [
    CitationDocType.JOURNAL_ARTICLE,
    CitationDocType.COLLECTION_ARTICLE,
    CitationDocType.NEWSPAPER_ARTICLE,
    CitationDocType.ENGLISH_ARTICLE,
  ].includes(docType);
};

const STORAGE_CACHE_KEY = 'easyscholar_rank_cache_v2';
const LEGACY_SESSION_CACHE_KEY = 'easyscholar_rank_cache_v1';
const HIT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const EMPTY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_LOCAL_ENTRIES = 500;

// 官方数据集映射 (easyScholar 标准库)
const RANK_MAP: Record<string, string> = {
  pku: '北大核心',
  cssci: '南大核心',
  zhongguokejihexin: '科技核心',
  sciwarn: '预警期刊',
  cscd: 'CSCD',
  ssci: 'SSCI',
  sci: 'SCI',
  ei: 'EI',
  jcr: 'IF',
};

// 法学专项数据集 UUID
const MONITOR_UUIDS = {
  NEGATIVE: '1866000451577192448',   // 华政负面
  LAW_C_EXT: '1959186565267394560',  // 法C扩
  LAW_C_BOOK: '1959184426008776704', // 法C集
  CSSCI_BOOK: '1653331106809507840', // CSSCI集刊
  CLSCI: '1642199434173014016',      // CLSCI
};

export interface RankTag {
  label: string;
  value: string;
  type: 'official' | 'custom' | 'negative' | 'legal_core';
}

export interface EasyScholarRank {
  tags: RankTag[];
  isNegative: boolean;
}

interface StoredRankEntry {
  value: EasyScholarRank;
  updatedAt: number;
  expiresAt: number;
}

const memoryCache = new Map<string, StoredRankEntry>();
const inflightCache = new Map<string, Promise<EasyScholarRank>>();

const cleanPublicationName = (name: string): string =>
  name
    .trim()
    .replace(/^[\s《〈「『“"'【\[]+|[\s》〉」』”"'】\]]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeCacheKey = (name: string): string =>
  cleanPublicationName(name)
    .replace(/[•∙⋅]/g, '·')
    .toLowerCase();

const getStorage = (): Storage | null => {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {}
  try {
    if (typeof sessionStorage !== 'undefined') return sessionStorage;
  } catch {}
  return null;
};

const readPersistentCache = (cacheKey: string, rawTrimmed: string): EasyScholarRank | null => {
  const now = Date.now();
  const mem = memoryCache.get(cacheKey);
  if (mem) {
    if (mem.expiresAt > now) return mem.value;
    memoryCache.delete(cacheKey);
  }

  const storage = getStorage();
  if (storage) {
    try {
      const raw = storage.getItem(STORAGE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, StoredRankEntry>;
        const entry = parsed?.[cacheKey];
        if (entry && entry.value && typeof entry.expiresAt === 'number' && entry.expiresAt > now) {
          memoryCache.set(cacheKey, entry);
          return entry.value;
        }
      }
    } catch {}
  }

  // Fallback compatibility with legacy sessionStorage cache
  try {
    const legacyRaw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(LEGACY_SESSION_CACHE_KEY) : null;
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw);
      const legacyHit = legacyParsed?.[rawTrimmed] || legacyParsed?.[cleanPublicationName(rawTrimmed)];
      if (legacyHit && Array.isArray(legacyHit.tags)) {
        writePersistentCache(cacheKey, legacyHit, true);
        return legacyHit;
      }
    }
  } catch {}

  return null;
};

const writePersistentCache = (cacheKey: string, value: EasyScholarRank, hasData: boolean) => {
  const now = Date.now();
  const entry: StoredRankEntry = {
    value,
    updatedAt: now,
    expiresAt: now + (hasData ? HIT_TTL_MS : EMPTY_TTL_MS),
  };
  memoryCache.set(cacheKey, entry);

  const storage = getStorage();
  if (!storage) return;

  try {
    const raw = storage.getItem(STORAGE_CACHE_KEY);
    const parsed: Record<string, StoredRankEntry> = raw ? JSON.parse(raw) : {};

    for (const [k, item] of Object.entries(parsed)) {
      if (!item || typeof item.expiresAt !== 'number' || item.expiresAt <= now) {
        delete parsed[k];
      }
    }

    parsed[cacheKey] = entry;

    const keys = Object.keys(parsed);
    if (keys.length > MAX_LOCAL_ENTRIES) {
      keys
        .sort((a, b) => (parsed[a]?.updatedAt || 0) - (parsed[b]?.updatedAt || 0))
        .slice(0, keys.length - MAX_LOCAL_ENTRIES)
        .forEach((oldestKey) => {
          delete parsed[oldestKey];
        });
    }

    storage.setItem(STORAGE_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota errors
  }
};

export const fetchPublicationRank = async (name: string): Promise<EasyScholarRank> => {
  const cleanedName = cleanPublicationName(name);
  const cacheKey = normalizeCacheKey(name);
  if (!cleanedName || !cacheKey) return { tags: [], isNegative: false };

  const cached = readPersistentCache(cacheKey, name.trim());
  if (cached) return cached;

  const existing = inflightCache.get(cacheKey);
  if (existing) return existing;

  const request = (async (): Promise<EasyScholarRank> => {
    try {
      const apiBase = resolveApiPath('api/easyscholar/rank');
      const url = `${apiBase}?publicationName=${encodeURIComponent(cleanedName)}`;
      const response = await fetch(url);
      if (!response.ok) return { tags: [], isNegative: false };

      const result = await response.json();
      const tags: RankTag[] = [];
      let isNegative = false;

      if (result.code === 200 && result.data) {
        const { officialRank, customRank } = result.data;

        const allRanks = officialRank?.all || {};
        Object.keys(allRanks).forEach((key) => {
          if (RANK_MAP[key]) {
            tags.push({ label: RANK_MAP[key], value: allRanks[key], type: 'official' });
          }
          if (key === 'sciwarn') isNegative = true;
        });

        if (customRank && customRank.rank) {
          customRank.rank.forEach((rankStr: string) => {
            const [uuid, rankIdxStr] = rankStr.split('&&&');
            const rankIdx = parseInt(rankIdxStr, 10);
            const info = customRank.rankInfo?.find((i: any) => i.uuid === uuid);

            if (info) {
              let rankText = '';
              switch (rankIdx) {
                case 1: rankText = info.oneRankText; break;
                case 2: rankText = info.twoRankText; break;
                case 3: rankText = info.threeRankText; break;
                case 4: rankText = info.fourRankText; break;
                case 5: rankText = info.fiveRankText; break;
              }

              const isNegativeDataset = uuid === MONITOR_UUIDS.NEGATIVE;
              if (isNegativeDataset) isNegative = true;

              let type: 'custom' | 'negative' | 'legal_core' = 'custom';
              if (isNegativeDataset) type = 'negative';
              else if (
                [
                  MONITOR_UUIDS.CLSCI,
                  MONITOR_UUIDS.LAW_C_EXT,
                  MONITOR_UUIDS.LAW_C_BOOK,
                  MONITOR_UUIDS.CSSCI_BOOK,
                ].includes(uuid)
              ) {
                type = 'legal_core';
              }

              tags.push({
                label: info.abbName || '数据集',
                value: rankText?.trim() || '命中',
                type,
              });
            }
          });
        }
      }

      const resolved = { tags, isNegative };
      if (result.code === 200 && result.configured !== false) {
        writePersistentCache(cacheKey, resolved, Boolean(result.data));
      }
      return resolved;
    } catch (e) {
      console.error('easyScholar API Error:', e);
      return { tags: [], isNegative: false };
    } finally {
      inflightCache.delete(cacheKey);
    }
  })();

  inflightCache.set(cacheKey, request);
  return request;
};
