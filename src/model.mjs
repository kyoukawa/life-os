export const STORAGE_KEY = 'life-os:v1';
export const dateKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const uid = () => crypto.randomUUID();
export function dayRange(count, end = new Date()) {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(end);
    d.setDate(d.getDate() - count + 1 + i);
    return dateKey(d);
  });
}
export function createState(demo = false) {
  const today = dateKey();
  return {
    version: 1,
    settings: { name: '朋友', monthlyBudget: 3000 },
    tasks: demo
      ? [
          {
            id: uid(),
            title: '给自己留一段不被打扰的时间',
            area: '成长',
            priority: '重要',
            due: today,
            done: false,
          },
          {
            id: uid(),
            title: '读 20 页书，记下一句话',
            area: '学习',
            priority: '普通',
            due: today,
            done: false,
          },
          {
            id: uid(),
            title: '出门散步，看看今天的天空',
            area: '生活',
            priority: '普通',
            due: today,
            done: true,
          },
        ]
      : [],
    habits: demo
      ? ['阅读 20 分钟', '运动一下', '早点休息'].map((name) => ({
          id: uid(),
          name,
          days: [],
        }))
      : [],
    expenses: demo
      ? [
          {
            id: uid(),
            title: '午餐',
            amount: 28,
            category: '餐饮',
            date: today,
            days: 1,
          },
          {
            id: uid(),
            title: '地铁出行',
            amount: 6,
            category: '交通',
            date: today,
            days: 1,
          },
        ]
      : [],
    assets: demo
      ? [{ id: uid(), name: '示例储蓄', amount: 12000, stable: true }]
      : [],
    notes: demo
      ? [
          {
            id: uid(),
            title: '从这里开始',
            body: '这是一个只属于你的生活工作台。\n\n把重要的事变成小行动，把普通的日子认真记录下来。\n\n当前内容为演示数据，你可以在设置中清空，开始自己的记录。',
            kind: '想法',
            updated: new Date().toISOString(),
          },
        ]
      : [],
    sessions: [],
    events: [],
    timer: { duration: 1500, remaining: 1500, endAt: null, taskId: '' },
  };
}
export function expenseDaily(expense, day) {
  if (day < expense.date) return 0;
  const start = new Date(expense.date + 'T00:00:00');
  start.setDate(start.getDate() + expense.days - 1);
  return day <= dateKey(start) ? expense.amount / expense.days : 0;
}
export function finance(state, now = new Date()) {
  const today = dateKey(now),
    range = dayRange(Math.min(30, now.getDate()), now);
  const month = today.slice(0, 7);
  const monthCash = state.expenses
    .filter((e) => e.date.startsWith(month))
    .reduce((s, e) => s + e.amount, 0);
  const cost = (day) =>
    state.expenses.reduce((s, e) => s + expenseDaily(e, day), 0);
  const average = range.reduce((s, day) => s + cost(day), 0) / range.length;
  const stable = state.assets
    .filter((a) => a.stable)
    .reduce((s, a) => s + a.amount, 0);
  return {
    monthCash,
    todayCost: cost(today),
    average,
    stable,
    total: state.assets.reduce((s, a) => s + a.amount, 0),
    // Amounts are floats, so 0.3 / 0.1 can land on 2.9999999999999996; nudge
    // values that are already within float noise of an integer before flooring.
    freedom:
      average > 0 ? Math.floor(Math.max(0, stable) / average + 1e-9) : null,
  };
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max = 20000) => typeof v === 'string' && v.length <= max;
const num = (v) => Number.isFinite(v) && Math.abs(v) <= 1e12;
const date = (v) =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !isNaN(Date.parse(v + 'T00:00:00')) &&
  dateKey(new Date(v + 'T00:00:00')) === v;
export function validateState(s) {
  if (
    !isObj(s) ||
    s.version !== 1 ||
    !isObj(s.settings) ||
    !str(s.settings.name, 60) ||
    !num(s.settings.monthlyBudget) ||
    s.settings.monthlyBudget < 0
  )
    throw new Error('备份格式或版本不正确');
  const lists = [
    'tasks',
    'habits',
    'expenses',
    'assets',
    'notes',
    'sessions',
    'events',
  ];
  for (const key of lists) {
    if (!Array.isArray(s[key]) || s[key].length > 50000)
      throw new Error(`无效的数据列表：${key}`);
    const ids = new Set();
    for (const row of s[key]) {
      if (!isObj(row) || !str(row.id, 100) || !row.id || ids.has(row.id))
        throw new Error(`数据编号异常：${key}`);
      ids.add(row.id);
    }
  }
  const checks = {
    tasks: (t) =>
      str(t.title, 500) &&
      !!t.title.trim() &&
      str(t.area, 60) &&
      ['重要', '普通'].includes(t.priority) &&
      date(t.due) &&
      typeof t.done === 'boolean',
    habits: (h) =>
      str(h.name, 200) &&
      !!h.name.trim() &&
      Array.isArray(h.days) &&
      h.days.length <= 50000 &&
      h.days.every(date),
    expenses: (e) =>
      str(e.title, 500) &&
      !!e.title.trim() &&
      num(e.amount) &&
      e.amount > 0 &&
      str(e.category, 60) &&
      date(e.date) &&
      Number.isInteger(e.days) &&
      e.days >= 1 &&
      e.days <= 36500,
    assets: (a) =>
      str(a.name, 200) &&
      !!a.name.trim() &&
      num(a.amount) &&
      typeof a.stable === 'boolean',
    notes: (n) =>
      str(n.title, 500) &&
      !!n.title.trim() &&
      str(n.body, 200000) &&
      ['想法', '日记', '阅读'].includes(n.kind) &&
      str(n.updated, 100) &&
      !isNaN(Date.parse(n.updated)),
    sessions: (f) =>
      date(f.date) && num(f.seconds) && f.seconds >= 0 && str(f.taskId, 100),
    events: (e) => str(e.title, 200) && !!e.title.trim() && date(e.date),
  };
  for (const key of lists)
    if (!s[key].every(checks[key])) throw new Error(`备份内容不合法：${key}`);
  const t = s.timer;
  if (
    !isObj(t) ||
    !num(t.duration) ||
    t.duration < 60 ||
    t.duration > 10800 ||
    !num(t.remaining) ||
    t.remaining < 0 ||
    t.remaining > t.duration ||
    !(
      t.endAt === null ||
      (Number.isFinite(t.endAt) && t.endAt >= 0 && t.endAt <= 8.64e15)
    ) ||
    !str(t.taskId, 100)
  )
    throw new Error('计时器数据不合法');
  return s;
}
export function parseBackup(text) {
  if (text.length > 20_000_000) throw new Error('备份超过 20 MB 限制');
  const parsed = JSON.parse(text);
  return validateState(parsed?.app === 'life-os' ? parsed.data : parsed);
}
export function habitStreak(habit, today = new Date()) {
  let n = 0,
    d = new Date(today);
  if (!habit.days.includes(dateKey(d))) d.setDate(d.getDate() - 1);
  while (habit.days.includes(dateKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
