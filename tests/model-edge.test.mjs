import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  createState,
  validateState,
  parseBackup,
  dateKey,
  dayRange,
  expenseDaily,
  finance,
  habitStreak,
} from '../src/model.mjs';

// Only fictional, fixed fixtures; no DOM, storage, network, ports or temp files.
const lists = [
  'tasks',
  'habits',
  'expenses',
  'assets',
  'notes',
  'sessions',
  'events',
];
const expense = (patch = {}) => ({
  id: 'test-expense-A',
  title: '测试支出-A',
  amount: 60,
  category: '其他',
  date: '2024-03-01',
  days: 1,
  ...patch,
});
function fixture() {
  const s = createState();
  s.settings = { name: '测试朋友-A', monthlyBudget: 3000 };
  s.tasks = [
    {
      id: 'test-task-A',
      title: '测试任务-A',
      area: '生活',
      priority: '普通',
      due: '2024-02-29',
      done: false,
    },
  ];
  s.habits = [
    {
      id: 'test-habit-A',
      name: '测试习惯-A',
      days: ['2024-02-29', '2024-03-01'],
    },
  ];
  s.expenses = [expense()];
  s.assets = [
    { id: 'test-asset-A', name: '测试资产-A', amount: -100, stable: true },
  ];
  s.notes = [
    {
      id: 'test-note-A',
      title: '测试笔记-A',
      body: '虚构测试正文',
      kind: '想法',
      updated: '2024-03-01T00:00:00.000Z',
    },
  ];
  s.sessions = [
    {
      id: 'test-session-A',
      date: '2024-03-01',
      seconds: 60,
      taskId: 'test-task-A',
    },
  ];
  s.events = [{ id: 'test-event-A', title: '测试日子-A', date: '2024-12-31' }];
  s.timer = {
    duration: 1500,
    remaining: 600,
    endAt: 1709251200000,
    taskId: 'test-task-A',
  };
  return s;
}
const envelope = (data) =>
  JSON.stringify({
    app: 'life-os',
    exportedAt: '2024-03-01T00:00:00.000Z',
    data,
  });
function check(name, fn) {
  test(name, () => {
    fn();
    console.log(`PASS ${name}`);
  });
}
function rejectsState(s, message) {
  assert.throws(() => validateState(s), message);
  assert.throws(() => parseBackup(JSON.stringify(s)), message);
  assert.throws(() => parseBackup(envelope(s)), message);
}

check('空对象、非对象、null 与 undefined 不得作为有效状态', () => {
  for (const value of [{}, [], '', 0, true, null]) rejectsState(value);
  assert.throws(() => validateState(undefined));
  for (const text of [
    undefined,
    null,
    '',
    'undefined',
    '<html>',
    '{',
    'null',
  ]) {
    assert.throws(() => parseBackup(text));
  }
});

check('所有顶层必需字段缺失时拒绝导入，不补默认值覆盖数据', () => {
  for (const key of Object.keys(fixture())) {
    const s = fixture();
    delete s[key];
    rejectsState(s);
  }
});

check('所有记录、设置及计时器必需字段缺失时明确拒绝', () => {
  const original = fixture();
  for (const group of ['settings', 'timer', ...lists]) {
    const row = lists.includes(group) ? original[group][0] : original[group];
    for (const key of Object.keys(row)) {
      const s = fixture();
      delete (lists.includes(group) ? s[group][0] : s[group])[key];
      rejectsState(s);
    }
  }
});

check('旧版本、未来版本及字符串版本均明确报错而非静默升级', () => {
  for (const version of [0, -1, 2, '1', null, undefined]) {
    const s = fixture();
    s.version = version;
    rejectsState(s, /备份格式或版本不正确/);
  }
});

check('设置及计时器对象、字符串、布尔字段不进行隐式类型转换', () => {
  const mutations = [
    (s) => {
      s.settings = [];
    },
    (s) => {
      s.timer = 'bad';
    },
    (s) => {
      s.settings.name = 123;
    },
    (s) => {
      s.tasks[0].title = {};
    },
    (s) => {
      s.tasks[0].done = 'false';
    },
    (s) => {
      s.assets[0].stable = 1;
    },
    (s) => {
      s.notes[0].body = {};
    },
    (s) => {
      s.habits[0].days = '2024-03-01';
    },
    (s) => {
      s.tasks[0].priority = '未知';
    },
    (s) => {
      s.notes[0].kind = '未知';
    },
  ];
  for (const mutate of mutations) {
    const s = fixture();
    mutate(s);
    rejectsState(s);
  }
});

for (const key of lists) {
  check(`${key}：列表类型、空记录、重复 ID 与 50001 条上限`, () => {
    for (const value of [
      null,
      undefined,
      {},
      'bad',
      [null],
      [undefined],
      [[]],
    ]) {
      const s = fixture();
      s[key] = value;
      rejectsState(s);
    }
    for (const id of ['', null, undefined, 123, 'x'.repeat(101)]) {
      const s = fixture();
      s[key][0].id = id;
      rejectsState(s, new RegExp(`数据编号异常：${key}`));
    }
    const duplicate = fixture();
    duplicate[key].push({ ...duplicate[key][0] });
    rejectsState(duplicate, new RegExp(`数据编号异常：${key}`));
    const huge = fixture();
    huge[key] = Array.from({ length: 50001 }, (_, i) => ({
      ...huge[key][0],
      id: `test-${i}`,
    }));
    rejectsState(huge, new RegExp(`无效的数据列表：${key}`));
  });
}

check('50000 条合法记录可接受，ID 仅要求在同一列表内唯一', () => {
  const s = fixture();
  s.tasks = Array.from({ length: 50000 }, (_, i) => ({
    ...s.tasks[0],
    id: `test-${i}`,
  }));
  assert.equal(validateState(s).tasks.length, 50000);
  assert.deepEqual(parseBackup(envelope(s)), s);
  const shared = fixture();
  for (const key of lists) shared[key][0].id = 'test-shared-id';
  assert.deepEqual(validateState(shared), shared);
});

check('非法日期、非闰年与无时区日期格式被拒绝，闰日合法', () => {
  const setters = [
    (s, v) => {
      s.tasks[0].due = v;
    },
    (s, v) => {
      s.habits[0].days = [v];
    },
    (s, v) => {
      s.expenses[0].date = v;
    },
    (s, v) => {
      s.sessions[0].date = v;
    },
    (s, v) => {
      s.events[0].date = v;
    },
  ];
  for (const set of setters) {
    for (const value of [
      '2023-02-29',
      '2024-02-30',
      '2024-04-31',
      '2024-13-01',
      '2024-00-01',
      '2024-03-00',
      '2024-3-01',
      '2024-03-01T00:00:00Z',
      '',
      null,
      undefined,
    ]) {
      const s = fixture();
      set(s, value);
      rejectsState(s);
    }
    const valid = fixture();
    set(valid, '2024-02-29');
    assert.deepEqual(parseBackup(envelope(valid)), valid);
  }
  const invalidUpdated = fixture();
  invalidUpdated.notes[0].updated = 'not-a-date';
  rejectsState(invalidUpdated, /备份内容不合法：notes/);
});

check('金额与预算拒绝字符串、NaN、Infinity、null、undefined 及越界数值', () => {
  const setters = [
    (s, v) => {
      s.expenses[0].amount = v;
    },
    (s, v) => {
      s.assets[0].amount = v;
    },
    (s, v) => {
      s.settings.monthlyBudget = v;
    },
  ];
  for (const set of setters) {
    for (const value of [
      '100',
      '非数字',
      NaN,
      Infinity,
      -Infinity,
      null,
      undefined,
      1e12 + 1,
      -1e12 - 1,
    ]) {
      const s = fixture();
      set(s, value);
      // JSON represents non-finite numbers as null; both representations fail.
      rejectsState(s);
    }
  }
});

check('支出必须大于零，负债允许为负，预算允许为零且拒绝负数', () => {
  for (const amount of [-1, 0, -0]) {
    const s = fixture();
    s.expenses[0].amount = amount;
    rejectsState(s, /备份内容不合法：expenses/);
  }
  const s = fixture();
  s.settings.monthlyBudget = -1;
  rejectsState(s, /备份格式或版本不正确/);
  s.settings.monthlyBudget = 0;
  for (const amount of [-1e12, -1, 0, 1e12]) {
    s.assets[0].amount = amount;
    assert.deepEqual(parseBackup(envelope(s)), s);
  }
  s.expenses[0].amount = 1e12;
  s.settings.monthlyBudget = 1e12;
  assert.deepEqual(validateState(s), s);
});

check('摊销天数要求 1 至 36500 整数，不接受缺值或非有限值', () => {
  for (const days of [0, -1, 1.5, 36501, '3', NaN, Infinity, null, undefined]) {
    const s = fixture();
    s.expenses[0].days = days;
    rejectsState(s, /备份内容不合法：expenses/);
  }
  for (const days of [1, 36500]) {
    const s = fixture();
    s.expenses[0].days = days;
    assert.deepEqual(parseBackup(envelope(s)), s);
  }
});

check('计时器 null 时间戳合法，undefined、负数与非有限值非法', () => {
  const s = fixture();
  for (const endAt of [null, 0, 8.64e15]) {
    s.timer.endAt = endAt;
    assert.deepEqual(parseBackup(envelope(s)), s);
  }
  for (const endAt of [
    undefined,
    -1,
    8.64e15 + 1,
    NaN,
    Infinity,
    '1709251200000',
  ]) {
    s.timer.endAt = endAt;
    assert.throws(() => validateState(s), /计时器数据不合法/);
    if (typeof endAt === 'number' && !Number.isFinite(endAt)) {
      // JSON converts NaN/Infinity to the explicitly valid null (paused timer).
      assert.equal(parseBackup(JSON.stringify(s)).timer.endAt, null);
      assert.equal(parseBackup(envelope(s)).timer.endAt, null);
    } else {
      assert.throws(() => parseBackup(JSON.stringify(s)), /计时器数据不合法/);
      assert.throws(() => parseBackup(envelope(s)), /计时器数据不合法/);
    }
  }
  for (const [key, value] of [
    ['duration', 59],
    ['duration', 10801],
    ['remaining', -1],
    ['remaining', 1501],
    ['duration', NaN],
    ['remaining', Infinity],
  ]) {
    const invalid = fixture();
    invalid.timer[key] = value;
    rejectsState(invalid, /计时器数据不合法/);
  }
});

check('习惯日期数组上限与专注秒数的零值、负值和类型边界', () => {
  const s = fixture();
  s.habits[0].days = Array(50000).fill('2024-03-01');
  assert.equal(validateState(s).habits[0].days.length, 50000);
  s.habits[0].days.push('2024-03-01');
  rejectsState(s, /备份内容不合法：habits/);
  for (const seconds of [-1, NaN, Infinity, '60', null, undefined]) {
    const invalid = fixture();
    invalid.sessions[0].seconds = seconds;
    rejectsState(invalid, /备份内容不合法：sessions/);
  }
  const zero = fixture();
  zero.sessions[0].seconds = 0;
  assert.deepEqual(parseBackup(envelope(zero)), zero);
});

check('合法全量状态及空白状态经原始和导出信封格式往返深度相等', () => {
  for (const s of [createState(), fixture()]) {
    const before = structuredClone(s);
    assert.strictEqual(validateState(s), s);
    assert.deepEqual(parseBackup(JSON.stringify(s)), before);
    assert.deepEqual(parseBackup(envelope(s)), before);
    assert.deepEqual(s, before);
    const restored = parseBackup(envelope(s));
    restored.settings.name = '测试朋友-B';
    assert.notEqual(s.settings.name, restored.settings.name);
  }
});

check('未知状态字段全部保留；导出信封元数据不混入业务状态', () => {
  const s = fixture();
  s.extension = { source: '测试扩展-A', payload: [1, null, { flag: true }] };
  s.settings.extension = '测试设置扩展';
  s.timer.extension = { keep: true };
  for (const key of lists) s[key][0].extension = { keep: ['测试记录扩展'] };
  const before = structuredClone(s);
  assert.strictEqual(validateState(s), s);
  for (const raw of [JSON.stringify(s), envelope(s)]) {
    const restored = parseBackup(raw);
    assert.deepEqual(restored, before);
    assert.deepEqual(parseBackup(envelope(restored)), before);
    assert.equal(Object.hasOwn(restored, 'exportedAt'), false);
    assert.equal(Object.hasOwn(restored, 'app'), false);
  }
  assert.deepEqual(s, before);
});

check('损坏信封、部分缺失与旧版不会返回半份状态，原对象保持不变', () => {
  for (const mutate of [
    (s) => {
      s.version = 0;
    },
    (s) => {
      delete s.notes;
    },
    (s) => {
      delete s.settings.monthlyBudget;
    },
    (s) => {
      delete s.tasks[0].title;
    },
  ]) {
    const s = fixture();
    mutate(s);
    const before = structuredClone(s);
    rejectsState(s);
    assert.deepEqual(s, before);
  }
  for (const value of [
    { app: 'life-os' },
    { app: 'life-os', data: null },
    { app: 'other-app', data: fixture() },
  ]) {
    assert.throws(() => parseBackup(JSON.stringify(value)));
  }
  // README promises validation before replacement, not migration of SELF OS.
  // Storage replacement and before-import snapshots belong to the UI, not this unit.
});

check('备份文本 20 MB 边界：等于限制可解析，超过限制先报错', () => {
  const raw = JSON.stringify(createState());
  const atLimit = raw + ' '.repeat(20_000_000 - raw.length);
  assert.deepEqual(parseBackup(atLimit), createState());
  assert.throws(() => parseBackup(atLimit + ' '), /备份超过 20 MB 限制/);
});

for (const [name, end, expected] of [
  [
    '跨月',
    new Date(2024, 3, 1, 12),
    ['2024-03-30', '2024-03-31', '2024-04-01'],
  ],
  [
    '跨年',
    new Date(2025, 0, 1, 12),
    ['2024-12-30', '2024-12-31', '2025-01-01'],
  ],
  [
    '闰年二月',
    new Date(2024, 2, 1, 12),
    ['2024-02-28', '2024-02-29', '2024-03-01'],
  ],
  [
    '非闰年二月',
    new Date(2023, 2, 1, 12),
    ['2023-02-27', '2023-02-28', '2023-03-01'],
  ],
  [
    '月末',
    new Date(2024, 3, 30, 23, 59, 59),
    ['2024-04-28', '2024-04-29', '2024-04-30'],
  ],
]) {
  check(`dateKey / dayRange：${name}且不修改传入 Date`, () => {
    const before = end.getTime();
    assert.equal(dateKey(end), expected.at(-1));
    assert.deepEqual(dayRange(3, end), expected);
    assert.deepEqual(dayRange(1, end), [expected.at(-1)]);
    assert.deepEqual(dayRange(0, end), []);
    assert.equal(end.getTime(), before);
  });
}

for (const [tz, expected] of [
  ['UTC', '2024-02-29'],
  ['Asia/Shanghai', '2024-03-01'],
  ['America/New_York', '2024-02-29'],
]) {
  check(`固定时区 ${tz}：同一瞬间取当地日期，夏令时前后保持日历连续`, () => {
    // Isolated processes avoid mutating the runner's TZ or relying on host TZ.
    const source = `
      import assert from 'node:assert/strict';
      import { dateKey, dayRange } from ${JSON.stringify(new URL('../src/model.mjs', import.meta.url).href)};
      assert.equal(dateKey(new Date('2024-02-29T23:30:00.000Z')), ${JSON.stringify(expected)});
      assert.deepEqual(dayRange(3, new Date(2024, 2, 11, 12)), ['2024-03-09', '2024-03-10', '2024-03-11']);
      assert.deepEqual(dayRange(3, new Date(2024, 10, 4, 12)), ['2024-11-02', '2024-11-03', '2024-11-04']);
    `;
    const child = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', source],
      {
        env: { ...process.env, TZ: tz },
        encoding: 'utf8',
        timeout: 15000,
      },
    );
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr || child.stdout);
  });
}

check('日均成本包含未记录日期的零成本，同一天多笔相加', () => {
  const s = createState();
  s.expenses = [
    expense({ amount: 60 }),
    expense({ id: 'test-expense-B', amount: 30 }),
  ];
  const before = structuredClone(s);
  const f = finance(s, new Date(2024, 2, 6, 12));
  assert.equal(f.monthCash, 90);
  assert.equal(f.todayCost, 0);
  assert.equal(f.average, 15);
  assert.deepEqual(s, before);
});

check('大件购买日含当天，周期末日计费，次日停止', () => {
  const e = expense({ amount: 300, days: 3 });
  const s = createState();
  s.expenses = [e];
  for (const [day, expected] of [
    ['2024-02-29', 0],
    ['2024-03-01', 100],
    ['2024-03-03', 100],
    ['2024-03-04', 0],
  ]) {
    assert.equal(expenseDaily(e, day), expected);
  }
  assert.equal(finance(s, new Date(2024, 2, 1, 12)).todayCost, 100);
  assert.equal(finance(s, new Date(2024, 2, 3, 12)).average, 100);
  const after = finance(s, new Date(2024, 2, 4, 12));
  assert.equal(after.todayCost, 0);
  assert.equal(after.average, 75);
});

check('跨月及闰日大件进入本月成本，不重复计入本月现金支出', () => {
  const s = createState();
  s.expenses = [expense({ date: '2024-02-28', amount: 400, days: 4 })];
  const f = finance(s, new Date(2024, 2, 2, 12));
  assert.equal(f.monthCash, 0);
  assert.equal(f.todayCost, 100);
  assert.equal(f.average, 100);
  const after = finance(s, new Date(2024, 2, 3, 12));
  assert.equal(after.todayCost, 0);
  assert.equal(after.average, 200 / 3);
});

check('跨年大件和新年当天日常消费分别按成本及付款月份统计', () => {
  const s = createState();
  s.expenses = [
    expense({ date: '2023-12-31', amount: 90, days: 3 }),
    expense({ id: 'test-expense-B', amount: 20, date: '2024-01-01' }),
  ];
  const f = finance(s, new Date(2024, 0, 1, 12));
  assert.equal(f.monthCash, 20);
  assert.equal(f.todayCost, 50);
  assert.equal(f.average, 50);
});

check('月末最多取近 30 天而非 31 天，现金支出仍按整月', () => {
  const s = createState();
  s.expenses = [
    expense({ amount: 310 }),
    expense({ id: 'test-expense-B', date: '2024-03-31', amount: 60 }),
  ];
  const f = finance(s, new Date(2024, 2, 31, 12));
  assert.equal(f.monthCash, 370);
  assert.equal(f.todayCost, 60);
  assert.equal(f.average, 2);
});

check('无支出或当前窗口成本为零时自由天数为 null 而非 Infinity', () => {
  const s = createState();
  s.assets = [
    { id: 'test-asset-A', name: '测试资产-A', amount: 1000, stable: true },
  ];
  assert.deepEqual(finance(s, new Date(2024, 2, 6, 12)), {
    monthCash: 0,
    todayCost: 0,
    average: 0,
    stable: 1000,
    total: 1000,
    freedom: null,
  });
  s.expenses = [expense({ date: '2024-02-01' })];
  const f = finance(s, new Date(2024, 2, 6, 12));
  assert.equal(f.average, 0);
  assert.equal(f.freedom, null);
});

check('稳定资产净额为负时保留负债，只有自由天数截断至零', () => {
  const s = createState();
  s.expenses = [expense()];
  s.assets = [
    { id: 'test-asset-A', name: '测试资产-A', amount: 20, stable: true },
    { id: 'test-asset-B', name: '测试负债-B', amount: -50, stable: true },
    { id: 'test-asset-C', name: '测试其他资产-C', amount: 1000, stable: false },
  ];
  const f = finance(s, new Date(2024, 2, 1, 12));
  assert.equal(f.stable, -30);
  assert.equal(f.total, 970);
  assert.equal(f.freedom, 0);
});

check('自由天数向下取整，非稳定资产不计入自由储备', () => {
  const s = createState();
  s.expenses = [expense({ amount: 3 })];
  s.assets = [
    { id: 'test-asset-A', name: '测试资产-A', amount: 10, stable: true },
    { id: 'test-asset-B', name: '测试其他资产-B', amount: 999, stable: false },
  ];
  const f = finance(s, new Date(2024, 2, 1, 12));
  assert.equal(f.average, 3);
  assert.equal(f.stable, 10);
  assert.equal(f.total, 1009);
  assert.equal(f.freedom, 3);
});

// 已知缺陷（见 docs/findings-b.md）：十进制金额恰好整除时会少算一天。
test('自由天数：0.30 元资产 / 0.10 元日成本应恰为 3 天（回归 B-001）', () => {
  const s = createState();
  s.expenses = [expense({ amount: 0.1 })];
  s.assets = [
    { id: 'test-asset-A', name: '测试资产-A', amount: 0.3, stable: true },
  ];
  assert.equal(finance(s, new Date(2024, 2, 1, 12)).freedom, 3);
});

check('未来支出不计今日及日均成本，同月未来付款仍按付款月份汇总', () => {
  const s = createState();
  s.expenses = [
    expense({ date: '2024-03-20', amount: 300, days: 3 }),
    expense({ id: 'test-expense-B', date: '2024-04-01', amount: 900 }),
  ];
  const f = finance(s, new Date(2024, 2, 6, 12));
  // README: cash is grouped by payment month, not restricted to month-to-date.
  assert.equal(f.monthCash, 300);
  assert.equal(f.todayCost, 0);
  assert.equal(f.average, 0);
  assert.equal(f.freedom, null);
});

for (const [name, days, today, expected] of [
  [
    '连续打卡',
    ['2024-03-01', '2024-03-02', '2024-03-03'],
    new Date(2024, 2, 3, 12),
    3,
  ],
  [
    '中断只算最近一段',
    ['2024-03-01', '2024-03-03', '2024-03-04'],
    new Date(2024, 2, 4, 12),
    2,
  ],
  [
    '今天未打卡保留昨天连续',
    ['2024-03-01', '2024-03-02'],
    new Date(2024, 2, 3, 12),
    2,
  ],
  ['昨天也未打卡归零', ['2024-03-01'], new Date(2024, 2, 3, 12), 0],
  [
    '跨月含闰日连续',
    ['2024-02-28', '2024-02-29', '2024-03-01'],
    new Date(2024, 2, 1, 12),
    3,
  ],
  ['跨年连续', ['2023-12-31', '2024-01-01'], new Date(2024, 0, 1, 12), 2],
  [
    '重复乱序不增加连续天数',
    ['2024-03-03', '2024-03-01', '2024-03-02', '2024-03-02', '2024-03-03'],
    new Date(2024, 2, 3, 12),
    3,
  ],
  ['空记录归零', [], new Date(2024, 2, 3, 12), 0],
  [
    '未来记录不增加今天连续天数',
    ['2024-03-03', '2024-03-04'],
    new Date(2024, 2, 3, 12),
    1,
  ],
]) {
  check(`habitStreak：${name}且不修改输入`, () => {
    const habit = { id: 'test-habit-A', name: '测试习惯-A', days };
    const before = structuredClone(habit);
    const time = today.getTime();
    assert.equal(habitStreak(habit, today), expected);
    assert.deepEqual(habit, before);
    assert.equal(today.getTime(), time);
  });
}
