#!/usr/bin/env node
// Minimal dependency-free server for the Life OS web build.
// Public: static app shell. Private: token-protected JSON snapshot API.
// It binds to 127.0.0.1 only; expose it deliberately (for example via Tailscale Funnel).
import http from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { validateState } from '../src/model.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configPath = process.env.LIFE_OS_CONFIG
  ? path.resolve(process.env.LIFE_OS_CONFIG)
  : path.join(root, 'server/config.json');
const dataDir = process.env.LIFE_OS_DATA_DIR
  ? path.resolve(process.env.LIFE_OS_DATA_DIR)
  : path.join(root, 'server/data');
const historyDir = path.join(dataDir, 'history');
const exp = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};
const MAX_BODY = 20_000_000;
const HISTORY_KEEP = 10;

async function loadConfig() {
  if (existsSync(configPath))
    return JSON.parse(await fs.readFile(configPath, 'utf8'));
  const config = {
    port: Number(process.env.LIFE_OS_PORT) || 4180,
    basePath: '/life-os/',
    publicUrl: '',
    token: crypto.randomBytes(24).toString('base64url'),
    createdAt: new Date().toISOString(),
  };
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(config, null, 2) + '\n', {
    mode: 0o600,
  });
  console.log(
    `Created ${path.relative(root, configPath)} with a new access token.`,
  );
  return config;
}

const config = await loadConfig();
const basePath = (
  '/' +
  config.basePath.replace(/^\/+|\/+$/g, '') +
  '/'
).replace(/^\/\/$/, '/');
const webDir = path.join(root, 'dist-web');
if (!existsSync(path.join(webDir, 'index.html')))
  console.warn(
    'dist-web/index.html is missing. Run `npm run build:web` first.',
  );

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function tokenOk(header) {
  // Strict contract: exactly "Bearer <token>", no extra whitespace around either part.
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const given = header.slice(7);
  if (given !== given.trim()) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(config.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now - entry.start > 60_000) {
    hits.set(ip, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  if (hits.size > 5000) hits.clear();
  return entry.count > 60;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    // Reject oversized uploads before buffering anything.
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > MAX_BODY) {
      req.resume();
      reject(Object.assign(new Error('请求体超过 20 MB'), { status: 413 }));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求体超过 20 MB'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function writeAtomic(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  // Unique per write: concurrent PUTs must never share a temp path.
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    await fs.writeFile(tmp, text, { mode: 0o600 });
    await fs.rename(tmp, file);
  } catch (e) {
    await fs.unlink(tmp).catch(() => {});
    throw e;
  }
}

// One writer at a time: history rotation and the snapshot replace must not interleave.
let writeChain = Promise.resolve();
function serialize(task) {
  const run = writeChain.then(task, task);
  writeChain = run.catch(() => {});
  return run;
}

async function rotateHistory() {
  await fs.mkdir(historyDir, { recursive: true });
  const current = path.join(dataDir, 'state.json');
  if (existsSync(current)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await fs.copyFile(current, path.join(historyDir, `state-${stamp}.json`));
  }
  const files = (await fs.readdir(historyDir))
    .filter((f) => /^state-.*\.json$/.test(f))
    .sort();
  for (const file of files.slice(0, Math.max(0, files.length - HISTORY_KEEP)))
    await fs.unlink(path.join(historyDir, file)).catch(() => {});
}

async function handleApi(req, res, rest) {
  if (rateLimited(req.socket.remoteAddress || 'unknown'))
    return sendJson(res, 429, { error: '请求过多，请稍后再试' });
  if (rest === 'health')
    return sendJson(res, 200, {
      ok: true,
      app: 'life-os',
      saves: existsSync(path.join(dataDir, 'state.json')),
    });
  if (!tokenOk(req.headers.authorization)) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    return sendJson(res, 401, { error: '访问令牌无效' });
  }
  const file = path.join(dataDir, 'state.json');
  const allowed = { snapshot: ['GET', 'PUT'], snapshots: ['GET'] }[rest];
  if (allowed && !allowed.includes(req.method)) {
    res.setHeader('Allow', allowed.join(', '));
    return sendJson(res, 405, { error: '不支持的请求方法' });
  }
  if (rest === 'snapshot' && req.method === 'GET') {
    if (!existsSync(file))
      return sendJson(res, 404, { error: '服务器上还没有快照' });
    const text = await fs.readFile(file, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(text),
    });
    return res.end(text);
  }
  if (rest === 'snapshot' && req.method === 'PUT') {
    let payload;
    try {
      payload = JSON.parse(await readBody(req));
    } catch (e) {
      return sendJson(res, e.status || 400, {
        error: e.status ? e.message : 'JSON 无法解析',
      });
    }
    const data = payload?.data ?? payload;
    try {
      validateState(data);
    } catch (e) {
      return sendJson(res, 422, { error: `快照校验失败：${e.message}` });
    }
    const savedAt = new Date().toISOString();
    const envelope = {
      app: 'life-os',
      exportedAt: savedAt,
      serverVersion: 1,
      data,
    };
    await serialize(async () => {
      await rotateHistory();
      await writeAtomic(file, JSON.stringify(envelope, null, 2));
    });
    return sendJson(res, 200, {
      ok: true,
      savedAt,
      bytes: Buffer.byteLength(JSON.stringify(envelope)),
    });
  }
  if (rest === 'snapshots' && req.method === 'GET') {
    const files = existsSync(historyDir)
      ? (await fs.readdir(historyDir))
          .filter((f) => f.endsWith('.json'))
          .sort()
          .reverse()
      : [];
    return sendJson(res, 200, {
      snapshots: files.map((f) => ({
        name: f,
        size: undefined,
        at: f.slice(6, -5),
      })),
    });
  }
  return sendJson(res, 404, { error: '未知接口' });
}

async function serveStatic(req, res, restPath) {
  let rel;
  try {
    rel = decodeURIComponent(restPath.slice(1));
  } catch {
    return sendJson(res, 400, { error: '请求地址无效' });
  }
  rel = rel.replace(/\/+$/, '');
  if (rel === '') rel = 'index.html';
  // Never serve dotfiles (repository metadata, editor state) from the web root.
  if (rel.split('/').some((part) => part.startsWith('.')))
    return sendJson(res, 404, { error: '文件不存在' });
  const target = path.join(webDir, rel);
  if (
    !target.startsWith(webDir + path.sep) ||
    !existsSync(target) ||
    !(await fs.stat(target)).isFile()
  ) {
    // Unknown asset-like paths stay 404; everything else falls back to the SPA shell.
    if (path.extname(rel)) return sendJson(res, 404, { error: '文件不存在' });
    if (rel === 'index.html')
      return sendJson(res, 404, { error: '尚未构建前端' });
    return serveStatic(req, res, '/');
  }
  const ext = path.extname(target);
  const immutable = rel.startsWith('assets/');
  const headers = {
    'Content-Type': exp[ext] || 'application/octet-stream',
    'Cache-Control': immutable
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  };
  const stream = createReadStream(target);
  if (
    ['.html', '.js', '.css', '.json', '.svg', '.webmanifest', '.txt'].includes(
      ext,
    ) &&
    /gzip/.test(req.headers['accept-encoding'] || '') &&
    (await fs.stat(target)).size > 1024
  ) {
    res.writeHead(200, {
      ...headers,
      'Content-Encoding': 'gzip',
      Vary: 'Accept-Encoding',
    });
    return stream.pipe(zlib.createGzip()).pipe(res);
  }
  res.writeHead(200, {
    ...headers,
    'Content-Length': (await fs.stat(target)).size,
  });
  stream.pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  // Tailscale serve/funnel strips its --set-path prefix before proxying, while a
  // direct request to this port keeps it. Accept both so one build works either way.
  const mounted = basePath !== '/' && url.pathname.startsWith(basePath);
  const rest = mounted ? url.pathname.slice(basePath.length - 1) : url.pathname;
  if (rest.startsWith('/api/')) {
    handleApi(req, res, rest.slice(5)).catch((e) => {
      console.error('API error:', e.message);
      if (!res.headersSent)
        sendJson(res, e.status || 500, { error: '服务器内部错误' });
    });
    return;
  }
  serveStatic(req, res, rest).catch((e) => {
    console.error('Static error:', e.message);
    if (!res.headersSent) sendJson(res, 500, { error: '服务器内部错误' });
  });
});

server.listen(config.port, '127.0.0.1', () => {
  console.log(`Life OS server: http://127.0.0.1:${config.port}${basePath}`);
  if (config.publicUrl) console.log(`Public URL: ${config.publicUrl}`);
  console.log(
    `Access token: ${config.token.slice(0, 4)}…${config.token.slice(-4)} (full token is in server/config.json)`,
  );
});
