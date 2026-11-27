const API_BASE = '/api/easyscholar/rank';
const SESSION_CACHE_KEY = 'easyscholar_rank_cache_v1';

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

const inflightCache = new Map<string, Promise<EasyScholarRank>>();

const readSessionCache = (key: string): EasyScholarRank | null => {
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.[key] || null;
  } catch {
    return null;
  }
};

const writeSessionCache = (key: string, value: EasyScholarRank) => {
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const keys = Object.keys(parsed);
    if (keys.length > 150) {
      delete parsed[keys[0]];
    }
    parsed[key] = value;
    sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota errors
  }
};

export const fetchPublicationRank = async (name: string): Promise<EasyScholarRank> => {
  const normalizedName = name.trim();
  if (!normalizedName) return { tags: [], isNegative: false };

  const cached = readSessionCache(normalizedName);
  if (cached) return cached;

  const existing = inflightCache.get(normalizedName);
  if (existing) return existing;

  const request = (async (): Promise<EasyScholarRank> => {
    try {
      const url = `${API_BASE}?publicationName=${encodeURIComponent(normalizedName)}`;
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
              else if ([MONITOR_UUIDS.CLSCI, MONITOR_UUIDS.LAW_C_EXT, MONITOR_UUIDS.CSSCI_BOOK].includes(uuid)) {
                type = 'legal_core';
              }

              tags.push({
                label: info.abbName || '数据集',
                value: rankText || '命中',
                type,
              });
            }
          });
        }
      }

      const resolved = { tags, isNegative };
      if (result.code === 200 && result.data) {
        writeSessionCache(normalizedName, resolved);
      }
      return resolved;
    } catch (e) {
      console.error('easyScholar API Error:', e);
      return { tags: [], isNegative: false };
    } finally {
      inflightCache.delete(normalizedName);
    }
  })();

  inflightCache.set(normalizedName, request);
  return request;
};
