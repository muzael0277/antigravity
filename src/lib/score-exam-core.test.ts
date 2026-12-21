import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeResult,
  examStats,
  parseCriteria,
  parseExamInput,
  parseNumber,
  rankResults,
  resultMessage,
  toImportRows,
  validateScore,
} from './score-exam-core.ts';

const ielts = [
  { name: 'Listening', maxPoints: 9, weight: 1 },
  { name: 'Reading', maxPoints: 9, weight: 1 },
  { name: 'Writing', maxPoints: 9, weight: 1 },
  { name: 'Speaking', maxPoints: 9, weight: 1 },
];
const refs = [
  { id: 'L', maxPoints: 9, weight: 1 },
  { id: 'R', maxPoints: 9, weight: 1 },
  { id: 'W', maxPoints: 9, weight: 2 },
];

test('parseNumber: vergul, bo\'sh, noto\'g\'ri', () => {
  assert.deepEqual(parseNumber('7,5'), { ok: true, data: 7.5 });
  assert.deepEqual(parseNumber(''), { ok: true, data: null });
  assert.deepEqual(parseNumber(null), { ok: true, data: null });
  assert.equal(parseNumber('abc').ok, false);
  assert.deepEqual(parseNumber(1.239), { ok: true, data: 1.24 });
});

test('parseCriteria: tekshiruvlar', () => {
  assert.ok(parseCriteria(ielts).ok);
  assert.equal(parseCriteria([]).ok, false);
  assert.equal(parseCriteria([{ name: 'A', maxPoints: 0 }]).ok, false);
  assert.equal(parseCriteria([{ name: 'A', maxPoints: 1 }, { name: 'a', maxPoints: 1 }]).ok, false, 'takror nom');
  assert.equal(parseCriteria([{ name: 'A', maxPoints: 1, weight: 0 }]).ok, false);
  assert.equal(parseCriteria(Array.from({ length: 13 }, (_, i) => ({ name: `M${i}`, maxPoints: 1 }))).ok, false);
  const r = parseCriteria([{ name: ' Nazariya ', maxPoints: '40' }]);
  assert.ok(r.ok && r.data[0].name === 'Nazariya' && r.data[0].weight === 1 && r.data[0].maxPoints === 40);
});

test('parseExamInput', () => {
  const ok = parseExamInput({ title: 'IELTS mock', examDate: '2026-12-20', criteria: ielts });
  assert.ok(ok.ok && ok.data.passingPercent === 50 && ok.data.groupId === null);
  assert.equal(parseExamInput({ title: '', examDate: '2026-12-20', criteria: ielts }).ok, false);
  assert.equal(parseExamInput({ title: 'X', examDate: '2026-13-40', criteria: ielts }).ok, false);
  assert.equal(parseExamInput({ title: 'X', examDate: '2026-12-20', passingPercent: 101, criteria: ielts }).ok, false);
});

test('validateScore: 0..maks', () => {
  assert.deepEqual(validateScore('8,5', 9), { ok: true, data: 8.5 });
  assert.equal(validateScore(9.5, 9).ok, false);
  assert.equal(validateScore(-1, 9).ok, false);
  assert.deepEqual(validateScore('', 9), { ok: true, data: null });
});

test('computeResult: vaznli foiz, o\'tish, to\'liq emas', () => {
  // (9/9*1 + 4.5/9*1 + 9/9*2) / 4 = (1 + .5 + 2)/4 = 0.875
  const full = computeResult(refs, { L: 9, R: 4.5, W: 9 }, 50);
  assert.equal(full.percent, 87.5);
  assert.equal(full.status, 'PASSED');
  assert.equal(full.total, 22.5);
  assert.equal(full.totalMax, 27);
  const fail = computeResult(refs, { L: 1, R: 1, W: 1 }, 50);
  assert.equal(fail.status, 'FAILED');
  assert.equal(fail.percent, 11.1);
  const part = computeResult(refs, { L: 9, R: null }, 50);
  assert.equal(part.percent, null);
  assert.equal(part.status, 'INCOMPLETE');
  assert.equal(part.entered, 1);
  assert.equal(computeResult(refs, { L: 4.5, R: 4.5, W: 4.5 }, 50).status, 'PASSED', 'chegara teng = o\'tdi');
});

test('rankResults: teng natijalar bir xil o\'rin, to\'liq emaslar reytingsiz', () => {
  const r = rankResults([{ percent: 80 }, { percent: 90 }, { percent: 80 }, { percent: null }, { percent: 50 }]);
  assert.deepEqual(r.map((x) => x.rank), [2, 1, 2, null, 4]);
});

test('examStats', () => {
  const rows = [
    { percent: 80, status: 'PASSED' as const, scores: { L: 8, R: 8, W: 8 } },
    { percent: 40, status: 'FAILED' as const, scores: { L: 4, R: 4, W: 4 } },
    { percent: null, status: 'INCOMPLETE' as const, scores: { L: 9 } },
  ];
  const s = examStats(refs, rows);
  assert.equal(s.students, 3);
  assert.equal(s.complete, 2);
  assert.equal(s.incomplete, 1);
  assert.equal(s.average, 60);
  assert.equal(s.highest, 80);
  assert.equal(s.lowest, 40);
  assert.equal(s.passRate, 50);
  assert.equal(s.perCriterion[0].entered, 3);
  assert.equal(s.perCriterion[0].average, 77.8);
  assert.equal(examStats(refs, []).average, null);
});

test('toImportRows: ustunlarni mezonlarga moslaydi', () => {
  const rows = toImportRows(
    [{ id: 'S-1', ism: 'Ali', listening: '7,5', reading: '6' }, { "o'quvchi": 'Vali', listening: '5' }],
    [{ name: 'Listening' }, { name: 'Reading' }]
  );
  assert.equal(rows[0].studentCode, 'S-1');
  assert.deepEqual(rows[0].scores, { listening: '7,5', reading: '6' });
  assert.equal(rows[1].name, 'Vali');
  assert.equal(rows[1].line, 3);
});

test('resultMessage', () => {
  const m = resultMessage({ studentName: 'Ali', examTitle: 'IELTS', examDate: '2026-12-20', percent: 87.5, status: 'PASSED', passingPercent: 50, rank: 1, participants: 10 });
  assert.ok(m.includes('87.5%') && m.includes("O'tdi") && m.includes('1 / 10'));
});
