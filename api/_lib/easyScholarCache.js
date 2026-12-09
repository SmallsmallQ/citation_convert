import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_HIT_TTL_MS = Number(process.env.EASYSCHOLAR_CACHE_TTL_MS) || 90 * 24 * 60 * 60 * 1000;
const DEFAULT_EMPTY_TTL_MS = Number(process.env.EASYSCHOLAR_EMPTY_TTL_MS) || 14 * 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = Number(process.env.EASYSCHOLAR_CACHE_MAX_ENTRIES) || 5000;
const MIN_UPSTREAM_INTERVAL_MS = 520;
const UPSTREAM_TIMEOUT_MS = 10000;

const memoryCache = new Map();
const inflightRequests = new Map();

let diskLoaded = false;
let activeCacheFile = '';
let saveTimer = null;
let totalHits = 0;
let totalMisses = 0;
let upstreamChain = Promise.resolve();
let lastUpstreamAt = 0;

export const cleanPublicationName = (rawName) =>
  String(rawName || '')
    .trim()
    .replace(/^[\s《〈「『“"'【\[]+|[\s》〉」』”"'】\]]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const normalizePublicationCacheKey = (rawName) =>
  cleanPublicationName(rawName)
    .replace(/[•∙⋅]/g, '·')
    .toLowerCase();

const resolveCacheFilePath = () => {
  if (process.env.EASYSCHOLAR_CACHE_FILE) {
    return path.resolve(process.env.EASYSCHOLAR_CACHE_FILE);
  }
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return '/tmp/easyscholar-cache.json';
  }
  return path.resolve(process.cwd(), '.cache', 'easyscholar-cache.json');
};

const ensureDiskLoaded = () => {
  const targetFile = resolveCacheFilePath();
  if (diskLoaded && activeCacheFile === targetFile) return;

  diskLoaded = true;
  activeCacheFile = targetFile;
  memoryCache.clear();

  try {
    if (!fs.existsSync(targetFile)) return;
    const raw = fs.readFileSync(targetFile, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw);
    const entries = parsed?.entries && typeof parsed.entries === 'object' ? parsed.entries : {};
    const now = Date.now();

    for (const [key, entry] of Object.entries(entries)) {
      if (
        entry &&
        typeof entry === 'object' &&
        entry.payload &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now
      ) {
        memoryCache.set(key, entry);
      }
    }
  } catch (err) {
    console.warn('[easyScholarCache] Failed to load cache file, starting fresh:', err?.message || err);
  }
};

const pruneIfNeeded = () => {
  const now = Date.now();
  for (const [key, entry] of memoryCache.entries()) {
    if (!entry || entry.expiresAt <= now) {
      memoryCache.delete(key);
    }
  }

  if (memoryCache.size <= MAX_CACHE_ENTRIES) return;

  const sortedKeys = Array.from(memoryCache.entries())
    .sort((a, b) => (a[1].updatedAt || 0) - (b[1].updatedAt || 0))
    .map(([key]) => key);

  const removeCount = memoryCache.size - MAX_CACHE_ENTRIES;
  for (let i = 0; i < removeCount; i += 1) {
    memoryCache.delete(sortedKeys[i]);
  }
};

const writeCacheToDiskSync = () => {
  if (!activeCacheFile) activeCacheFile = resolveCacheFilePath();
  pruneIfNeeded();

  const serialized = JSON.stringify(
    {
      version: 1,
      updatedAt: Date.now(),
      entries: Object.fromEntries(memoryCache.entries()),
    },
    null,
    2,
  );

  const tryWrite = (filePath) => {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpFile = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, serialized, 'utf8');
    fs.renameSync(tmpFile, filePath);
  };

  try {
    tryWrite(activeCacheFile);
  } catch (err) {
    if (activeCacheFile !== '/tmp/easyscholar-cache.json') {
      try {
        activeCacheFile = '/tmp/easyscholar-cache.json';
        tryWrite(activeCacheFile);
        return;
      } catch {}
    }
    console.warn('[easyScholarCache] Failed to persist cache file:', err?.message || err);
  }
};

const schedulePersist = () => {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    writeCacheToDiskSync();
  }, 150);
  if (typeof saveTimer.unref === 'function') {
    saveTimer.unref();
  }
};

export const flushEasyScholarCache = () => {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (diskLoaded) {
    writeCacheToDiskSync();
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const runPacedUpstream = (task) => {
  const scheduled = upstreamChain.then(async () => {
    const elapsed = Date.now() - lastUpstreamAt;
    if (elapsed < MIN_UPSTREAM_INTERVAL_MS) {
      await sleep(MIN_UPSTREAM_INTERVAL_MS - elapsed);
    }
    lastUpstreamAt = Date.now();
    return task();
  });

  upstreamChain = scheduled.catch(() => {});
  return scheduled;
};

const fetchEasyScholarOnce = async (secretKey, queryName, fetchImpl = fetch) => {
  const upstreamUrl = new URL('https://www.easyscholar.cc/open/getPublicationRank');
  upstreamUrl.searchParams.set('secretKey', secretKey);
  upstreamUrl.searchParams.set('publicationName', queryName);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const response = await fetchImpl(upstreamUrl, { signal: controller.signal });
    const text = await response.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return { status: response.status, text, parsed };
  } finally {
    clearTimeout(timer);
  }
};

const isRateLimitedPayload = (status, parsed) => {
  if (status === 429) return true;
  if (!parsed || typeof parsed !== 'object') return false;
  if (parsed.code === 429) return true;
  const msg = String(parsed.msg || parsed.message || '');
  return parsed.code !== 200 && /频繁|限流|过快|rate|limit|qps/i.test(msg);
};

export const lookupPublicationRankCached = async (rawName, secretKey, options = {}) => {
  if (!secretKey) {
    return {
      status: 200,
      cacheStatus: 'BYPASS',
      payload: { code: 200, data: null, configured: false },
    };
  }

  const queryName = cleanPublicationName(rawName);
  const cacheKey = normalizePublicationCacheKey(rawName);
  if (!queryName || !cacheKey) {
    return {
      status: 200,
      cacheStatus: 'EMPTY',
      payload: { code: 200, data: null },
    };
  }

  ensureDiskLoaded();

  const now = Date.now();
  const existing = memoryCache.get(cacheKey);
  if (existing && existing.expiresAt > now && existing.payload) {
    existing.hits = (existing.hits || 0) + 1;
    totalHits += 1;
    return {
      status: 200,
      cacheStatus: 'HIT',
      payload: existing.payload,
    };
  }

  if (existing) {
    memoryCache.delete(cacheKey);
  }

  const inflight = inflightRequests.get(cacheKey);
  if (inflight) {
    const shared = await inflight;
    return {
      ...shared,
      cacheStatus: shared.cacheStatus === 'MISS' ? 'HIT' : shared.cacheStatus,
    };
  }

  const fetchImpl = options.fetchImpl || fetch;

  const task = (async () => {
    totalMisses += 1;
    let upstream = await runPacedUpstream(() => fetchEasyScholarOnce(secretKey, queryName, fetchImpl));

    if (isRateLimitedPayload(upstream.status, upstream.parsed)) {
      await sleep(650);
      upstream = await runPacedUpstream(() => fetchEasyScholarOnce(secretKey, queryName, fetchImpl));
    }

    if (upstream.status === 200 && upstream.parsed && upstream.parsed.code === 200) {
      const hasData = upstream.parsed.data != null;
      const ttl = hasData ? DEFAULT_HIT_TTL_MS : DEFAULT_EMPTY_TTL_MS;
      const timestamp = Date.now();

      memoryCache.set(cacheKey, {
        queryName,
        payload: upstream.parsed,
        updatedAt: timestamp,
        expiresAt: timestamp + ttl,
        hits: 0,
      });
      schedulePersist();

      return {
        status: 200,
        cacheStatus: 'MISS',
        payload: upstream.parsed,
      };
    }

    return {
      status: upstream.status || 502,
      cacheStatus: 'UNCACHED',
      payload: upstream.parsed || {
        code: upstream.status || 502,
        message: 'easyScholar API 返回格式异常。',
      },
    };
  })();

  inflightRequests.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inflightRequests.delete(cacheKey);
  }
};

export const getEasyScholarCacheStats = () => {
  ensureDiskLoaded();
  pruneIfNeeded();
  return {
    entries: memoryCache.size,
    hits: totalHits,
    misses: totalMisses,
    cacheFile: activeCacheFile || resolveCacheFilePath(),
  };
};

export const resetEasyScholarCacheForTests = () => {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  memoryCache.clear();
  inflightRequests.clear();
  diskLoaded = false;
  activeCacheFile = '';
  totalHits = 0;
  totalMisses = 0;
  lastUpstreamAt = 0;
};
