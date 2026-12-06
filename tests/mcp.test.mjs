// Drives server/mcp.mjs over stdio exactly like an MCP client would.
// Uses an isolated temp data dir so real snapshots are never touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createState } from '../src/model.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function makeClient({ readOnly = false } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'life-os-mcp-'));
  const child = spawn(
    process.execPath,
    [
      path.join(root, 'server/mcp.mjs'),
      '--data-dir',
      dir,
      ...(readOnly ? ['--read-only'] : []),
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  const lines = readline.createInterface({ input: child.stdout });
  const pending = [];
  const waiters = new Map();
  lines.on('line', (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const waiter = waiters.get(message.id);
    if (waiter) {
      waiters.delete(message.id);
      waiter(message);
    } else pending.push(message);
  });
  let seq = 0;
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(
        () => reject(new Error(`${method} 超时`)),
        15000,
      );
      waiters.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      child.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n',
      );
    });
  const notify = (method, params) =>
    child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n',
    );
  const call = async (name, args = {}) => {
    const message = await request('tools/call', { name, arguments: args });
    const text = message.result?.content?.[0]?.text;
    return {
      isError: !!message.result?.isError,
      text,
      json: text ? safeJson(text) : null,
    };
  };
  const close = async () => {
    lines.close();
    child.stdin.end();
    await new Promise((resolve) => child.once('close', resolve));
    await rm(dir, { recursive: true, force: true });
  };
  const readStateFile = async () =>
    JSON.parse(await readFile(path.join(dir, 'state.json'), 'utf8'));
  return { dir, child, request, notify, call, close, readStateFile };
}

const safeJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

test('初始化握手：返回协议版本、工具能力与服务信息', async () => {
  const c = await makeClient();
  try {
    const res = await c.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'test', version: '0' },
    });
    assert.equal(res.result.protocolVersion, '2024-11-05');
    assert.deepEqual(res.result.capabilities, {
      tools: { listChanged: false },
    });
    assert.equal(res.result.serverInfo.name, 'life-os');
    c.notify('notifications/initialized');
    const ping = await c.request('ping');
    assert.deepEqual(ping.result, {});
    console.log('PASS 初始化握手 + ping');
  } finally {
    await c.close();
  }
});

test('tools/list：每个工具都有名称、描述和对象型 inputSchema', async () => {
  const c = await makeClient();
  try {
    const res = await c.request('tools/list');
    const { tools } = res.result;
    assert.ok(tools.length >= 12);
    for (const tool of tools) {
      assert.match(tool.name, /^[a-z_]+$/);
      assert.ok(tool.description.trim().length >= 6, `${tool.name} 缺描述`);
      assert.equal(tool.inputSchema.type, 'object');
    }
    const names = tools.map((t) => t.name);
    assert.deepEqual(
      ['overview', 'add_task', 'add_expense', 'add_note', 'check_habit'].every(
        (n) => names.includes(n),
      ),
      true,
    );
    console.log(`PASS tools/list 暴露 ${tools.length} 个工具且 schema 合法`);
  } finally {
    await c.close();
  }
});

test('无快照时 overview 不报错，add_task 自动创建并写入 state.json', async () => {
  const c = await makeClient();
  try {
    const before = await c.call('overview');
    assert.equal(before.isError, false);
    assert.equal(before.json.hasSnapshot, false);
    assert.equal(before.json.counts.openTasks, 0);

    const added = await c.call('add_task', {
      title: 'AI 写入的任务',
      area: '学习',
      priority: '重要',
    });
    assert.equal(added.isError, false);
    assert.equal(added.json.createdFromEmpty, true);
    assert.match(added.text, /从服务器恢复/);

    const saved = await c.readStateFile();
    assert.equal(saved.data.tasks.length, 1);
    assert.equal(saved.data.tasks[0].title, 'AI 写入的任务');
    assert.equal(saved.source, 'mcp');
    assert.equal(saved.app, 'life-os');

    const after = await c.call('overview');
    assert.equal(after.json.hasSnapshot, true);
    assert.equal(after.json.counts.openTasks, 1);
    console.log('PASS 空库可用、写入落盘且 source=mcp');
  } finally {
    await c.close();
  }
});

test('任务增删改查：完成、按状态过滤、删除', async () => {
  const c = await makeClient();
  try {
    const a = await c.call('add_task', { title: '任务 A' });
    const b = await c.call('add_task', { title: '任务 B', priority: '重要' });
    const done = await c.call('set_task_done', {
      id: a.json.task.id,
      done: true,
    });
    assert.equal(done.json.task.done, true);

    const open = await c.call('list_tasks', { status: 'open' });
    assert.deepEqual(
      open.json.tasks.map((t) => t.title),
      ['任务 B'],
    );
    const all = await c.call('list_tasks', { status: 'all', limit: 1 });
    assert.equal(all.json.tasks.length, 1);

    const removed = await c.call('delete_task', { id: b.json.task.id });
    assert.equal(removed.json.deleted.title, '任务 B');
    const left = (await c.readStateFile()).data.tasks;
    assert.equal(left.length, 1);
    assert.equal(left[0].done, true);
    console.log('PASS 任务增删改查');
  } finally {
    await c.close();
  }
});

test('输入校验：非法参数返回 isError 且不写盘、不破坏已有数据', async () => {
  const c = await makeClient();
  try {
    await c.call('add_task', { title: '保留我' });
    const original = (await c.readStateFile()).data;

    for (const [name, args, pattern] of [
      ['add_task', { title: '   ' }, /不能为空/],
      ['add_task', { title: 'x'.repeat(501) }, /过长/],
      ['add_expense', { title: '午饭', amount: -1 }, /大于 0/],
      ['add_expense', { title: '午饭', amount: 'abc' }, /必须是数字/],
      ['add_expense', { title: '午饭', amount: 10, days: 0 }, /分摊天数/],
      ['add_task', { title: '今天', due: '2024-02-31' }, /真实存在的日期/],
      ['set_task_done', { id: 'nope' }, /找不到该任务/],
      ['check_habit', { name: '不存在' }, /找不到该习惯/],
      ['update_settings', { monthlyBudget: -5 }, /不能为负/],
    ]) {
      const r = await c.call(name, args);
      assert.equal(r.isError, true, `${name} 应拒绝 ${JSON.stringify(args)}`);
      assert.match(r.text, pattern);
    }
    const unknown = await c.request('tools/call', {
      name: 'nope',
      arguments: {},
    });
    assert.equal(unknown.error.code, -32602);

    const after = (await c.readStateFile()).data;
    assert.deepEqual(after.tasks, original.tasks);
    assert.equal(after.expenses.length, 0);
    console.log('PASS 9 类非法输入被拒绝，磁盘数据未变');
  } finally {
    await c.close();
  }
});

test('支出与财务：新支出立刻反映在日均成本与自由天数', async () => {
  const c = await makeClient();
  try {
    await c.call('update_settings', { monthlyBudget: 5000, name: '川' });
    const saved = await c.readStateFile();
    saved.data.assets = [
      { id: 'a1', name: '储蓄', amount: 30000, stable: true },
    ];
    await writeFile(
      path.join(c.dir, 'state.json'),
      JSON.stringify(saved, null, 2),
    );

    await c.call('add_expense', {
      title: '电脑',
      amount: 3650,
      days: 365,
      category: '购物',
    });
    const overview = await c.call('overview');
    assert.equal(overview.json.settings.name, '川');
    assert.equal(overview.json.finance.stable, 30000);
    assert.ok(overview.json.finance.average > 0);
    assert.ok(Number.isInteger(overview.json.finance.freedom));

    // 与模型自身的口径对比，避免两处公式漂移。
    const { finance } = await import('../src/model.mjs');
    const live = (await c.readStateFile()).data;
    assert.deepEqual(overview.json.finance, finance(live));

    const list = await c.call('list_expenses', {});
    assert.equal(list.json.total, 3650);
    assert.equal(list.json.expenses[0].days, 365);
    console.log('PASS 支出写入与财务口径一致');
  } finally {
    await c.close();
  }
});

test('习惯打卡：新增当天、取消、连击计数', async () => {
  const c = await makeClient();
  try {
    await c.call('add_task', { title: '占位，先建立快照' });
    const pinned = await c.readStateFile();
    pinned.data.habits = [{ id: 'h1', name: '每天阅读', days: [] }];
    await writeFile(
      path.join(c.dir, 'state.json'),
      JSON.stringify(pinned, null, 2),
    );

    const on = await c.call('check_habit', { name: '每天阅读' });
    assert.equal(on.isError, false);
    assert.equal(on.json.habit.done, true);
    assert.equal(on.json.streak, 1);

    const habits = await c.call('list_habits');
    assert.equal(habits.json.habits[0].todayDone, true);

    const off = await c.call('check_habit', { name: '每天阅读', done: false });
    assert.equal(off.json.habit.done, false);
    const fresh = (await c.readStateFile()).data.habits[0].days;
    assert.deepEqual(fresh, []);
    console.log('PASS 习惯打卡与连击');
  } finally {
    await c.close();
  }
});

test('随机记录：写入、搜索、读正文', async () => {
  const c = await makeClient();
  try {
    const added = await c.call('add_note', {
      title: '读书笔记',
      body: '今天读到关于注意力的段落',
      kind: '阅读',
    });
    assert.equal(added.isError, false);
    const list = await c.call('list_notes', { query: '注意力' });
    assert.equal(list.json.total, 1);
    const note = await c.call('read_note', { id: list.json.notes[0].id });
    assert.match(note.json.body, /注意力/);
    const miss = await c.call('list_notes', { query: '不存在关键词' });
    assert.equal(miss.json.total, 0);
    console.log('PASS 记录写入与关键词搜索');
  } finally {
    await c.close();
  }
});

test('历史快照：多次写入后列出并可恢复', async () => {
  const c = await makeClient();
  try {
    await c.call('add_task', { title: '第一版' });
    await c.call('add_task', { title: '第二版' });
    await c.call('add_task', { title: '第三版' });
    const list = await c.call('list_snapshots');
    assert.equal(list.json.hasCurrent, true);
    assert.ok(list.json.snapshots.length >= 2);
    const oldest = list.json.snapshots.at(-1).name;

    const restored = await c.call('restore_snapshot', { name: oldest });
    assert.equal(restored.isError, false);
    assert.equal(restored.json.restoredFrom, oldest);
    const current = (await c.readStateFile()).data.tasks.map((t) => t.title);
    assert.ok(current.includes('第一版'));
    assert.equal(current.includes('第三版'), false);

    const bad = await c.call('restore_snapshot', { name: '../../config.json' });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /名称无效/);
    console.log('PASS 历史快照列出与恢复，拒绝路径穿越');
  } finally {
    await c.close();
  }
});

test('只读模式：读工具可用，写工具被拒绝且不改动文件', async () => {
  const c = await makeClient({ readOnly: true });
  try {
    const before = await c.call('overview');
    assert.equal(before.isError, false);
    const write = await c.call('add_task', { title: '不该写入' });
    assert.equal(write.isError, true);
    assert.match(write.text, /只读模式/);
    const snapshots = await c.call('list_snapshots');
    assert.equal(snapshots.json.hasCurrent, false);
    console.log('PASS 只读模式拦截写入');
  } finally {
    await c.close();
  }
});

test('并发与顺序：同一连接内多条写入不会互相覆盖', async () => {
  const c = await makeClient();
  try {
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        c.call('add_task', { title: `并发-${i}` }),
      ),
    );
    assert.equal(
      results.every((r) => !r.isError),
      true,
    );
    const titles = (await c.readStateFile()).data.tasks
      .map((t) => t.title)
      .sort();
    assert.deepEqual(titles, [
      '并发-0',
      '并发-1',
      '并发-2',
      '并发-3',
      '并发-4',
    ]);
    console.log('PASS 5 条并发写入全部保留');
  } finally {
    await c.close();
  }
});

test('与 HTTP 存储一致：MCP 写入的快照可由 store 读取并通过校验', async () => {
  const c = await makeClient();
  try {
    await c.call('add_task', { title: '跨进程可见' });
    const { createStore } = await import('../server/store.mjs');
    const store = createStore({ dataDir: c.dir });
    const state = await store.readState();
    assert.equal(state.tasks[0].title, '跨进程可见');
    const envelope = await store.readEnvelope();
    assert.equal(envelope.envelope.app, 'life-os');
    console.log('PASS MCP 与 HTTP 共用同一份快照');
  } finally {
    await c.close();
  }
});

test('坏快照：state.json 非法时工具返回错误而不是崩溃', async () => {
  const c = await makeClient();
  try {
    await mkdir(c.dir, { recursive: true });
    await writeFile(
      path.join(c.dir, 'state.json'),
      JSON.stringify(createState(false)),
    );
    await writeFile(
      path.join(c.dir, 'state.json'),
      JSON.stringify({ app: 'life-os', data: { version: 9 } }),
    );
    const r = await c.call('overview');
    assert.equal(r.isError, true);
    assert.match(r.text, /备份格式|版本|无效/);
    const ping = await c.request('ping');
    assert.deepEqual(ping.result, {});
    console.log('PASS 损坏快照被拒绝且进程存活');
  } finally {
    await c.close();
  }
});
