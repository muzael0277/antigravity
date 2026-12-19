import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LAZY_TABS,
  PLACEHOLDER_TABS,
  STUDENT_TABS,
  STUDENT_TAB_LABELS,
  TAB_NEEDS,
  attendanceRate,
  averageOf,
  isLazyTab,
  percentOf,
  summarizeAttendance,
  summarizeHomeworkGrades,
  summarizeScores,
  visibleTabs,
  type LessonRecord,
} from './student-tabs.ts';

const rec = (over: Partial<LessonRecord> = {}): LessonRecord => ({
  status: 'PRESENT',
  score: null,
  homeworkGrade: null,
  groupId: 'g1',
  groupName: 'Ingliz tili',
  ...over,
});

test('15 ta tab, har birining nomi va huquqi bor', () => {
  assert.equal(STUDENT_TABS.length, 15);
  for (const tab of STUDENT_TABS) {
    assert.ok(STUDENT_TAB_LABELS[tab], `${tab}: nomi yo'q`);
    assert.ok(TAB_NEEDS[tab].length > 0, `${tab}: huquqi yo'q`);
  }
  // talab etilgan tartib
  assert.deepEqual(
    [...STUDENT_TABS].slice(0, 3),
    ['overview', 'groups', 'attendance']
  );
});

test("lazy tablar va tayyor bo'lmagan bo'limlar", () => {
  assert.equal(isLazyTab('attendance'), true);
  assert.equal(isLazyTab('payments'), false); // mavjud billing marshruti ishlatiladi
  assert.equal(isLazyTab('overview'), false);
  assert.equal(isLazyTab(undefined), false);
  for (const t of LAZY_TABS) assert.ok(STUDENT_TABS.includes(t));
  assert.deepEqual(Object.keys(PLACEHOLDER_TABS).sort(), ['exams', 'library', 'points']);
});

test("visibleTabs: huquqqa qarab tablar tanlanadi, tartib saqlanadi", () => {
  const only = (...pairs: Array<[string, string]>) => (s: string, a: string) =>
    pairs.some(([ps, pa]) => ps === s && pa === a);

  // faqat o'quvchilarni ko'rish: moliya, davomat, xabar, audit tablari yashirin
  const recep = visibleTabs(only(['students', 'view']) as never);
  assert.deepEqual(recep, ['overview', 'groups', 'exams', 'documents', 'points', 'library', 'notes']);

  // faqat moliya: umumiy, guruhlar, to'lovlar, chegirmalar
  const acc = visibleTabs(only(['finance', 'view']) as never);
  assert.deepEqual(acc, ['overview', 'groups', 'payments', 'discounts']);

  // hech narsa yo'q
  assert.deepEqual(visibleTabs(() => false), []);

  // hammasi
  assert.deepEqual(visibleTabs(() => true), [...STUDENT_TABS]);
});

test('attendanceRate: kelgan va kechikkan qatnashgan hisoblanadi', () => {
  assert.equal(attendanceRate(3, 1, 5), 80);
  assert.equal(attendanceRate(0, 0, 0), null);
  assert.equal(attendanceRate(1, 0, 3), 33);
  assert.equal(attendanceRate(2, 0, 3), 67);
});

test('summarizeAttendance: umumiy va guruhlar bo‘yicha', () => {
  const rows = [
    rec({ status: 'PRESENT' }),
    rec({ status: 'LATE' }),
    rec({ status: 'ABSENT' }),
    rec({ status: 'PRESENT', groupId: 'g2', groupName: 'Matematika' }),
  ];
  const s = summarizeAttendance(rows);
  assert.equal(s.total, 4);
  assert.equal(s.present, 2);
  assert.equal(s.late, 1);
  assert.equal(s.absent, 1);
  assert.equal(s.rate, 75);
  assert.equal(s.byGroup.length, 2);
  assert.equal(s.byGroup[0].groupId, 'g1'); // ko'proq dars birinchi
  assert.equal(s.byGroup[0].total, 3);
  assert.equal(s.byGroup[0].rate, 67);
  assert.equal(s.byGroup[1].rate, 100);
});

test("summarizeAttendance: bo'sh ro'yxat xatosiz ishlaydi", () => {
  const s = summarizeAttendance([]);
  assert.deepEqual(s, { total: 0, present: 0, absent: 0, late: 0, rate: null, byGroup: [] });
});

test('averageOf va summarizeScores: faqat bahosi bor darslar', () => {
  assert.equal(averageOf([]), null);
  assert.equal(averageOf([7, 8]), 7.5);
  assert.equal(averageOf([10, 9, 9]), 9.3);

  const rows = [
    rec({ score: 10 }),
    rec({ score: 8 }),
    rec({ score: null }),
    rec({ score: 6, groupId: 'g2', groupName: 'Matematika' }),
  ];
  const s = summarizeScores(rows);
  assert.equal(s.count, 3);
  assert.equal(s.average, 8);
  assert.equal(s.byGroup.length, 2);
  assert.deepEqual(s.byGroup[0], { groupId: 'g1', groupName: 'Ingliz tili', count: 2, average: 9 });
  assert.equal(summarizeScores([rec()]).average, null);
});

test("summarizeHomeworkGrades: A'lo / Yaxshi / Qoniqarsiz soni", () => {
  const s = summarizeHomeworkGrades([
    { homeworkGrade: 'EXCELLENT' },
    { homeworkGrade: 'EXCELLENT' },
    { homeworkGrade: 'GOOD' },
    { homeworkGrade: 'UNSATISFACTORY' },
    { homeworkGrade: null },
  ]);
  assert.deepEqual(s, { total: 4, EXCELLENT: 2, GOOD: 1, UNSATISFACTORY: 1 });
});

test('percentOf', () => {
  assert.equal(percentOf(7, 10), 70);
  assert.equal(percentOf(1, 3), 33);
  assert.equal(percentOf(0, 5), 0);
  assert.equal(percentOf(3, 0), null);
  assert.equal(percentOf(null, 5), null);
  assert.equal(percentOf(undefined, undefined), null);
});
