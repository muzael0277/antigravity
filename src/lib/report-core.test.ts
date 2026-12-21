import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ROWS,
  REPORTS,
  REPORT_BY_KEY,
  capRows,
  formatCell,
  isReportKey,
  monthOfRange,
  parseReportFilters,
  roleHasReports,
  safeFileName,
  toSheetRows,
  visibleReports,
} from './report-core.ts';

const get = (o: Record<string, string>) => (n: string) => o[n] ?? null;
const def = (k: string) => REPORT_BY_KEY.get(k)!;

test("24 ta hisobot, kalitlar noyob, har birida huquq va filtr bor", () => {
  assert.equal(REPORTS.length, 24);
  assert.equal(new Set(REPORTS.map((r) => r.key)).size, 24);
  for (const r of REPORTS) {
    assert.ok(r.label && r.description, r.key);
    assert.equal(r.perm.length, 2, r.key);
  }
  assert.ok(isReportKey('payments'));
  assert.ok(!isReportKey('meta'));
  assert.ok(!isReportKey(5));
});

test('visibleReports: faqat ruxsat berilgan bo\'limlar', () => {
  const only = visibleReports((s, a) => s === 'finance' && a === 'view').map((r) => r.key);
  assert.deepEqual(only.sort(), ['charges', 'discounts', 'expenses', 'payments', 'refunds'].sort());
  assert.equal(visibleReports(() => false).length, 0);
  assert.equal(visibleReports(() => true).length, 24);
});

test("oyliklar, qarz yoshi, xabarlar va faollik o'z huquqida", () => {
  assert.deepEqual(def('salaries').perm, ['salaries', 'view']);
  assert.deepEqual(def('debt-aging').perm, ['debtors', 'view']);
  assert.deepEqual(def('login-history').perm, ['audit', 'view']);
  assert.deepEqual(def('sms-history').perm, ['messages', 'view']);
});

test("parseReportFilters: davr va qo'llanadigan filtrlar", () => {
  const r = parseReportFilters(def('attendance'), get({ preset: 'custom', from: '2026-12-01', to: '2026-12-10', groupId: 'g1', teacherId: 't_1', managerId: 'm1' }), '2026-12-21');
  assert.ok(r.ok);
  if (r.ok) {
    assert.deepEqual(r.data.range, { from: '2026-12-01', to: '2026-12-10' });
    assert.equal(r.data.groupId, 'g1');
    assert.equal(r.data.teacherId, 't_1');
    assert.equal(r.data.managerId, null, "davomat menejer filtrini qo'llamaydi");
  }
});

test("parseReportFilters: noto'g'ri davr va id rad etiladi", () => {
  assert.equal(parseReportFilters(def('payments'), get({ preset: 'zzz' }), '2026-12-21').ok, false);
  assert.equal(parseReportFilters(def('payments'), get({ preset: 'custom', from: '2026-12-10', to: '2026-12-01' }), '2026-12-21').ok, false);
  const bad = parseReportFilters(def('payments'), get({ branchId: "x'; --" }), '2026-12-21');
  assert.equal(bad.ok, false);
  // qo'llanmaydigan filtrdagi yaroqsiz id e'tiborsiz qoldiriladi
  assert.ok(parseReportFilters(def('payments'), get({ teacherId: '???' }), '2026-12-21').ok);
});

test('capRows: chegaradan oshsa kesiladi va belgilanadi', () => {
  const rows = Array.from({ length: MAX_ROWS + 3 }, (_, i) => i);
  const c = capRows(rows);
  assert.equal(c.rows.length, MAX_ROWS);
  assert.equal(c.total, MAX_ROWS + 3);
  assert.ok(c.truncated);
  assert.ok(!capRows([1, 2]).truncated);
});

test('formatCell va toSheetRows', () => {
  assert.equal(formatCell('money', 1250000), "1 250 000 so'm");
  assert.equal(formatCell('percent', 33.3), '33.3%');
  assert.equal(formatCell('text', null), '—');
  assert.equal(formatCell('int', 7), '7');
  const rows = toSheetRows([{ key: 'a', label: 'Ism', type: 'text' }, { key: 'b', label: 'Summa', type: 'money' }], [{ a: 'Ali', b: 5 }, { a: 'Vali', b: null }]);
  assert.deepEqual(rows, [{ Ism: 'Ali', Summa: 5 }, { Ism: 'Vali', Summa: null }]);
});

test('safeFileName va monthOfRange', () => {
  assert.equal(safeFileName("To'lovlar", { from: '2026-12-01', to: '2026-12-31' }), 'to_lovlar_2026-12-01_2026-12-31.xlsx');
  assert.equal(safeFileName('Қ', null), 'hisobot.xlsx');
  assert.equal(monthOfRange({ from: '2026-12-01', to: '2026-12-31' }), '2026-12');
});

test('roleHasReports: faqat xodim rollari', () => {
  for (const r of ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT']) assert.ok(roleHasReports(r), r);
  for (const r of ['TEACHER', 'STUDENT', 'PARENT']) assert.ok(!roleHasReports(r), r);
});
