import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accrueGroup,
  archivedValidTo,
  canManageSalaries,
  canOpenPayroll,
  canViewAllPayroll,
  checkSalaryPayment,
  computeStaffPayroll,
  isStaffRole,
  lastDayOfMonth,
  monthLabel,
  parseRateInput,
  pickFixedRate,
  pickGroupRate,
  rangeSummary,
  rateActiveInMonth,
  rateSummary,
  remainderOf,
  sameRateTerms,
  scopeLevel,
  shiftMonth,
  sizeMatches,
  type RateLike,
} from './salary.ts';

let seq = 0;
function rate(p: Partial<RateLike> & { type: string }): RateLike {
  seq += 1;
  return {
    id: `r${String(seq).padStart(3, '0')}`,
    amount: 0,
    percent: null,
    groupId: null,
    courseId: null,
    minStudents: null,
    maxStudents: null,
    validFrom: '2026-01',
    validTo: null,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)),
    ...p,
  };
}

const G1 = { groupId: 'g1', courseId: 'c1' };

test('oy yordamchilari', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(monthLabel('2026-12'), 'Dekabr 2026');
  assert.equal(monthLabel('2026-09'), 'Sentabr 2026');
  assert.equal(monthLabel('xato'), 'xato');
  assert.equal(lastDayOfMonth('2024-02'), '2024-02-29');
  assert.equal(lastDayOfMonth('2026-12'), '2026-12-31');
});

test('rollar', () => {
  for (const r of ['ADMIN', 'MANAGER', 'ACCOUNTANT']) {
    assert.ok(canManageSalaries(r));
    assert.ok(canViewAllPayroll(r));
    assert.ok(canOpenPayroll(r));
  }
  assert.ok(!canManageSalaries('RECEPTION'));
  assert.ok(canViewAllPayroll('RECEPTION'));
  assert.ok(!canManageSalaries('TEACHER'));
  assert.ok(!canViewAllPayroll('TEACHER'));
  assert.ok(canOpenPayroll('TEACHER'));
  for (const r of ['MARKETER', 'STUDENT', 'PARENT']) {
    assert.ok(!canOpenPayroll(r));
    assert.ok(!canManageSalaries(r));
  }
  assert.ok(isStaffRole('TEACHER'));
  assert.ok(isStaffRole('MARKETER'));
  assert.ok(!isStaffRole('STUDENT'));
  assert.ok(!isStaffRole('PARENT'));
});

test('amal qilish oralig\'i va guruh hajmi', () => {
  const r = rate({ type: 'PER_STUDENT', validFrom: '2026-03', validTo: '2026-05' });
  assert.ok(!rateActiveInMonth(r, '2026-02'));
  assert.ok(rateActiveInMonth(r, '2026-03'));
  assert.ok(rateActiveInMonth(r, '2026-05'));
  assert.ok(!rateActiveInMonth(r, '2026-06'));
  assert.ok(rateActiveInMonth({ validFrom: '2026-03', validTo: null }, '2030-01'));

  assert.ok(sizeMatches({ minStudents: null, maxStudents: null }, 0));
  assert.ok(sizeMatches({ minStudents: 5, maxStudents: 10 }, 5));
  assert.ok(sizeMatches({ minStudents: 5, maxStudents: 10 }, 10));
  assert.ok(!sizeMatches({ minStudents: 5, maxStudents: 10 }, 4));
  assert.ok(!sizeMatches({ minStudents: 5, maxStudents: 10 }, 11));
  assert.ok(sizeMatches({ minStudents: 11, maxStudents: null }, 50));
  assert.ok(!sizeMatches({ minStudents: null, maxStudents: 4 }, 5));
});

test('doira darajasi', () => {
  const g = { id: 'g1', courseId: 'c1' };
  assert.equal(scopeLevel({ groupId: null, courseId: null }, g), 1);
  assert.equal(scopeLevel({ groupId: null, courseId: 'c1' }, g), 2);
  assert.equal(scopeLevel({ groupId: null, courseId: 'c2' }, g), 0);
  assert.equal(scopeLevel({ groupId: 'g1', courseId: null }, g), 3);
  assert.equal(scopeLevel({ groupId: 'g2', courseId: null }, g), 0);
});

test('stavka tanlash: guruh > kurs > umumiy', () => {
  const general = rate({ type: 'PER_STUDENT', amount: 10_000 });
  const course = rate({ type: 'PER_STUDENT', amount: 20_000, courseId: 'c1' });
  const group = rate({ type: 'REVENUE_PERCENT', percent: 40, groupId: 'g1' });
  const otherGroup = rate({ type: 'PER_STUDENT', amount: 99_000, groupId: 'g2' });
  const ctx = { month: '2026-12', ...G1, studentCount: 8 };
  assert.equal(pickGroupRate([general, course, group, otherGroup], ctx)?.id, group.id);
  assert.equal(pickGroupRate([general, course, otherGroup], ctx)?.id, course.id);
  assert.equal(pickGroupRate([general, otherGroup], ctx)?.id, general.id);
  assert.equal(pickGroupRate([otherGroup], ctx), null);
  assert.equal(pickGroupRate([], ctx), null);
});

test('stavka tanlash: guruh hajmi oralig\'i', () => {
  const small = rate({ type: 'PER_STUDENT', amount: 30_000, minStudents: 1, maxStudents: 5 });
  const mid = rate({ type: 'PER_STUDENT', amount: 25_000, minStudents: 6, maxStudents: 10 });
  const big = rate({ type: 'PER_STUDENT', amount: 20_000, minStudents: 11 });
  const all = [small, mid, big];
  const pick = (n: number) => pickGroupRate(all, { month: '2026-12', ...G1, studentCount: n })?.id ?? null;
  assert.equal(pick(0), null); // hech biri mos emas
  assert.equal(pick(1), small.id);
  assert.equal(pick(5), small.id);
  assert.equal(pick(6), mid.id);
  assert.equal(pick(10), mid.id);
  assert.equal(pick(11), big.id);
  assert.equal(pick(40), big.id);

  // Oraliqli stavka bir xil doiradagi oraliqsizdan ustun
  const plain = rate({ type: 'PER_ATTENDANCE', amount: 5_000 });
  assert.equal(pickGroupRate([plain, mid], { month: '2026-12', ...G1, studentCount: 7 })?.id, mid.id);
  assert.equal(pickGroupRate([plain, mid], { month: '2026-12', ...G1, studentCount: 3 })?.id, plain.id);
  // Lekin aniqroq doira (kurs) oraliqli umumiydan ustun
  const courseRate = rate({ type: 'PER_STUDENT', amount: 1_000, courseId: 'c1' });
  assert.equal(pickGroupRate([mid, courseRate], { month: '2026-12', ...G1, studentCount: 7 })?.id, courseRate.id);
});

test('stavka tanlash: oy, eng kech validFrom va FIXED_MONTHLY e\'tiborsiz', () => {
  const old = rate({ type: 'PER_STUDENT', amount: 10_000, validFrom: '2026-01' });
  const newer = rate({ type: 'PER_STUDENT', amount: 15_000, validFrom: '2026-06' });
  const future = rate({ type: 'PER_STUDENT', amount: 50_000, validFrom: '2027-01' });
  const ended = rate({ type: 'PER_STUDENT', amount: 70_000, groupId: 'g1', validFrom: '2026-01', validTo: '2026-03' });
  const fixed = rate({ type: 'FIXED_MONTHLY', amount: 3_000_000, validFrom: '2026-12' });
  const list = [old, newer, future, ended, fixed];
  const pick = (m: string) => pickGroupRate(list, { month: m, ...G1, studentCount: 5 })?.id;
  assert.equal(pick('2026-02'), ended.id);
  assert.equal(pick('2026-04'), old.id);
  assert.equal(pick('2026-06'), newer.id);
  assert.equal(pick('2026-12'), newer.id);
  assert.equal(pick('2027-02'), future.id);

  // Bir xil validFrom: oxirgi yaratilgani
  const a = rate({ type: 'PER_STUDENT', amount: 1, validFrom: '2026-01' });
  const b = rate({ type: 'PER_STUDENT', amount: 2, validFrom: '2026-01' });
  assert.equal(pickGroupRate([a, b], { month: '2026-05', ...G1, studentCount: 1 })?.id, b.id);
  assert.equal(pickGroupRate([b, a], { month: '2026-05', ...G1, studentCount: 1 })?.id, b.id);
});

test('qat\'iy oylik tanlash', () => {
  const f1 = rate({ type: 'FIXED_MONTHLY', amount: 2_000_000, validFrom: '2026-01' });
  const f2 = rate({ type: 'FIXED_MONTHLY', amount: 2_500_000, validFrom: '2026-07', validTo: '2026-09' });
  const g = rate({ type: 'PER_STUDENT', amount: 10_000 });
  assert.equal(pickFixedRate([f1, f2, g], '2025-12'), null);
  assert.equal(pickFixedRate([f1, f2, g], '2026-03')?.id, f1.id);
  assert.equal(pickFixedRate([f1, f2, g], '2026-08')?.id, f2.id);
  assert.equal(pickFixedRate([f1, f2, g], '2026-10')?.id, f1.id);
  assert.equal(pickFixedRate([g], '2026-10'), null);
});

test('turlar bo\'yicha hisoblash va yaxlitlash', () => {
  const stats = { studentCount: 12, revenue: 4_850_000, attendanceMarks: 87 };
  assert.equal(accrueGroup({ type: 'PER_STUDENT', amount: 40_000, percent: null }, stats), 480_000);
  assert.equal(accrueGroup({ type: 'PER_ATTENDANCE', amount: 7_500, percent: null }, stats), 652_500);
  assert.equal(accrueGroup({ type: 'REVENUE_PERCENT', amount: 0, percent: 40 }, stats), 1_940_000);
  // Kasr foiz butun so'mga yaxlitlanadi
  assert.equal(accrueGroup({ type: 'REVENUE_PERCENT', amount: 0, percent: 33.33 }, { ...stats, revenue: 1_000_001 }), 333_300);
  assert.equal(accrueGroup({ type: 'REVENUE_PERCENT', amount: 0, percent: 12.5 }, { ...stats, revenue: 333 }), 42);
  // Manfiy tushum 0 deb olinadi
  assert.equal(accrueGroup({ type: 'REVENUE_PERCENT', amount: 0, percent: 50 }, { ...stats, revenue: -100_000 }), 0);
  // Bo'sh guruh / davomat yo'q
  assert.equal(accrueGroup({ type: 'PER_STUDENT', amount: 40_000, percent: null }, { ...stats, studentCount: 0 }), 0);
  assert.equal(accrueGroup({ type: 'PER_ATTENDANCE', amount: 7_500, percent: null }, { ...stats, attendanceMarks: 0 }), 0);
  // FIXED_MONTHLY guruh bo'yicha hisoblanmaydi
  assert.equal(accrueGroup({ type: 'FIXED_MONTHLY', amount: 1_000_000, percent: null }, stats), 0);
});

test('xodim oyligi: guruhlar + qat\'iy oylik', () => {
  const r1 = rate({ type: 'PER_STUDENT', amount: 50_000, courseId: 'c1' });
  const r2 = rate({ type: 'REVENUE_PERCENT', percent: 30, groupId: 'g2' });
  const fixed = rate({ type: 'FIXED_MONTHLY', amount: 1_000_000 });
  const res = computeStaffPayroll({
    month: '2026-12',
    rates: [r1, r2, fixed],
    groups: [
      { id: 'g1', name: 'A', courseId: 'c1', studentCount: 10, revenue: 3_000_000, attendanceMarks: 90 },
      { id: 'g2', name: 'B', courseId: 'c1', studentCount: 6, revenue: 2_000_000, attendanceMarks: 40 },
      { id: 'g3', name: 'C', courseId: 'c9', studentCount: 4, revenue: 900_000, attendanceMarks: 30 },
    ],
  });
  assert.equal(res.groups[0].rate?.id, r1.id);
  assert.equal(res.groups[0].sum, 500_000);
  assert.equal(res.groups[1].rate?.id, r2.id);
  assert.equal(res.groups[1].sum, 600_000);
  assert.equal(res.groups[2].rate, null);
  assert.equal(res.groups[2].sum, 0);
  assert.equal(res.groupsSum, 1_100_000);
  assert.equal(res.fixedRate?.id, fixed.id);
  assert.equal(res.fixedSum, 1_000_000);
  assert.equal(res.accrued, 2_100_000);

  const none = computeStaffPayroll({ month: '2026-12', rates: [], groups: [] });
  assert.equal(none.accrued, 0);
  assert.equal(none.fixedRate, null);
});

test('to\'lov: qoldiq va ortiqcha to\'lov', () => {
  assert.equal(remainderOf(1_000_000, 400_000), 600_000);
  assert.equal(remainderOf(1_000_000, 1_200_000), -200_000);
  assert.deepEqual(checkSalaryPayment(600_000, 400_000), { overpay: false, excess: 0 });
  assert.deepEqual(checkSalaryPayment(600_000, 600_000), { overpay: false, excess: 0 });
  assert.deepEqual(checkSalaryPayment(600_000, 700_000), { overpay: true, excess: 100_000 });
  assert.deepEqual(checkSalaryPayment(-200_000, 50_000), { overpay: true, excess: 50_000 });
  assert.deepEqual(checkSalaryPayment(0, 1), { overpay: true, excess: 1 });
});

test('matnlar', () => {
  assert.equal(rateSummary({ type: 'PER_STUDENT', amount: 50_000, percent: null }), "50 000 so'm / o'quvchi");
  assert.equal(rateSummary({ type: 'REVENUE_PERCENT', amount: 0, percent: 37.5 }), '37.5% tushumdan');
  assert.equal(rateSummary({ type: 'PER_ATTENDANCE', amount: 5_000, percent: null }), "5 000 so'm / davomat");
  assert.equal(rateSummary({ type: 'FIXED_MONTHLY', amount: 3_000_000, percent: null }), "3 000 000 so'm / oy");
  assert.equal(rangeSummary({ minStudents: null, maxStudents: null }), '');
  assert.equal(rangeSummary({ minStudents: 5, maxStudents: 10 }), "5–10 o'quvchi");
  assert.equal(rangeSummary({ minStudents: 11, maxStudents: null }), "11+ o'quvchi");
  assert.equal(rangeSummary({ minStudents: null, maxStudents: 4 }), "4 tagacha o'quvchi");
});

test('stavka formasini tekshirish', () => {
  const ok = parseRateInput({ type: 'PER_STUDENT', amount: '45000.4', validFrom: '2026-12', groupId: 'g1', courseId: 'c1', minStudents: '5', maxStudents: '' });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.data.amount, 45_000);
    assert.equal(ok.data.groupId, 'g1');
    assert.equal(ok.data.courseId, null); // guruh berilsa kurs e'tiborsiz
    assert.equal(ok.data.minStudents, 5);
    assert.equal(ok.data.maxStudents, null);
    assert.equal(ok.data.percent, null);
    assert.equal(ok.data.validTo, null);
  }

  const pct = parseRateInput({ type: 'REVENUE_PERCENT', percent: '33,335', amount: 999, validFrom: '2026-12' });
  assert.ok(pct.ok);
  if (pct.ok) {
    assert.equal(pct.data.percent, 33.34);
    assert.equal(pct.data.amount, 0);
  }

  const fixed = parseRateInput({ type: 'FIXED_MONTHLY', amount: 3_000_000, validFrom: '2026-12', groupId: 'g1', minStudents: 3 });
  assert.ok(fixed.ok);
  if (fixed.ok) {
    assert.equal(fixed.data.groupId, null);
    assert.equal(fixed.data.minStudents, null);
  }

  const bad = (b: Record<string, unknown>) => {
    const r = parseRateInput(b);
    assert.ok(!r.ok, JSON.stringify(b));
  };
  bad({ type: 'BONUS', amount: 1, validFrom: '2026-12' });
  bad({ type: 'PER_STUDENT', amount: 0, validFrom: '2026-12' });
  bad({ type: 'PER_STUDENT', amount: -5, validFrom: '2026-12' });
  bad({ type: 'PER_STUDENT', amount: '', validFrom: '2026-12' });
  bad({ type: 'PER_STUDENT', amount: 3_000_000_000, validFrom: '2026-12' });
  bad({ type: 'PER_STUDENT', amount: 1000, validFrom: '2026-13' });
  bad({ type: 'PER_STUDENT', amount: 1000 });
  bad({ type: 'PER_STUDENT', amount: 1000, validFrom: '2026-12', validTo: '2026-11' });
  bad({ type: 'PER_STUDENT', amount: 1000, validFrom: '2026-12', validTo: 'abc' });
  bad({ type: 'PER_STUDENT', amount: 1000, validFrom: '2026-12', minStudents: 10, maxStudents: 5 });
  bad({ type: 'PER_STUDENT', amount: 1000, validFrom: '2026-12', minStudents: 2.5 });
  bad({ type: 'PER_STUDENT', amount: 1000, validFrom: '2026-12', maxStudents: -1 });
  bad({ type: 'REVENUE_PERCENT', percent: 0, validFrom: '2026-12' });
  bad({ type: 'REVENUE_PERCENT', percent: 101, validFrom: '2026-12' });
  bad({ type: 'REVENUE_PERCENT', validFrom: '2026-12' });
});

test('takror va arxivlash', () => {
  const a = parseRateInput({ type: 'PER_STUDENT', amount: 1000, validFrom: '2026-12', groupId: 'g1' });
  const b = parseRateInput({ type: 'PER_STUDENT', amount: 1000, validFrom: '2026-12', groupId: 'g1', note: 'boshqa izoh' });
  const c = parseRateInput({ type: 'PER_STUDENT', amount: 1000, validFrom: '2026-12', groupId: 'g1', maxStudents: 9 });
  assert.ok(a.ok && b.ok && c.ok);
  if (a.ok && b.ok && c.ok) {
    assert.ok(sameRateTerms(a.data, b.data));
    assert.ok(!sameRateTerms(a.data, c.data));
  }
  assert.equal(archivedValidTo(null, '2026-12'), '2026-11');
  assert.equal(archivedValidTo('2027-05', '2026-12'), '2026-11');
  assert.equal(archivedValidTo('2026-08', '2026-12'), '2026-08');
  assert.equal(archivedValidTo(null, '2027-01'), '2026-12');
});
