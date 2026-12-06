// Starts an isolated copy of the server and checks static hosting plus the
// token-protected snapshot API. Uses a temporary config and data directory,
// so the real server/data is never touched.
import { spawn } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  existsSync,
  rmSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createState, validateState } from '../src/model.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(path.join(os.tmpdir(), 'life-os-server-'));
const configPath = path.join(tmp, 'config.json');
const dataDir = path.join(tmp, 'data');
const token = 'test-token-' + Math.random().toString(36).slice(2);
const port = 4300 + Math.floor(Math.random() * 200);
writeFileSync(
  configPath,
  JSON.stringify({ port, basePath: '/life-os/', publicUrl: '', token }),
);
if (!existsSync(path.join(root, 'dist-web/index.html'))) {
  console.log('SKIP 需要先运行 npm run build:web');
  process.exit(0);
}

const server = spawn(process.execPath, ['server/index.mjs'], {
  cwd: root,
  env: {
    ...process.env,
    LIFE_OS_CONFIG: configPath,
    LIFE_OS_DATA_DIR: dataDir,
  },
  stdio: 'pipe',
});
const origin = `http://127.0.0.1:${port}`;
const auth = { Authorization: `Bearer ${token}` };
let output = '';
server.stdout.on('data', (chunk) => (output += chunk));
server.stderr.on('data', (chunk) => (output += chunk));

try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${origin}/life-os/api/health`)).ok) break;
    } catch {}
    if (i === 99) throw Error(`服务器未启动：${output}`);
    await delay(100);
  }

  let response = await fetch(`${origin}/life-os/api/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).saves, false);
  console.log('PASS 健康检查公开且不泄露快照内容');

  response = await fetch(`${origin}/life-os/api/snapshot`);
  assert.equal(response.status, 401);
  response = await fetch(`${origin}/life-os/api/snapshot`, {
    headers: { Authorization: 'Bearer wrong-token' },
  });
  assert.equal(response.status, 401);
  console.log('PASS 缺少或错误的令牌返回 401');

  response = await fetch(`${origin}/life-os/`);
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get('content-security-policy') || '',
    /script-src 'self'/,
  );
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  const html = await response.text();
  assert.match(html, /\/life-os\/assets\//);
  const asset = html.match(/src="([^"]+\.js)"/)?.[1];
  response = await fetch(`${origin}${asset}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control') || '', /immutable/);
  console.log('PASS 子路径静态资源、缓存头与安全响应头');

  response = await fetch(`${origin}/life-os/tasks/plan`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<div id="root">/);
  console.log('PASS 未知页面回退到应用外壳');

  response = await fetch(`${origin}/life-os/.git/config`);
  assert.equal(response.status, 404);
  response = await fetch(
    `${origin}/life-os/assets/..%2F..%2Fserver%2Fconfig.json`,
  );
  assert.equal(response.status, 404);
  console.log('PASS 拒绝越权读取仓库文件');

  const state = createState(true);
  state.settings.name = '服务器测试';
  response = await fetch(`${origin}/life-os/api/snapshot`, {
    method: 'PUT',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: state }),
  });
  assert.equal(response.status, 200);
  assert.ok((await response.json()).savedAt);
  console.log('PASS 有效快照可写入');

  response = await fetch(`${origin}/life-os/api/snapshot`, { headers: auth });
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.data.settings.name, '服务器测试');
  assert.equal(saved.app, 'life-os');
  validateState(saved.data);
  console.log('PASS 取回的快照通过客户端校验');

  response = await fetch(`${origin}/life-os/api/snapshot`, {
    method: 'PUT',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: { version: 1 } }),
  });
  assert.equal(response.status, 422);
  response = await fetch(`${origin}/life-os/api/snapshot`, { headers: auth });
  assert.equal((await response.json()).data.settings.name, '服务器测试');
  console.log('PASS 校验失败时保留上一份快照');

  for (const name of ['a', 'b', 'c']) {
    const next = createState(true);
    next.settings.name = name;
    await fetch(`${origin}/life-os/api/snapshot`, {
      method: 'PUT',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: next }),
    });
  }
  const history = (
    await (
      await fetch(`${origin}/life-os/api/snapshots`, { headers: auth })
    ).json()
  ).snapshots;
  assert.ok(history.length >= 3);
  mkdirSync(dataDir, { recursive: true });
  console.log('PASS 覆盖前轮换历史快照');
  console.log('全部服务器测试通过。');
} finally {
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
