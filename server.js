import { gzipSync } from 'node:zlib';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveProxyTarget, TtlLruCache } from './server-proxy-utils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');
const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

const MAX_BODY_BYTES = 65_536;
const UPSTREAM_TIMEOUT_MS = 12_000;
const USER_AGENT = 'BanDoViet/1.0 (+https://vietmap.cloud.run)';

const MIME_TYPES = {
  '.webmanifest': 'application/manifest+json',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
};

// Cache compressed static build artifacts in memory across requests.
const compressed = new Map();
// Bounded TTL/LRU cache for upstream routing, geocoding, and Overpass proxy responses.
const proxyCache = new TtlLruCache(200);
// Per-endpoint cooldowns for Overpass upstreams (Retry-After or 30s on 429/5xx/network error).
const overpassCooldowns = new Map();

function readRequestBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(Object.assign(new Error('Payload Too Large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function handleApiRequest(req, res, parsedUrl) {
  const pathname = parsedUrl.pathname;
  const search = parsedUrl.search || '';
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true, cacheEntries: proxyCache.size });
    return;
  }

  const target = resolveProxyTarget(method, pathname, search);
  if (!target) {
    sendJson(res, 404, { error: 'Not Found' });
    return;
  }

  let bodyBuffer = Buffer.alloc(0);
  if (method === 'POST') {
    try {
      bodyBuffer = await readRequestBody(req, MAX_BODY_BYTES);
    } catch (err) {
      if (err && err.statusCode === 413) {
        sendJson(res, 413, { error: 'Payload Too Large' });
        return;
      }
      sendJson(res, 400, { error: 'Invalid Request Body' });
      return;
    }
  }

  const cacheKey = `${method}:${pathname}${search}:${method === 'POST' ? bodyBuffer.toString('utf8') : ''}`;
  const cached = proxyCache.get(cacheKey);
  if (cached) {
    res.writeHead(cached.status, {
      'Content-Type': cached.contentType,
      'Cache-Control': 'no-store',
      'X-Cache': 'HIT',
    });
    res.end(cached.body);
    return;
  }

  const incomingContentType = req.headers['content-type'];
  let lastStatus = 502;
  let lastBody = null;
  let lastContentType = 'application/json; charset=utf-8';

  for (const upstreamUrl of target.urls) {
    if (target.kind === 'overpass' && (overpassCooldowns.get(upstreamUrl) ?? 0) > Date.now()) {
      continue;
    }

    const headers = {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    };
    if (method === 'POST' && incomingContentType) {
      headers['Content-Type'] = String(incomingContentType);
    }

    try {
      const upstreamRes = await fetch(upstreamUrl, {
        method,
        headers,
        body: method === 'POST' ? bodyBuffer : undefined,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });

      const contentType = upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8';
      const arrayBuf = await upstreamRes.arrayBuffer();
      const buf = Buffer.from(arrayBuf);

      if (target.kind === 'overpass' && (upstreamRes.status === 429 || upstreamRes.status >= 500)) {
        const retryAfterSec = Number(upstreamRes.headers.get('retry-after'));
        overpassCooldowns.set(upstreamUrl, Date.now() + Math.max(30, retryAfterSec || 0) * 1000);
        lastStatus = upstreamRes.status;
        lastBody = buf;
        lastContentType = contentType;
        continue;
      }

      if (upstreamRes.ok) {
        let shouldCache = true;
        if (target.kind === 'overpass' && contentType.includes('json')) {
          try {
            const parsed = JSON.parse(buf.toString('utf8'));
            if (parsed && parsed.remark) shouldCache = false;
          } catch {
            shouldCache = false;
          }
        }
        if (shouldCache) {
          proxyCache.set(cacheKey, { status: upstreamRes.status, contentType, body: buf }, target.ttlMs);
        }
        res.writeHead(upstreamRes.status, {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
          'X-Cache': 'MISS',
        });
        res.end(buf);
        return;
      }

      // Pass through definitive upstream 4xx responses immediately (except Overpass 429 handled above)
      if (upstreamRes.status >= 400 && upstreamRes.status < 500 && target.urls.length === 1) {
        res.writeHead(upstreamRes.status, {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
          'X-Cache': 'MISS',
        });
        res.end(buf);
        return;
      }

      lastStatus = upstreamRes.status;
      lastBody = buf;
      lastContentType = contentType;
    } catch {
      if (target.kind === 'overpass') {
        overpassCooldowns.set(upstreamUrl, Date.now() + 30_000);
      }
      lastStatus = 502;
    }
  }

  if (lastBody && lastStatus !== 502) {
    res.writeHead(lastStatus, {
      'Content-Type': lastContentType,
      'Cache-Control': 'no-store',
      'X-Cache': 'MISS',
    });
    res.end(lastBody);
    return;
  }

  sendJson(res, 502, { error: 'Upstream service unavailable' });
}

const server = http.createServer((req, res) => {
  const rawReqUrl = req.url || '/';
  let parsedUrl;
  try {
    parsedUrl = new URL(rawReqUrl, 'http://localhost');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (parsedUrl.pathname.startsWith('/api/')) {
    void handleApiRequest(req, res, parsedUrl);
    return;
  }

  const rawUrl = parsedUrl.pathname;
  let safePath = path.normalize(rawUrl).replace(/^(\.\.(\/|\\|$))+/, '');
  if (safePath === '/' || safePath === '') {
    safePath = '/index.html';
  }

  let filePath = path.join(distDir, safePath);
  if (!filePath.startsWith(distDir)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      if (path.extname(safePath)) {
        res.writeHead(404);
        res.end();
        return;
      }
      // SPA fallback to index.html for client-side routes
      filePath = path.join(distDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(filePath, (readErr, data) => {
      if (readErr) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
        return;
      }

      const headers = {
        'Content-Type': contentType,
        'Permissions-Policy': 'geolocation=(self)',
      };
      if (!safePath.startsWith('/assets/') || ext === '.html') {
        headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
      } else {
        headers['Cache-Control'] = 'public, max-age=31536000, immutable';
      }
      if (ext === '.js' || ext === '.css') {
        headers.Vary = 'Accept-Encoding';
        if (/(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding'] || '')) {
          const cached = compressed.get(filePath);
          const body = cached?.mtime === stats.mtimeMs ? cached.body : gzipSync(data);
          compressed.set(filePath, { mtime: stats.mtimeMs, body });
          headers['Content-Encoding'] = 'gzip';
          data = body;
        }
      }
      res.writeHead(200, headers);
      res.end(data);
    });
  });
});

server.listen(port, host, () => {
  console.log(`Server running at http://localhost:${port}`);
});
