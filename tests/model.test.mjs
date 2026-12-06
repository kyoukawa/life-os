import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import {
  dateKey,
  dayRange,
  createState,
  finance,
  expenseDaily,
  parseBackup,
  validateState,
  habitStreak,
} from '../src/model.mjs';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const expense = (overrides = {}) => ({
  id: 'e',
  title: '电脑',
  amount: 3650,
  category: '购物',
  date: '2026-12-01',
  days: 365,
  ...overrides,
});
test('本地日期与跨月日期序列', () => {
  assert.equal(dateKey(new Date(2026, 11, 6)), '2026-12-06');
  assert.deepEqual(dayRange(3, new Date(2027, 0, 1)), [
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
  ]);
});
test('大件从购买日开始摊销，周期结束后不再计费', () => {
  const e = expense({ amount: 300, days: 3 });
  assert.equal(expenseDaily(e, '2026-11-30'), 0);
  assert.equal(expenseDaily(e, '2026-12-01'), 100);
  assert.equal(expenseDaily(e, '2026-12-03'), 100);
  assert.equal(expenseDaily(e, '2026-12-04'), 0);
});
test('自由天数：稳定资产净额除以日均生活成本，负债扣除', () => {
  const s = createState();
  s.expenses = [expense({ amount: 600, days: 6 })];
  s.assets = [
    { id: 'a', name: '储蓄', amount: 12000, stable: true },
    { id: 'b', name: '负债', amount: -2000, stable: true },
    { id: 'c', name: '股票', amount: 5000, stable: false },
  ];
  const f = finance(s, new Date(2026, 11, 6));
  assert.equal(f.monthCash, 600);
  assert.equal(f.average, 100);
  assert.equal(f.stable, 10000);
  assert.equal(f.freedom, 100);
  assert.equal(f.total, 15000);
});
test('上月购买的大件仍进入本月成本，但不计本月现金支出', () => {
  const s = createState();
  s.expenses = [expense({ date: '2026-11-30', amount: 310, days: 31 })];
  const f = finance(s, new Date(2026, 11, 6));
  assert.equal(f.monthCash, 0);
  assert.equal(f.todayCost, 10);
  assert.equal(f.average, 10);
});
test('未记账日期进入分母，零成本不声称无限自由', () => {
  const s = createState();
  assert.equal(finance(s).freedom, null);
  s.expenses = [expense({ amount: 60, days: 1 })];
  assert.equal(finance(s, new Date(2026, 11, 6)).average, 10);
});
test('未来账单不计今日成本', () => {
  assert.equal(expenseDaily(expense({ date: '2027-01-01' }), '2026-12-06'), 0);
});
test('演示与空白状态均可通过备份校验', () => {
  assert.equal(validateState(createState(true)).version, 1);
  assert.equal(
    parseBackup(JSON.stringify({ app: 'life-os', data: createState() }))
      .version,
    1,
  );
});
test('拒绝畸形备份、非法日期、超大计时、重复 ID 和负支出', () => {
  for (const mutate of [
    (s) => (s.version = 2),
    (s) => (s.tasks = 'bad'),
    (s) => (s.expenses = [expense({ amount: -1 })]),
    (s) => (s.expenses = [expense({ date: '2026-02-30' })]),
    (s) => (s.expenses = [expense({ days: 0 })]),
    (s) => (s.expenses = [expense(), expense()]),
    (s) => (s.timer.remaining = 99999),
    (s) =>
      (s.notes = [
        {
          id: 'n',
          title: '标题',
          body: { evil: true },
          kind: '想法',
          updated: new Date().toISOString(),
        },
      ]),
  ]) {
    const s = createState();
    mutate(s);
    assert.throws(() => validateState(s));
  }
  assert.throws(() => parseBackup('<html>'));
});
test('运行中的计时器 Unix 毫秒时间戳可以保存恢复', () => {
  const s = createState();
  s.timer.endAt = Date.now() + 1500000;
  assert.equal(parseBackup(JSON.stringify(s)).timer.endAt, s.timer.endAt);
});
test('连续打卡：今天未打卡仍保留截至昨天的连续记录', () => {
  const today = new Date(2026, 11, 6);
  assert.equal(habitStreak({ days: ['2026-12-04', '2026-12-05'] }, today), 2);
  assert.equal(
    habitStreak({ days: ['2026-12-04', '2026-12-05', '2026-12-06'] }, today),
    3,
  );
  assert.equal(habitStreak({ days: ['2026-12-04'] }, today), 0);
});
