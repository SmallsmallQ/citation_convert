import { lookupPublicationRankCached } from '../_lib/easyScholarCache.js';

export const resolveEasyScholarSecret = (env = process.env) =>
  env.EASY_SCHOLAR_SECRET ||
  env.EASYSCHOLAR_SECRET ||
  env.EASY_SCHOLAR_API_KEY ||
  env.SCHOLAR_API_KEY ||
  '';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ code: 405, message: 'Method Not Allowed' });
    return;
  }

  const secretKey = resolveEasyScholarSecret(process.env);
  const publicationName = String(req.query?.publicationName || '');

  try {
    const result = await lookupPublicationRankCached(publicationName, secretKey);
    res.setHeader('X-EasyScholar-Cache', result.cacheStatus);
    if (result.status === 200 && result.payload?.code === 200 && result.cacheStatus !== 'BYPASS') {
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    res.status(result.status).json(result.payload);
  } catch (error) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ code: 502, message: error?.message || 'easyScholar API 请求失败。' });
  }
}
