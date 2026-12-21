import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANALYTICS_TABS,
  METRICS,
  attendanceCounts,
  bucketize,
  delta,
  netCashFlow,
  parseDrillFilter,
  pct,
  pickGranularity,
  previousRange,
  rangeToUtc,
  reduceRows,
  resolveRange,
  roomAvailableMinutes,
  minutesBetween,
  tabAccess,
  type AnalyticsRow,
} from './analytics-core.ts';

const rangeOf = (r: ReturnType<typeof resolveRange>) => (r.ok ? r.data.range : null);

test('resolveRange: shu oy, o\'tgan oy, chorak, 7 kun', () => {
  const t = '2026-12-19';
  assert.deepEqual(rangeOf(resolveRange({ preset: 'month' }, t)), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(rangeOf(resolveRange({ preset: 'last_month' }, t)), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(rangeOf(resolveRange({ preset: 'quarter' }, t)), { from: '2026-10-01', to: '2026-12-31' });
  assert.deepEqual(rangeOf(resolveRange({ preset: '7d' }, t)), { from: '2026-12-13', to: '2026-12-19' });
  assert.deepEqual(rangeOf(resolveRange({ preset: 'today' }, t)), { from: t, to: t });
  // yanvarda o'tgan oy — oldingi yil dekabri
  assert.deepEqual(rangeOf(resolveRange({ preset: 'last_month' }, '2026-01-10')), { from: '2025-12-01', to: '2025-12-31' });
});

test('resolveRange: maxsus oraliq tekshiruvi', () => {
  const t = '2026-12-19';
  assert.equal(resolveRange({ preset: 'custom', from: '2026-12-01' }, t).ok, false);
  assert.equal(resolveRange({ preset: 'custom', from: '2026-13-01', to: '2026-12-01' }, t).ok, false);
  assert.equal(resolveRange({ preset: 'custom', from: '2026-12-10', to: '2026-12-01' }, t).ok, false);
  assert.equal(resolveRange({ preset: 'custom', from: '2024-01-01', to: '2026-12-01' }, t).ok, false);
  assert.equal(resolveRange({ preset: 'zzz' }, t).ok, false);
  assert.equal(resolveRange({ preset: 'custom', from: '2026-01-01', to: '2026-12-31' }, t).ok, true);
});

test('previousRange: teng uzunlikdagi oldingi davr', () => {
  assert.deepEqual(previousRange({ from: '2026-12-01', to: '2026-12-19' }), { from: '2026-11-12', to: '2026-11-30' });
  assert.deepEqual(previousRange({ from: '2026-12-19', to: '2026-12-19' }), { from: '2026-12-18', to: '2026-12-18' });
});

test('rangeToUtc: Toshkent chegarasi (00:00 UTC+5)', () => {
  const { start, end } = rangeToUtc({ from: '2026-12-19', to: '2026-12-19' });
  assert.equal(start.toISOString(), '2026-12-18T19:00:00.000Z');
  assert.equal(end.toISOString(), '2026-12-19T19:00:00.000Z');
  // 23:59 Toshkent — shu kunda, 00:00 — ertasi kunda
  const late = new Date('2026-12-19T18:59:00Z');
  const next = new Date('2026-12-19T19:00:00Z');
  assert.ok(late >= start && late < end);
  assert.ok(!(next < end));
});

test('pct va delta: maxraj 0 → null', () => {
  assert.equal(pct(1, 0), null);
  assert.equal(pct(1, 3), 33.3);
  assert.equal(delta(null, 5), null);
  assert.equal(delta(5, null), null);
  assert.deepEqual(delta(5, 0), { abs: 5, pct: null });
  assert.deepEqual(delta(150, 100), { abs: 50, pct: 50 });
  assert.deepEqual(delta(50, 100), { abs: -50, pct: -50 });
});

test('attendanceCounts: uzrli kelmagan hisobga kirmaydi', () => {
  assert.deepEqual(attendanceCounts('PRESENT', false), { num: 1, den: 1 });
  assert.deepEqual(attendanceCounts('LATE', false), { num: 1, den: 1 });
  assert.deepEqual(attendanceCounts('ABSENT', false), { num: 0, den: 1 });
  assert.deepEqual(attendanceCounts('ABSENT', true), { num: 0, den: 0 });
});

test('reduceRows: KPI qatorlardan hisoblanadi', () => {
  const rows: AnalyticsRow[] = [
    { id: '1', title: 'a', amount: 100, num: 1, den: 1, value: 8 },
    { id: '2', title: 'b', amount: -30, num: 0, den: 1, value: 6 },
    { id: '3', title: 'c', amount: 0, num: 0, den: 0 },
  ];
  assert.equal(reduceRows('count', rows).value, 3);
  assert.equal(reduceRows('sum', rows).value, 70);
  assert.equal(reduceRows('ratio', rows).value, 50);
  assert.equal(reduceRows('avg', rows).value, 7);
  assert.equal(reduceRows('ratio', []).value, null);
  assert.equal(reduceRows('avg', []).value, null);
  assert.equal(reduceRows('count', []).value, 0);
});

test('netCashFlow formulasi', () => {
  assert.equal(netCashFlow({ payments: 1000, otherIncome: 200, refunds: 50, expenses: 100, payroll: 300 }), 750);
});

test('bucketize: yig\'indi qatorlar yig\'indisiga teng', () => {
  const rows: AnalyticsRow[] = [
    { id: '1', title: '', date: '2026-12-01', amount: 10 },
    { id: '2', title: '', date: '2026-12-01', amount: 5 },
    { id: '3', title: '', date: '2026-12-09', amount: 7 },
    { id: '4', title: '', date: null, amount: 99 },
  ];
  const day = bucketize(rows, 'day');
  assert.deepEqual(day.map((p) => [p.key, p.amount]), [['2026-12-01', 15], ['2026-12-09', 7]]);
  const week = bucketize(rows, 'week');
  assert.deepEqual(week.map((p) => p.key), ['2026-11-30', '2026-12-07']);
  assert.equal(bucketize(rows, 'month')[0].amount, 22);
  assert.equal(pickGranularity(10), 'day');
  assert.equal(pickGranularity(60), 'week');
  assert.equal(pickGranularity(300), 'month');
});

test('xona bandligi formulasi', () => {
  // 2 xona, dushanba–shanba 6 kun
  assert.equal(roomAvailableMinutes(2, { from: '2026-12-14', to: '2026-12-20' }), 2 * 6 * 720);
  assert.equal(minutesBetween('09:00', '10:30'), 90);
  assert.equal(minutesBetween('10:00', '09:00'), 0);
});

test('tabAccess: rol va huquqlar', () => {
  const all = () => true;
  assert.deepEqual(tabAccess('ADMIN', all), [...ANALYTICS_TABS]);
  assert.deepEqual(tabAccess('TEACHER', all), []);
  assert.deepEqual(tabAccess('STUDENT', all), []);
  const onlyFinance = (s: string, a: string) => s === 'finance' && a === 'view';
  assert.deepEqual(tabAccess('ACCOUNTANT', onlyFinance), ['finance']);
  const leads = (s: string) => s === 'leads';
  assert.deepEqual(tabAccess('MARKETER', leads), ['sales']);
  assert.deepEqual(tabAccess('RECEPTION', () => false), []);
});

test('metrikalar reyestri: kalitlar yagona, ta\'rif bor, har tabda metrika bor', () => {
  const keys = METRICS.map((m) => m.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const m of METRICS) assert.ok(m.definition.length > 20, m.key);
  for (const t of ANALYTICS_TABS) assert.ok(METRICS.some((m) => m.tab === t), t);
});

test('parseDrillFilter', () => {
  assert.deepEqual(parseDrillFilter(null, null), { ok: true, data: null });
  assert.equal(parseDrillFilter('source', null).ok, false);
  assert.equal(parseDrillFilter('so urce', 'x').ok, false);
  assert.deepEqual(parseDrillFilter('source', 'abc'), { ok: true, data: { dim: 'source', value: 'abc' } });
});
