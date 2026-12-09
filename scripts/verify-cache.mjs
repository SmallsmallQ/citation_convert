import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  cleanPublicationName,
  flushEasyScholarCache,
  getEasyScholarCacheStats,
  lookupPublicationRankCached,
  normalizePublicationCacheKey,
  resetEasyScholarCacheForTests,
} from '../api/_lib/easyScholarCache.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cite-es-cache-test-'));
const cacheFile = path.join(tmpDir, 'easyscholar-cache.json');
process.env.EASYSCHOLAR_CACHE_FILE = cacheFile;

try {
  resetEasyScholarCacheForTests();

  // 1. Normalization tests
  assert.equal(cleanPublicationName(' 《法学研究》 '), '法学研究');
  assert.equal(normalizePublicationCacheKey('《Yale  Law   Journal》'), 'yale law journal');
  assert.equal(normalizePublicationCacheKey('yale law journal'), 'yale law journal');

  // 2. MISS -> HIT & bracket/case normalization
  let upstreamCalls = 0;
  const mockFetch = async (url) => {
    upstreamCalls += 1;
    const pub = new URL(url).searchParams.get('publicationName');
    return {
      status: 200,
      text: async () =>
        JSON.stringify({
          code: 200,
          msg: 'SUCCESS',
          data: {
            officialRank: { all: { cssci: 'CSSCI', pku: '1' } },
            customRank: {
              rankInfo: [{ uuid: '1642199434173014016', abbName: 'CLSCI', oneRankText: ' ' }],
              rank: ['1642199434173014016&&&1'],
            },
            queried: pub,
          },
        }),
    };
  };

  const first = await lookupPublicationRankCached('《法学研究》', 'test-secret', { fetchImpl: mockFetch });
  assert.equal(first.cacheStatus, 'MISS');
  assert.equal(first.payload.data.queried, '法学研究');
  assert.equal(upstreamCalls, 1);

  const second = await lookupPublicationRankCached('法学研究', 'test-secret', { fetchImpl: mockFetch });
  assert.equal(second.cacheStatus, 'HIT');
  assert.equal(upstreamCalls, 1);

  // 3. Concurrent in-flight deduplication
  const concurrentResults = await Promise.all([
    lookupPublicationRankCached('Yale Law Journal', 'test-secret', { fetchImpl: mockFetch }),
    lookupPublicationRankCached('yale law journal', 'test-secret', { fetchImpl: mockFetch }),
    lookupPublicationRankCached('《Yale Law Journal》', 'test-secret', { fetchImpl: mockFetch }),
  ]);
  assert.equal(upstreamCalls, 2);
  assert.equal(concurrentResults.filter((r) => r.cacheStatus === 'MISS').length, 1);
  assert.equal(concurrentResults.filter((r) => r.cacheStatus === 'HIT').length, 2);

  // 4. Flush to disk & reload into cold memory
  flushEasyScholarCache();
  assert.equal(fs.existsSync(cacheFile), true);

  resetEasyScholarCacheForTests();
  const afterRestart = await lookupPublicationRankCached('法学研究', 'test-secret', { fetchImpl: mockFetch });
  assert.equal(afterRestart.cacheStatus, 'HIT');
  assert.equal(upstreamCalls, 2);

  // 5. Rate-limit retry & non-caching of upstream failures
  let flakyAttempt = 0;
  const flakyFetch = async () => {
    flakyAttempt += 1;
    if (flakyAttempt === 1) {
      return {
        status: 429,
        text: async () => JSON.stringify({ code: 429, msg: '请求过于频繁，请稍后再试' }),
      };
    }
    return {
      status: 200,
      text: async () => JSON.stringify({ code: 200, msg: 'SUCCESS', data: null }),
    };
  };

  const retried = await lookupPublicationRankCached('未知测试刊物', 'test-secret', { fetchImpl: flakyFetch });
  assert.equal(retried.cacheStatus, 'MISS');
  assert.equal(flakyAttempt, 2);

  const retriedHit = await lookupPublicationRankCached('未知测试刊物', 'test-secret', { fetchImpl: flakyFetch });
  assert.equal(retriedHit.cacheStatus, 'HIT');
  assert.equal(flakyAttempt, 2);

  let errorCalls = 0;
  const failingFetch = async () => {
    errorCalls += 1;
    return {
      status: 500,
      text: async () => JSON.stringify({ code: 500, msg: 'Internal Error' }),
    };
  };
  const failed = await lookupPublicationRankCached('错误刊物', 'test-secret', { fetchImpl: failingFetch });
  assert.equal(failed.cacheStatus, 'UNCACHED');
  const stats = getEasyScholarCacheStats();
  assert.equal(stats.entries, 3);

  console.log('easyScholar 缓存验证通过：键名归一化、并发去重、磁盘持久化恢复、429 重试与失败不落盘全部正常。');
} finally {
  flushEasyScholarCache();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
