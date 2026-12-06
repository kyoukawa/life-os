#!/usr/bin/env node
// Life OS MCP server: lets a local AI client read and edit the server snapshot
// over stdio (newline-delimited JSON-RPC 2.0). Zero dependencies.
//
// It does NOT talk to the browser. It edits the same file the HTTP API uses, so
// after an AI change you pull it in the app: 设置与备份 → 从服务器恢复. Your own
// edits flow the other way: 上传到服务器.
//
// Usage:
//   node server/mcp.mjs [--data-dir <dir>] [--read-only]
//   LIFE_OS_DATA_DIR=<dir> LIFE_OS_MCP_READ_ONLY=1 node server/mcp.mjs
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createState,
  dateKey,
  finance,
  habitStreak,
  uid,
  validateState,
} from '../src/model.mjs';
import { createStore } from './store.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argValue = (flag) => {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : null;
};
const dataDir = path.resolve(
  argValue('--data-dir') ||
    process.env.LIFE_OS_DATA_DIR ||
    path.join(root, 'server/data'),
);
const readOnly =
  argv.includes('--read-only') || process.env.LIFE_OS_MCP_READ_ONLY === '1';
const store = createStore({ dataDir });
const VERSION = '0.3.0';

const stderr = (msg) => process.stderr.write(`[life-os-mcp] ${msg}\n`);

// ---------- state access ----------

async function loadState() {
  const state = await store.readState();
  if (state) return { state, exists: true };
  // No snapshot yet: start from a clean state instead of failing, so the first
  // AI action is useful. The app still needs 从服务器恢复 to pick it up.
  return { state: createState(false), exists: false };
}

async function mutate(fn) {
  if (readOnly)
    throw new Error('当前以只读模式启动，拒绝写入（去掉 --read-only 再试）');
  const { state, exists } = await loadState();
  const result = await fn(state);
  validateState(state);
  const saved = await store.writeState(state, { source: 'mcp' });
  return {
    ...result,
    savedAt: saved.savedAt,
    createdFromEmpty: !exists,
    hint: '在 App 里「设置与备份 → 从服务器恢复」后即可看到这次改动。',
  };
}

// ---------- helpers ----------

const ok = (value) => ({
  content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
});
const fail = (message) => ({
  content: [{ type: 'text', text: message }],
  isError: true,
});

function requireText(value, label, max) {
  if (typeof value !== 'string' || !value.trim())
    throw new Error(`${label}不能为空`);
  if (value.trim().length > max)
    throw new Error(`${label}过长（上限 ${max} 字）`);
  return value.trim();
}

function requireAmount(value, label) {
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > 1e12)
    throw new Error(`${label}必须是数字，且在 ±1e12 以内`);
  return n;
}

function requireDate(value, label, fallback = dateKey()) {
  if (value === undefined || value === null || value === '') return fallback;
  const text = String(value);
  // Round-trip through a Date so 2024-02-31 is rejected instead of silently
  // becoming 2024-03-02.
  const parsed = new Date(text + 'T00:00:00');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(text) ||
    Number.isNaN(parsed.getTime()) ||
    dateKey(parsed) !== text
  )
    throw new Error(`${label}必须是真实存在的日期（YYYY-MM-DD）`);
  return text;
}

const briefTask = (t) => ({
  id: t.id,
  title: t.title,
  area: t.area,
  priority: t.priority,
  due: t.due,
  done: t.done,
});

const briefExpense = (e) => ({
  id: e.id,
  title: e.title,
  amount: e.amount,
  category: e.category,
  date: e.date,
  days: e.days,
});

// ---------- tools ----------

const tools = [
  {
    name: 'overview',
    description:
      '生活 OS 总览：稳定资产、总资产、日均成本、自由天数、本月支出、待办数量、习惯连击。只读。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    handler: async () => {
      const { state, exists } = await loadState();
      const stats = finance(state);
      const today = dateKey();
      const habits = state.habits.map((h) => ({
        name: h.name,
        streak: habitStreak(h),
        todayDone: h.days.includes(today),
      }));
      return ok({
        hasSnapshot: exists,
        settings: state.settings,
        finance: stats,
        counts: {
          openTasks: state.tasks.filter((t) => !t.done).length,
          doneTasks: state.tasks.filter((t) => t.done).length,
          habits: state.habits.length,
          expenses: state.expenses.length,
          assets: state.assets.length,
          notes: state.notes.length,
        },
        habits,
      });
    },
  },
  {
    name: 'list_tasks',
    description:
      '列出任务，可按 status（open/done/all）与 area 过滤，默认只看未完成。只读。',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['open', 'done', 'all'],
          default: 'open',
        },
        area: {
          type: 'string',
          description: '领域名称，例如 学习 / 工作 / 生活',
        },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      },
      additionalProperties: false,
    },
    handler: async (args) => {
      const { state } = await loadState();
      const status = args.status || 'open';
      const limit = Math.min(Number(args.limit) || 50, 200);
      const rows = state.tasks
        .filter((t) =>
          status === 'all' ? true : status === 'done' ? t.done : !t.done,
        )
        .filter((t) => (args.area ? t.area === args.area : true))
        .slice(0, limit)
        .map(briefTask);
      return ok({ total: rows.length, tasks: rows });
    },
  },
  {
    name: 'list_habits',
    description: '列出自律习惯与连击天数。只读。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    handler: async () => {
      const { state } = await loadState();
      const today = dateKey();
      return ok({
        habits: state.habits.map((h) => ({
          id: h.id,
          name: h.name,
          streak: habitStreak(h),
          todayDone: h.days.includes(today),
          last7: h.days.slice(-7),
        })),
      });
    },
  },
  {
    name: 'list_expenses',
    description: '列出支出记录，可按月份（YYYY-MM）过滤。只读。',
    inputSchema: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'YYYY-MM，默认本月' },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      },
      additionalProperties: false,
    },
    handler: async (args) => {
      const { state } = await loadState();
      const month = args.month || dateKey().slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month))
        throw new Error('month 格式必须是 YYYY-MM');
      const rows = state.expenses
        .filter((e) => e.date.startsWith(month))
        .slice(0, Math.min(Number(args.limit) || 50, 200))
        .map(briefExpense);
      return ok({
        month,
        total: rows.reduce((s, e) => s + e.amount, 0),
        expenses: rows,
      });
    },
  },
  {
    name: 'list_notes',
    description: '列出随手记录，可按关键词搜索标题与正文。只读。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词，可省略' },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      },
      additionalProperties: false,
    },
    handler: async (args) => {
      const { state } = await loadState();
      const q = (args.query || '').trim().toLowerCase();
      const rows = state.notes
        .filter((n) =>
          q ? `${n.title}\n${n.body}`.toLowerCase().includes(q) : true,
        )
        .slice(0, Math.min(Number(args.limit) || 20, 100))
        .map((n) => ({
          id: n.id,
          title: n.title,
          kind: n.kind,
          updated: n.updated,
        }));
      return ok({ total: rows.length, notes: rows });
    },
  },
  {
    name: 'read_note',
    description: '按 id 读取一条记录的完整正文。只读。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const { state } = await loadState();
      const note = state.notes.find((n) => n.id === args.id);
      if (!note) throw new Error('找不到该记录');
      return ok(note);
    },
  },
  {
    name: 'list_snapshots',
    description:
      '列出服务器保留的历史快照（最多 10 份，供 restore_snapshot 使用）。只读。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    handler: async () => {
      const files = await store.listHistory();
      return ok({
        hasCurrent: store.hasState(),
        snapshots: files.map((name) => ({ name, at: name.slice(6, -5) })),
      });
    },
  },
  {
    name: 'add_task',
    description: '新增一条任务：标题必填，领域默认「生活」，日期默认今天。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '具体、可以开始的一件小事' },
        area: {
          type: 'string',
          description: '领域，例如 学习 / 工作 / 生活 / 健康',
        },
        priority: { type: 'string', enum: ['重要', '普通'] },
        due: { type: 'string', description: 'YYYY-MM-DD，默认今天' },
      },
      required: ['title'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const title = requireText(args.title, '任务标题', 500);
      const task = {
        id: uid(),
        title,
        area: requireText(args.area || '生活', '领域', 60),
        priority: args.priority === '重要' ? '重要' : '普通',
        due: requireDate(args.due, '日期'),
        done: false,
      };
      return ok(await mutate((state) => (state.tasks.push(task), { task })));
    },
  },
  {
    name: 'set_task_done',
    description:
      '把某条任务标记为完成（done 默认 true）或撤销完成，需要任务 id。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        done: { type: 'boolean', default: true },
      },
      required: ['id'],
      additionalProperties: false,
    },
    handler: async (args) => {
      return ok(
        await mutate((state) => {
          const task = state.tasks.find((t) => t.id === args.id);
          if (!task) throw new Error('找不到该任务');
          task.done = args.done !== false;
          return { task: briefTask(task) };
        }),
      );
    },
  },
  {
    name: 'delete_task',
    description: '删除一条任务。历史快照仍可恢复，但请确认真的不需要了。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
    handler: async (args) => {
      return ok(
        await mutate((state) => {
          const index = state.tasks.findIndex((t) => t.id === args.id);
          if (index < 0) throw new Error('找不到该任务');
          const [task] = state.tasks.splice(index, 1);
          return { deleted: briefTask(task) };
        }),
      );
    },
  },
  {
    name: 'add_expense',
    description: '记一笔支出。大件可用 days 指定成本分摊天数。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '这笔钱花在了哪里' },
        amount: { type: 'number', description: '金额（元），必须为正数' },
        category: {
          type: 'string',
          enum: ['餐饮', '交通', '购物', '居住', '学习', '娱乐', '其他'],
        },
        date: { type: 'string', description: 'YYYY-MM-DD，默认今天' },
        days: { type: 'integer', minimum: 1, maximum: 36500, default: 1 },
      },
      required: ['title', 'amount'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const title = requireText(args.title, '支出标题', 500);
      const amount = requireAmount(args.amount, '金额');
      if (amount <= 0) throw new Error('金额必须大于 0');
      const days = args.days === undefined ? 1 : Number(args.days);
      if (!Number.isInteger(days) || days < 1 || days > 36500)
        throw new Error('分摊天数必须是 1 到 36500 的整数');
      const category = [
        '餐饮',
        '交通',
        '购物',
        '居住',
        '学习',
        '娱乐',
        '其他',
      ].includes(args.category)
        ? args.category
        : '其他';
      const expense = {
        id: uid(),
        title,
        amount,
        category,
        date: requireDate(args.date, '日期'),
        days,
      };
      return ok(
        await mutate((state) => (state.expenses.push(expense), { expense })),
      );
    },
  },
  {
    name: 'add_note',
    description:
      '新增一条随手记录：标题必填，正文为纯文本，kind 可选 想法/日记/阅读。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        body: { type: 'string' },
        kind: { type: 'string', enum: ['想法', '日记', '阅读'] },
      },
      required: ['title'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const note = {
        id: uid(),
        title: requireText(args.title, '标题', 200),
        body: typeof args.body === 'string' ? args.body : '',
        kind: ['想法', '日记', '阅读'].includes(args.kind) ? args.kind : '想法',
        updated: new Date().toISOString(),
      };
      return ok(
        await mutate(
          (state) => (
            state.notes.unshift(note),
            { note: { id: note.id, title: note.title } }
          ),
        ),
      );
    },
  },
  {
    name: 'check_habit',
    description: '给某个习惯打卡或取消打卡（按名称或 id 匹配）。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '习惯名称或 id' },
        date: { type: 'string', description: 'YYYY-MM-DD，默认今天' },
        done: { type: 'boolean', default: true },
      },
      required: ['name'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const key = requireText(args.name, '习惯名称', 200);
      const day = requireDate(args.date, '日期');
      return ok(
        await mutate((state) => {
          const habit = state.habits.find(
            (h) => h.id === key || h.name === key,
          );
          if (!habit) throw new Error('找不到该习惯');
          const has = habit.days.includes(day);
          if (args.done === false)
            habit.days = habit.days.filter((d) => d !== day);
          else if (!has) habit.days = [...habit.days, day].sort();
          return {
            habit: {
              id: habit.id,
              name: habit.name,
              date: day,
              done: args.done !== false,
            },
            streak: habitStreak(habit),
          };
        }),
      );
    },
  },
  {
    name: 'update_settings',
    description: '修改称呼或月度预算，两个字段都可单独修改。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        monthlyBudget: { type: 'number', minimum: 0 },
      },
      additionalProperties: false,
    },
    handler: async (args) => {
      return ok(
        await mutate((state) => {
          if (args.name !== undefined)
            state.settings.name = requireText(args.name, '称呼', 60);
          if (args.monthlyBudget !== undefined) {
            const budget = requireAmount(args.monthlyBudget, '月度预算');
            if (budget < 0) throw new Error('月度预算不能为负');
            state.settings.monthlyBudget = budget;
          }
          return { settings: state.settings };
        }),
      );
    },
  },
  {
    name: 'restore_snapshot',
    description:
      '把服务器上的某份历史快照恢复为当前状态（会先把当前状态再存一份）。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '来自 list_snapshots 的名称' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    handler: async (args) => {
      if (readOnly) throw new Error('当前以只读模式启动，拒绝写入');
      const name = requireText(args.name, '快照名称', 200);
      const result = await store.restoreHistory(name);
      return ok({
        ...result,
        hint: '在 App 里「设置与备份 → 从服务器恢复」后即可看到这份历史版本。',
      });
    },
  },
  {
    name: 'read_state',
    description:
      '读取完整状态 JSON（用于精确分析）。数据量大时请优先用 overview / list_* 工具。只读。',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    handler: async () => {
      const { state, exists } = await loadState();
      return ok({ hasSnapshot: exists, state });
    },
  },
];

const toolMap = new Map(tools.map((t) => [t.name, t]));

// ---------- JSON-RPC over stdio ----------

const PROTOCOL_VERSION = '2024-11-05';

function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

function replyError(id, code, message) {
  process.stdout.write(
    JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n',
  );
}

async function handle(message) {
  const { id, method, params } = message;
  // Notifications (no id) never get a response.
  const isNotification = id === undefined || id === null;
  if (method === 'initialize') {
    const requested = params?.protocolVersion;
    reply(id, {
      protocolVersion:
        typeof requested === 'string' ? requested : PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'life-os', version: VERSION },
      instructions:
        `数据目录：${dataDir}${readOnly ? '（只读模式）' : ''}。` +
        '这里读写的是服务器快照，不直接改浏览器 localStorage：AI 改完后需在 App 里「设置与备份 → 从服务器恢复」，你在 App 里的改动需「上传到服务器」后 AI 才能看到。',
    });
    return;
  }
  if (
    method === 'notifications/initialized' ||
    method === 'notifications/cancelled'
  )
    return;
  if (method === 'ping') {
    reply(id, {});
    return;
  }
  if (method === 'tools/list') {
    reply(id, {
      tools: tools.map(({ name, description, inputSchema }) => ({
        name,
        description,
        inputSchema,
      })),
    });
    return;
  }
  if (method === 'tools/call') {
    const name = params?.name;
    const tool = toolMap.get(name);
    if (!tool) {
      replyError(id, -32602, `未知工具：${name}`);
      return;
    }
    try {
      reply(id, await tool.handler(params?.arguments || {}));
    } catch (e) {
      reply(id, fail(e instanceof Error ? e.message : String(e)));
    }
    return;
  }
  if (method === 'resources/list') {
    reply(id, { resources: [] });
    return;
  }
  if (method === 'prompts/list') {
    reply(id, { prompts: [] });
    return;
  }
  if (!isNotification) replyError(id, -32601, `不支持的方法：${method}`);
}

const rl = readline.createInterface({ input: process.stdin });
const queue = [];
let draining = false;

async function drain() {
  if (draining) return;
  draining = true;
  while (queue.length) {
    const message = queue.shift();
    try {
      await handle(message);
    } catch (e) {
      replyError(
        message?.id ?? null,
        -32603,
        e instanceof Error ? e.message : '内部错误',
      );
    }
  }
  draining = false;
}

rl.on('line', (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    replyError(null, -32700, 'JSON 解析失败');
    return;
  }
  // Handle one message at a time so concurrent writes stay ordered.
  queue.push(message);
  void drain();
});

rl.on('close', () => {
  void drain().then(() => process.exit(0));
});

stderr(`启动完成，数据目录 ${dataDir}${readOnly ? '（只读）' : ''}`);
