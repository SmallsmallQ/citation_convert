import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import deepseekCompletionsHandler from '../api/deepseek/chat/completions.js';
import easyScholarRankHandler, { resolveEasyScholarSecret } from '../api/easyscholar/rank.js';
import { flushEasyScholarCache, getEasyScholarCacheStats } from '../api/_lib/easyScholarCache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const BODY_LIMIT_BYTES = 1024 * 1024;

const loadLocalEnvFiles = () => {
  for (const filename of ['.env.local', '.env']) {
    const fullPath = path.join(ROOT_DIR, filename);
    if (!fs.existsSync(fullPath)) continue;
    try {
      const content = fs.readFileSync(fullPath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!(key in process.env)) {
          process.env[key] = val;
        }
      }
    } catch {}
  }
};

loadLocalEnvFiles();

const HOST = process.env.HOST || process.env.API_HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 30030;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const augmentResponse = (res) => {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(payload));
    return res;
  };
  res.send = (body) => {
    if (Buffer.isBuffer(body) || typeof body === 'string') {
      res.end(body);
    } else if (body === undefined || body === null) {
      res.end('');
    } else {
      res.json(body);
    }
    return res;
  };
  return res;
};

const readLimitedBody = (req) =>
  new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT_BYTES) {
        const err = new Error('Request body too large');
        err.statusCode = 413;
        req.destroy(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

const normalizeRoutePath = (pathname) => {
  let cleaned = pathname || '/';
  if (cleaned === '/cite') return '/';
  if (cleaned.startsWith('/cite/')) {
    cleaned = cleaned.slice('/cite'.length);
  }
  if (cleaned.length > 1 && cleaned.endsWith('/')) {
    cleaned = cleaned.slice(0, -1);
  }
  return cleaned;
};

const serveStaticAsset = (routePath, res) => {
  if (!fs.existsSync(DIST_DIR)) {
    res.status(404).json({ error: 'Static dist not found' });
    return;
  }

  const relativeTarget = routePath === '/' ? 'index.html' : routePath.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, relativeTarget);
  if (!resolved.startsWith(DIST_DIR)) {
    res.status(403).end('Forbidden');
    return;
  }

  let fileToServe = resolved;
  if (!fs.existsSync(fileToServe) || fs.statSync(fileToServe).isDirectory()) {
    if (path.extname(relativeTarget)) {
      res.status(404).end('Not Found');
      return;
    }
    fileToServe = path.join(DIST_DIR, 'index.html');
  }

  if (!fs.existsSync(fileToServe)) {
    res.status(404).end('Not Found');
    return;
  }

  const ext = path.extname(fileToServe).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  if (ext === '.html') {
    res.setHeader('Cache-Control', 'no-cache');
  } else if (routePath.startsWith('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  }
  fs.createReadStream(fileToServe).pipe(res);
};

const server = http.createServer(async (req, rawRes) => {
  const res = augmentResponse(rawRes);

  try {
    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const routePath = normalizeRoutePath(parsedUrl.pathname);
    req.query = Object.fromEntries(parsedUrl.searchParams.entries());

    if (routePath === '/healthz' || routePath === '/health') {
      const stats = getEasyScholarCacheStats();
      res.status(200).json({
        ok: true,
        service: 'citation-convert',
        deepseekConfigured: Boolean(process.env.DEEPSEEK_API_KEY || process.env.DEEPSEEK_KEY),
        easyScholarConfigured: Boolean(resolveEasyScholarSecret(process.env)),
        easyScholarCache: {
          entries: stats.entries,
          hits: stats.hits,
          misses: stats.misses,
        },
      });
      return;
    }

    if (routePath === '/api/deepseek/chat/completions') {
      if (req.method === 'POST') {
        req.body = await readLimitedBody(req);
      }
      await deepseekCompletionsHandler(req, res);
      return;
    }

    if (routePath === '/api/easyscholar/rank') {
      await easyScholarRankHandler(req, res);
      return;
    }

    if (routePath.startsWith('/api/')) {
      res.status(404).json({ error: { message: 'API endpoint not found' } });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).end('Method Not Allowed');
      return;
    }

    serveStaticAsset(routePath, res);
  } catch (err) {
    const status = err?.statusCode || 500;
    if (!res.headersSent) {
      res.status(status).json({ error: { message: err?.message || 'Internal Server Error' } });
    } else {
      res.end();
    }
  }
});

const gracefulShutdown = (signal) => {
  console.log(`[citation-convert] Received ${signal}, flushing cache and shutting down...`);
  try {
    flushEasyScholarCache();
  } catch {}
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

server.listen(PORT, HOST, () => {
  const stats = getEasyScholarCacheStats();
  console.log(
    `[citation-convert] Listening on http://${HOST}:${PORT} (easyScholar cache: ${stats.entries} entries at ${stats.cacheFile})`,
  );
});
