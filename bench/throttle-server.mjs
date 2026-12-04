// A static server for the built app (dist/) that behaves like a slow phone connection
// to Netlify, so first-visit and repeat-visit loading can be measured on a laptop.
//
// - One shared link: every response, the page's and the service worker's, draws from
//   the same download budget (kbps), as on a real phone. Chrome's own throttling gives
//   the page and the service worker a link each, which hides them competing.
// - Each request waits one round trip (rttMs) before its first byte.
// - Text, JSON and WASM are brotli-compressed, as Netlify does; JPG/PNG/.bin are not.
// - Cache-Control "public,max-age=0,must-revalidate" with ETags, as Netlify sends, so
//   the browser revalidates every file and gets 304s for unchanged ones.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8',
  '.mjs': 'application/javascript; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bin': 'application/octet-stream',
  '.woff2': 'font/woff2',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.wasm', '.svg']);

export function startThrottledServer({ root, port = 0, kbps = 1600, rttMs = 150 }) {
  const bytesPerMs = (kbps * 1000) / 8 / 1000;
  const fileCache = new Map();
  const log = [];
  const active = new Set();

  function load(file) {
    if (fileCache.has(file)) return fileCache.get(file);
    const raw = fs.readFileSync(file);
    const ext = path.extname(file).toLowerCase();
    const body = COMPRESSIBLE.has(ext)
      ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } })
      : raw;
    const entry = {
      body,
      encoding: COMPRESSIBLE.has(ext) ? 'br' : null,
      type: TYPES[ext] || 'application/octet-stream',
      etag: '"' + crypto.createHash('md5').update(raw).digest('hex') + '"',
    };
    fileCache.set(file, entry);
    return entry;
  }

  // Share the link fairly: every tick, split the tick's byte budget across the
  // responses that are sending.
  const TICK = 10;
  const timer = setInterval(() => {
    if (active.size === 0) return;
    let budget = bytesPerMs * TICK;
    let streams = [...active];
    while (budget >= 1 && streams.length) {
      const share = Math.max(1, Math.floor(budget / streams.length));
      const next = [];
      for (const s of streams) {
        const n = Math.min(share, s.body.length - s.sent, budget);
        if (n <= 0) continue;
        s.res.write(s.body.subarray(s.sent, s.sent + n));
        s.sent += n;
        budget -= n;
        if (s.sent >= s.body.length) {
          s.res.end();
          s.rec.end = Date.now();
          active.delete(s);
        } else next.push(s);
      }
      streams = next;
    }
  }, TICK);

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(root, rel);
    const rec = { url: rel, start: Date.now(), status: 0, bytes: 0, end: 0 };
    log.push(rec);

    setTimeout(() => {
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        rec.status = 404;
        rec.end = Date.now();
        res.writeHead(404);
        res.end();
        return;
      }
      const f = load(file);
      const headers = {
        'Content-Type': f.type,
        'Cache-Control': 'public,max-age=0,must-revalidate',
        ETag: f.etag,
        Vary: 'Accept-Encoding',
      };
      if (req.headers['if-none-match'] === f.etag) {
        rec.status = 304;
        rec.end = Date.now();
        res.writeHead(304, headers);
        res.end();
        return;
      }
      if (f.encoding) headers['Content-Encoding'] = f.encoding;
      headers['Content-Length'] = f.body.length;
      rec.status = 200;
      rec.bytes = f.body.length;
      res.writeHead(200, headers);
      active.add({ res, body: f.body, sent: 0, rec });
      res.on('close', () => {
        for (const s of active) if (s.res === res) active.delete(s);
      });
    }, rttMs);
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        log,
        resetLog: () => log.splice(0, log.length),
        close: () => {
          clearInterval(timer);
          server.closeAllConnections?.();
          return new Promise((r) => server.close(r));
        },
      });
    });
  });
}
