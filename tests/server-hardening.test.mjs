// Only temporary configs/data are written; never touches the real server/data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import {
  mkdtemp,
  writeFile,
  readFile,
  readdir,
  mkdir,
  rm,
} from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { createState, validateState } from '../src/model.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
assert.ok(
  existsSync(path.join(root, 'dist-web/index.html')),
  '请先运行 npm run build:web',
);
const snapshot = (name = '测试任务-A') => {
  const data = createState();
  data.settings.name = name;
  return { data };
};

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill();
  await exited;
}

async function fixture(t) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'life-os-hardening-c-'));
  const dataDir = path.join(tmp, 'data');
  const configPath = path.join(tmp, 'config.json');
  const token = `fictional-test-token-${randomUUID()}`;
  let child;
  let output = '';
  t.after(async () => {
    try {
      if (child) await stop(child);
    } finally {
      await rm(tmp, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    }
  });
  // Retry actual bind failures, not just a racy free-port probe.
  for (let attempt = 0; attempt < 30; attempt++) {
    const port = randomInt(4300, 4401);
    await writeFile(
      configPath,
      JSON.stringify({ port, basePath: '/life-os/', publicUrl: '', token }),
    );
    output = '';
    child = spawn(process.execPath, ['server/index.mjs'], {
      cwd: root,
      env: {
        ...process.env,
        LIFE_OS_CONFIG: configPath,
        LIFE_OS_DATA_DIR: dataDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    let spawnError;
    child.on('error', (error) => {
      spawnError = error;
    });
    for (let poll = 0; poll < 200; poll++) {
      if (spawnError) throw spawnError;
      if (output.includes(`Life OS server: http://127.0.0.1:${port}/`)) {
        const request = (method, url = '/life-os/api/snapshot', options = {}) =>
          wire(port, method, url, options);
        const auth = { Authorization: `Bearer ${token}` };
        const put = (value, options = {}) =>
          request('PUT', undefined, {
            headers: {
              ...auth,
              'Content-Type': 'application/json',
              ...options.headers,
            },
            body: JSON.stringify(value),
          });
        return { request, put, auth, token, dataDir, output: () => output };
      }
      if (child.exitCode !== null || child.signalCode !== null) break;
      await delay(25);
    }
    await stop(child);
    if (!output.includes('EADDRINUSE'))
      throw Error(`测试服务启动失败：${output}`);
  }
  throw Error('4300–4400 端口重试耗尽');
}

// http.request preserves raw encoded traversal paths and permits a fake Content-Length.
// A timeout is an observation only when explicitly requested; otherwise it throws.
function wire(
  port,
  method,
  url,
  { headers = {}, body, chunks, timeout = 5000, observeTimeout = false } = {},
) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, method, path: url, headers, agent: false },
      (res) => {
        const parts = [];
        res.on('data', (chunk) => parts.push(chunk));
        res.on('error', reject);
        res.on('end', () => {
          clearTimeout(timer);
          const buffer = Buffer.concat(parts);
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: buffer.toString('utf8'),
            buffer,
          });
        });
      },
    );
    const timer = setTimeout(() => {
      if (observeTimeout) resolve({ timedOut: true });
      req.destroy(Error('测试请求超时'));
    }, timeout);
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    if (chunks) for (const chunk of chunks) req.write(chunk);
    req.end(body);
  });
}

function caseTest(name, fn, options = {}) {
  test(name, { timeout: 20000, ...options }, async (t) => {
    const f = await fixture(t);
    await fn(f, t);
    console.log(`PASS ${name}`);
  });
}

caseTest(
  '鉴权：缺失、Basic、空 Bearer、错误与超长令牌均为 401 且不回显',
  async (f) => {
    for (const authorization of [
      undefined,
      `Basic ${f.token}`,
      'Bearer',
      'Bearer ',
      'Bearer wrong-fictional-token',
      `Bearer ${'x'.repeat(8000)}`,
    ]) {
      const r = await f.request('GET', undefined, {
        headers:
          authorization === undefined ? {} : { Authorization: authorization },
      });
      assert.equal(r.status, 401);
      assert.equal(r.headers['www-authenticate'], 'Bearer');
      assert.equal(r.headers['cache-control'], 'no-store');
      assert.ok(!JSON.stringify(r).includes(f.token));
      assert.ok(!r.body.includes('wrong-fictional-token'));
      assert.ok(!r.body.includes('x'.repeat(100)));
    }
  },
);

caseTest('鉴权：令牌前置空白被拒绝（回归 C-01）', async (f) => {
  assert.equal((await f.put(snapshot())).status, 200);
  for (const value of [
    `Bearer  ${f.token}`,
    `Bearer \t${f.token}`,
    `Bearer\t${f.token}`,
    `bearer ${f.token}`,
  ]) {
    const r = await f.request('GET', undefined, {
      headers: { Authorization: value },
    });
    assert.equal(r.status, 401, value);
    assert.ok(!r.body.includes(f.token));
  }
  // 尾部空白由 HTTP 解析器修剪，不作为契约断言。
  assert.equal(
    (
      await f.request('GET', undefined, {
        headers: { Authorization: `Bearer ${f.token}` },
      })
    ).status,
    200,
  );
});

caseTest('方法限制：未知方法返回 405 并声明 Allow（回归 C-02）', async (f) => {
  assert.equal((await f.put(snapshot())).status, 200);
  for (const method of ['POST', 'DELETE', 'PATCH', 'OPTIONS']) {
    const r = await f.request(method, undefined, { headers: f.auth });
    assert.equal(r.status, 405, method);
    assert.match(r.headers.allow, /GET/);
    assert.match(r.headers.allow, /PUT/);
    assert.equal(JSON.parse(r.body).error, '不支持的请求方法');
  }
  const head = await f.request('HEAD', undefined, { headers: f.auth });
  assert.equal(head.status, 405);
  assert.equal(head.buffer.length, 0);
  const unknown = await f.request('GET', '/life-os/api/unknown', {
    headers: f.auth,
  });
  assert.equal(unknown.status, 404);
});

caseTest(
  '限流：第 61 次返回 429，真实 60 秒窗口后恢复',
  async (f) => {
    const started = Date.now();
    for (let i = 0; i < 60; i++) {
      assert.equal((await f.request('GET', '/life-os/api/health')).status, 200);
    }
    const blocked = await f.request('GET', '/life-os/api/health');
    assert.equal(blocked.status, 429);
    assert.equal(JSON.parse(blocked.body).error, '请求过多，请稍后再试');
    await delay(Math.max(0, 61000 - (Date.now() - started)));
    assert.equal((await f.request('GET', '/life-os/api/health')).status, 200);
  },
  { timeout: 75000 },
);

caseTest('载荷：非法 JSON 返回 400 且不破坏旧快照', async (f) => {
  assert.equal((await f.put(snapshot())).status, 200);
  const before = await readFile(path.join(f.dataDir, 'state.json'), 'utf8');
  const r = await f.request('PUT', undefined, {
    headers: f.auth,
    body: '{"data":',
  });
  assert.equal(r.status, 400);
  assert.equal(JSON.parse(r.body).error, 'JSON 无法解析');
  assert.equal(
    await readFile(path.join(f.dataDir, 'state.json'), 'utf8'),
    before,
  );
});

caseTest('载荷：假大包仅声明 Content-Length，不发送 20 MB', async (f, t) => {
  const r = await f.request('PUT', undefined, {
    headers: {
      ...f.auth,
      'Content-Type': 'application/json',
      'Content-Length': '20000001',
    },
    body: '',
    timeout: 800,
    observeTimeout: true,
  });
  // 回归 C-03：声明超大 Content-Length 时立即拒绝，不等待请求体。
  assert.ok(!r.timedOut, '不应等待请求体');
  assert.equal(r.status, 413);
  assert.equal((await f.request('GET', '/life-os/api/health')).status, 200);
});

caseTest('载荷：Content-Type 缺失时仍可写入有效 JSON', async (f) => {
  const r = await f.request('PUT', undefined, {
    headers: f.auth,
    body: JSON.stringify(snapshot()),
  });
  assert.equal(r.status, 200);
  const saved = JSON.parse(
    (await f.request('GET', undefined, { headers: f.auth })).body,
  );
  assert.deepEqual(saved.data, snapshot().data);
});

caseTest('载荷：gzip 请求体不解压，返回 400 且保留旧文件', async (f) => {
  assert.equal((await f.put(snapshot())).status, 200);
  const before = await readFile(path.join(f.dataDir, 'state.json'), 'utf8');
  const r = await f.request('PUT', undefined, {
    headers: {
      ...f.auth,
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip',
    },
    body: gzipSync(JSON.stringify(snapshot('测试任务-gzip'))),
  });
  assert.equal(r.status, 400);
  assert.equal(
    await readFile(path.join(f.dataDir, 'state.json'), 'utf8'),
    before,
  );
});

caseTest('载荷：分块传输可重组完整 JSON', async (f) => {
  const text = JSON.stringify(snapshot('测试任务-分块'));
  const r = await f.request('PUT', undefined, {
    headers: {
      ...f.auth,
      'Content-Type': 'application/json',
      'Transfer-Encoding': 'chunked',
    },
    chunks: [text.slice(0, 13), text.slice(13, 50), text.slice(50)],
  });
  assert.equal(r.status, 200);
  assert.deepEqual(
    JSON.parse((await f.request('GET', undefined, { headers: f.auth })).body)
      .data,
    JSON.parse(text).data,
  );
});

caseTest('快照：连续写入 12 次后历史恰好保留最近 10 份', async (f) => {
  for (let i = 0; i < 12; i++) {
    assert.equal((await f.put(snapshot(`测试任务-${i}`))).status, 200);
    await delay(5); // Avoid intentional sequential history timestamp collisions.
  }
  const files = (await readdir(path.join(f.dataDir, 'history'))).sort();
  assert.equal(files.length, 10);
  const names = [];
  for (const file of files) {
    const saved = JSON.parse(
      await readFile(path.join(f.dataDir, 'history', file), 'utf8'),
    );
    validateState(saved.data);
    names.push(saved.data.settings.name);
  }
  assert.deepEqual(
    names,
    Array.from({ length: 10 }, (_, i) => `测试任务-${i + 1}`),
  );
  const r = await f.request('GET', '/life-os/api/snapshots', {
    headers: f.auth,
  });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).snapshots.length, 10);
});

caseTest('快照：当前与历史文件不可经静态路径读取', async (f) => {
  assert.equal((await f.put(snapshot('测试任务-私有标记'))).status, 200);
  assert.equal((await f.put(snapshot('测试任务-私有标记'))).status, 200);
  const [history] = await readdir(path.join(f.dataDir, 'history'));
  for (const url of [
    '/life-os/state.json',
    '/life-os/server/data/state.json',
    `/life-os/history/${history}`,
    `/life-os/server/data/history/${history}`,
    '/state.json',
  ]) {
    const r = await f.request('GET', url);
    assert.equal(r.status, 404);
    assert.ok(!r.body.includes('测试任务-私有标记'));
  }
});

caseTest('快照：真实文件系统写入失败不破坏旧文件', async (f) => {
  // A file in place of the history directory works on Windows too; chmod does not.
  await mkdir(f.dataDir, { recursive: true });
  const file = path.join(f.dataDir, 'state.json');
  const old = JSON.stringify({ app: 'life-os', data: snapshot().data });
  await writeFile(file, old);
  await writeFile(path.join(f.dataDir, 'history'), '测试故障注入文件');
  const r = await f.put(snapshot('测试任务-不应覆盖'));
  assert.equal(r.status, 500);
  assert.equal(JSON.parse(r.body).error, '服务器内部错误');
  assert.ok(!r.body.includes(f.dataDir));
  assert.equal(await readFile(file, 'utf8'), old);
  assert.equal(
    (await f.request('GET', undefined, { headers: f.auth })).body,
    old,
  );
});

caseTest('静态层：原始编码穿越、双重编码和点文件均不泄露', async (f) => {
  for (const url of [
    '/life-os/..%2fserver%2fconfig.json',
    '/life-os/%2e%2e/server/config.json',
    '/life-os/assets/%2e%2e/%2e%2e/server/config.json',
    '/life-os/%252e%252e%252fserver%252fconfig.json',
    '/life-os/..%5cserver%5cconfig.json',
    '/life-os/.env',
    '/life-os/.git/config',
    '/life-os/%2egit/config',
    '/life-os/assets/.private.json',
  ]) {
    const r = await f.request('GET', url);
    assert.equal(r.status, 404, url);
    assert.ok(!r.body.includes(f.token));
    assert.ok(!r.body.includes('Access token'));
  }
});

caseTest(
  '静态层：大小写遵循宿主文件系统，末尾斜杠保持当前路由语义',
  async (f, t) => {
    const html = await f.request('GET', '/life-os/');
    const asset = html.body.match(/src="([^"]+\.js)"/)?.[1];
    assert.ok(asset);
    const upper = await f.request('GET', asset.toUpperCase());
    // Keep the mount prefix unchanged; Windows paths are case-insensitive, URL mounts are not.
    const upperAsset = await f.request(
      'GET',
      '/life-os/' + asset.slice('/life-os/'.length).toUpperCase(),
    );
    assert.equal(upperAsset.status, process.platform === 'win32' ? 200 : 404);
    assert.equal(upper.status, 404);
    // 回归 C-06：末尾斜杠与无斜杠请求同样处理。
    assert.equal((await f.request('GET', asset + '/')).status, 200);
    assert.equal((await f.request('GET', '/life-os/tasks/')).status, 200);
    assert.equal((await f.request('GET', '/life-os/tasks')).status, 200);
  },
);

caseTest('静态层：HTML 与 JS 查询串不改变缓存策略或文件内容', async (f) => {
  const html = await f.request('GET', '/life-os/');
  const asset = html.body.match(/src="([^"]+\.js)"/)?.[1];
  assert.ok(asset);
  for (const url of ['/life-os/', asset]) {
    const plain = await f.request('GET', url);
    const queried = await f.request(
      'GET',
      `${url}?v=fictional-test&cache=.html`,
    );
    assert.equal(queried.status, 200);
    assert.equal(
      queried.headers['cache-control'],
      plain.headers['cache-control'],
    );
    assert.equal(queried.body, plain.body);
    assert.match(
      plain.headers['cache-control'],
      url === asset ? /immutable/ : /no-cache/,
    );
  }
});

caseTest('静态层：HTML 与 JS 的 HEAD 无 body，包括 gzip 协商', async (f) => {
  const html = await f.request('GET', '/life-os/');
  const asset = html.body.match(/src="([^"]+\.js)"/)?.[1];
  assert.ok(asset);
  for (const url of ['/life-os/', asset]) {
    const get = await f.request('GET', url);
    for (const headers of [{}, { 'Accept-Encoding': 'gzip' }]) {
      const head = await f.request('HEAD', url, { headers });
      assert.equal(head.status, 200);
      assert.equal(head.buffer.length, 0);
      assert.equal(head.headers['content-type'], get.headers['content-type']);
      assert.equal(head.headers['cache-control'], get.headers['cache-control']);
      if (!headers['Accept-Encoding'])
        assert.equal(Number(head.headers['content-length']), get.buffer.length);
    }
  }
});

caseTest('响应头：HTML 与 JS 具备安全头且无 Server 版本泄露', async (f) => {
  const html = await f.request('GET', '/life-os/');
  const asset = html.body.match(/src="([^"]+\.js)"/)?.[1];
  assert.ok(asset);
  for (const r of [html, await f.request('GET', asset)]) {
    assert.equal(r.status, 200);
    assert.match(r.headers['content-security-policy'], /script-src 'self'/);
    assert.match(
      r.headers['content-security-policy'],
      /frame-ancestors 'none'/,
    );
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['x-frame-options'], 'DENY');
    assert.equal(r.headers['referrer-policy'], 'no-referrer');
    assert.equal(r.headers.server, undefined);
    assert.equal(r.headers['x-powered-by'], undefined);
  }
});

caseTest(
  '静态层：畸形百分号编码返回 400 且不泄露内部错误（回归 C-04）',
  async (f) => {
    for (const url of ['/life-os/%', '/life-os/%ZZ', '/life-os/%E0%A4']) {
      const r = await f.request('GET', url);
      assert.equal(r.status, 400, url);
      assert.equal(JSON.parse(r.body).error, '请求地址无效');
      assert.ok(!r.body.includes(f.token));
    }
    assert.equal((await f.request('GET', '/life-os/')).status, 200);
  },
);

caseTest('并发：20 个 PUT 后磁盘和 API 均是某一份完整快照', async (f, t) => {
  const values = Array.from({ length: 20 }, (_, i) =>
    snapshot(`测试任务-并发-${i}`),
  );
  const responses = await Promise.all(values.map((value) => f.put(value)));
  // 回归 C-05：写入串行化后，全部并发合法请求都应成功。
  for (const r of responses) assert.equal(r.status, 200, r.body);
  const text = await readFile(path.join(f.dataDir, 'state.json'), 'utf8');
  const disk = JSON.parse(text);
  validateState(disk.data);
  assert.ok(
    values.some(
      (value) => JSON.stringify(value.data) === JSON.stringify(disk.data),
    ),
  );
  const read = await f.request('GET', undefined, { headers: f.auth });
  assert.equal(read.status, 200);
  assert.equal(read.body, text);
  const failed = responses.filter((r) => r.status !== 200).length;
  console.log(`并发观察：20 次 PUT，成功 ${20 - failed} 次，失败 ${failed} 次`);
  // 已知缺陷（见 docs/findings-c.md C-05）：毫秒级临时文件名碰撞导致部分 PUT 返回 500。
  assert.equal(failed, 0);
});
