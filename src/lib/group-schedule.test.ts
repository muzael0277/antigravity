import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  dateRangesOverlap,
  describeProblem,
  effectiveSchedule,
  expandGroup,
  findConflicts,
  findScheduleProblems,
  findStudentConflicts,
  formatSchedule,
  occupancy,
  parseCapacity,
  parseExceptionInput,
  parseGroupDates,
  parseHolidayInput,
  parseWeeklySchedule,
  scheduleFromLegacy,
  summarizeSchedule,
  viewRange,
  weekdayOf,
  type ScheduleGroup,
  type WeeklySchedule,
} from './group-schedule.ts';

// 2026-12-14 — dushanba
const MON = '2026-12-14';
const SUN = '2026-12-20';

const sch = (o: Record<number, [string, string]>): WeeklySchedule =>
  Object.fromEntries(Object.entries(o).map(([d, [start, end]]) => [d, { start, end }]));

const group = (over: Partial<ScheduleGroup> = {}): ScheduleGroup => ({
  id: 'g1',
  name: 'G1',
  branchId: 'b1',
  teacherId: 't1',
  roomId: 'r1',
  schedule: sch({ 1: ['09:00', '11:00'], 3: ['09:00', '11:00'], 5: ['10:00', '12:00'] }),
  isActive: true,
  ...over,
});

test('weekdayOf: dushanba=1, yakshanba=7', () => {
  assert.equal(weekdayOf(MON), 1);
  assert.equal(weekdayOf(SUN), 7);
  assert.equal(weekdayOf('2026-12-19'), 6);
});

test('viewRange: kun, hafta (du-ya) va oy (to\'liq haftalar)', () => {
  assert.deepEqual(viewRange('day', '2026-12-17'), { from: '2026-12-17', to: '2026-12-17' });
  assert.deepEqual(viewRange('week', '2026-12-17'), { from: MON, to: SUN });
  const m = viewRange('month', '2026-12-17');
  assert.equal(m.from, '2026-11-30');
  assert.equal(m.to, '2027-01-03');
  assert.equal(weekdayOf(m.from), 1);
  assert.equal(weekdayOf(m.to), 7);
});

test('parseWeeklySchedule: har kun alohida vaqt, yakshanba, xatolar', () => {
  const ok = parseWeeklySchedule({ 1: { start: '09:00', end: '11:00' }, 7: { start: '10:00', end: '12:30' } });
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual(Object.keys(ok.data), ['1', '7']);
  assert.equal(parseWeeklySchedule({}).ok, false);
  assert.equal(parseWeeklySchedule(null).ok, false);
  assert.equal(parseWeeklySchedule({ 8: { start: '09:00', end: '10:00' } }).ok, false);
  assert.equal(parseWeeklySchedule({ 0: { start: '09:00', end: '10:00' } }).ok, false);
  assert.equal(parseWeeklySchedule({ 1: { start: '11:00', end: '09:00' } }).ok, false);
  assert.equal(parseWeeklySchedule({ 1: { start: '09:00', end: '09:00' } }).ok, false);
  assert.equal(parseWeeklySchedule({ 1: { start: '9:00', end: '10:00' } }).ok, false);
  assert.equal(parseWeeklySchedule({ 1: 'x' }).ok, false);
});

test('eski jadval: "Du-Chor-Ju-Ya" va "Har kuni"', () => {
  const s = scheduleFromLegacy('Du-Chor-Ju-Ya', '09:00', '11:00');
  assert.deepEqual(Object.keys(s).map(Number), [1, 3, 5, 7]);
  assert.deepEqual(s[7], { start: '09:00', end: '11:00' });
  assert.deepEqual(Object.keys(scheduleFromLegacy('Har kuni', '09:00', '10:00')).map(Number), [1, 2, 3, 4, 5, 6]);
});

test('effectiveSchedule: scheduleJson bo\'lsa shu, bo\'lmasa yoki yaroqsiz bo\'lsa eski ustunlar', () => {
  const legacy = { daysOfWeek: 'Du-Chor', startTime: '09:00', endTime: '11:00' };
  assert.deepEqual(Object.keys(effectiveSchedule({ ...legacy, scheduleJson: null })).map(Number), [1, 3]);
  assert.deepEqual(effectiveSchedule({ ...legacy, scheduleJson: { 2: { start: '14:00', end: '15:00' } } }), {
    2: { start: '14:00', end: '15:00' },
  });
  assert.deepEqual(Object.keys(effectiveSchedule({ ...legacy, scheduleJson: { 9: {} } })).map(Number), [1, 3]);
});

test('summarizeSchedule: eski ustunlar uchun xulosa', () => {
  const s = sch({ 5: ['10:00', '12:00'], 1: ['09:00', '11:00'], 7: ['08:00', '09:30'] });
  assert.deepEqual(summarizeSchedule(s), { daysOfWeek: 'Du-Ju-Ya', startTime: '08:00', endTime: '12:00' });
  // xulosa -> eski o'qish -> bir xil kunlar
  const back = scheduleFromLegacy('Du-Ju-Ya', '08:00', '12:00');
  assert.deepEqual(Object.keys(back).map(Number), [1, 5, 7]);
});

test('formatSchedule: bir xil vaqtli kunlar birlashadi', () => {
  assert.equal(formatSchedule(group().schedule), 'Du-Chor 09:00–11:00, Ju 10:00–12:00');
  assert.equal(formatSchedule(sch({ 2: ['14:00', '16:00'] })), 'Se 14:00–16:00');
});

test('parseGroupDates va parseCapacity', () => {
  assert.deepEqual(parseGroupDates('', undefined), { ok: true, data: { startDate: null, endDate: null } });
  assert.equal(parseGroupDates('2026-12-10', '2026-12-01').ok, false);
  assert.equal(parseGroupDates('2026-02-30', null).ok, false);
  assert.equal(parseGroupDates('2026-12-01', '2026-12-01').ok, true);
  assert.deepEqual(parseCapacity(''), { ok: true, data: null });
  assert.deepEqual(parseCapacity('12'), { ok: true, data: 12 });
  assert.equal(parseCapacity(0).ok, false);
  assert.equal(parseCapacity(1.5).ok, false);
  assert.equal(parseCapacity(501).ok, false);
  assert.equal(parseCapacity('abc').ok, false);
});

test('occupancy: foiz, bo\'sh joy, to\'lgan; sig\'im yo\'q bo\'lsa null', () => {
  assert.deepEqual(occupancy(6, 12), { count: 6, capacity: 12, percent: 50, free: 6, full: false });
  assert.deepEqual(occupancy(12, 12), { count: 12, capacity: 12, percent: 100, free: 0, full: true });
  assert.equal(occupancy(15, 12).percent, 100);
  assert.equal(occupancy(15, 12).free, 0);
  assert.deepEqual(occupancy(3, null), { count: 3, capacity: null, percent: null, free: null, full: false });
});

test('dateRangesOverlap', () => {
  const r = (a: string | null, b: string | null) => ({ startDate: a, endDate: b });
  assert.equal(dateRangesOverlap(r(null, null), r('2026-01-01', '2026-02-01')), true);
  assert.equal(dateRangesOverlap(r('2026-01-01', '2026-03-01'), r('2026-03-01', '2026-05-01')), true);
  assert.equal(dateRangesOverlap(r('2026-01-01', '2026-02-28'), r('2026-03-01', null)), false);
  assert.equal(dateRangesOverlap(r('2026-03-01', null), r('2026-01-01', '2026-02-28')), false);
});

test('expandGroup: oddiy hafta darslari, har kun o\'z vaqti', () => {
  const occ = expandGroup(group(), MON, SUN, [], []);
  assert.deepEqual(
    occ.map((o) => `${o.date} ${o.start}-${o.end}`),
    ['2026-12-14 09:00-11:00', '2026-12-16 09:00-11:00', '2026-12-18 10:00-12:00']
  );
  assert.ok(occ.every((o) => o.status === 'SCHEDULED' && o.kind === 'REGULAR'));
});

test('expandGroup: yakshanba dars o\'tadi', () => {
  const occ = expandGroup(group({ schedule: sch({ 7: ['10:00', '12:00'] }) }), MON, SUN, [], []);
  assert.equal(occ.length, 1);
  assert.equal(occ[0].date, SUN);
});

test('expandGroup: boshlanish/tugash sanalari va faol bo\'lmagan guruh', () => {
  const occ = expandGroup(group({ startDate: '2026-12-16', endDate: '2026-12-16' }), MON, SUN, [], []);
  assert.deepEqual(occ.map((o) => o.date), ['2026-12-16']);
  assert.deepEqual(expandGroup(group({ isActive: false }), MON, SUN, [], []), []);
});

test('expandGroup: bayram (butun markaz va filial bo\'yicha)', () => {
  const holidays = [
    { date: '2026-12-16', name: 'Bayram' },
    { date: '2026-12-18', name: 'Boshqa filial', branchId: 'b2' },
  ];
  const occ = expandGroup(group(), MON, SUN, [], holidays);
  assert.equal(occ.find((o) => o.date === '2026-12-16')?.status, 'HOLIDAY');
  assert.equal(occ.find((o) => o.date === '2026-12-16')?.note, 'Bayram');
  assert.equal(occ.find((o) => o.date === '2026-12-18')?.status, 'SCHEDULED');
});

test('expandGroup: bekor qilingan dars', () => {
  const occ = expandGroup(group(), MON, SUN, [{ id: 'e1', groupId: 'g1', date: MON, type: 'CANCELLED', reason: 'Kasal' }], []);
  assert.equal(occ[0].status, 'CANCELLED');
  assert.equal(occ[0].note, 'Kasal');
});

test('expandGroup: ko\'chirilgan dars — eski kunda MOVED, yangi kunda RESCHEDULED', () => {
  const ex = [{ id: 'e1', groupId: 'g1', date: MON, type: 'RESCHEDULED' as const, newDate: '2026-12-19', start: '15:00', end: '17:00' }];
  const occ = expandGroup(group(), MON, SUN, ex, []);
  assert.equal(occ.find((o) => o.date === MON)?.status, 'MOVED');
  const moved = occ.find((o) => o.date === '2026-12-19');
  assert.equal(moved?.kind, 'RESCHEDULED');
  assert.equal(moved?.start, '15:00');
  assert.equal(moved?.status, 'SCHEDULED');
  assert.equal(expandGroup(group(), MON, '2026-12-18', ex, []).some((o) => o.kind === 'RESCHEDULED'), false);
});

test('expandGroup: ko\'chirishda vaqt berilmasa asl vaqt saqlanadi', () => {
  const ex = [{ id: 'e1', groupId: 'g1', date: MON, type: 'RESCHEDULED' as const, newDate: '2026-12-19' }];
  const moved = expandGroup(group(), MON, SUN, ex, []).find((o) => o.kind === 'RESCHEDULED');
  assert.deepEqual([moved?.start, moved?.end], ['09:00', '11:00']);
});

test('expandGroup: o\'rinbosar o\'qituvchi, qo\'shimcha va qoplash darsi', () => {
  const ex = [
    { id: 'e1', groupId: 'g1', date: MON, type: 'REPLACEMENT' as const, teacherId: 't9' },
    { id: 'e2', groupId: 'g1', date: '2026-12-17', type: 'EXTRA' as const, start: '14:00', end: '16:00', roomId: 'r2' },
    { id: 'e3', groupId: 'g1', date: '2026-12-19', type: 'MAKEUP' as const, start: '10:00', end: '12:00', teacherId: 't8' },
    { id: 'x', groupId: 'boshqa', date: MON, type: 'CANCELLED' as const },
  ];
  const occ = expandGroup(group(), MON, SUN, ex, []);
  const rep = occ.find((o) => o.date === MON);
  assert.deepEqual([rep?.teacherId, rep?.replaced, rep?.status], ['t9', true, 'SCHEDULED']);
  const extra = occ.find((o) => o.kind === 'EXTRA');
  assert.deepEqual([extra?.date, extra?.roomId, extra?.teacherId, extra?.replaced], ['2026-12-17', 'r2', 't1', false]);
  const makeup = occ.find((o) => o.kind === 'MAKEUP');
  assert.deepEqual([makeup?.teacherId, makeup?.replaced], ['t8', true]);
});

test('findConflicts: o\'qituvchi va xona to\'qnashuvi; chegara to\'qnashuv emas', () => {
  const a = group();
  const b = group({ id: 'g2', name: 'G2', roomId: 'r2', schedule: sch({ 1: ['10:00', '12:00'] }) });
  const c = group({ id: 'g3', name: 'G3', teacherId: 't2', schedule: sch({ 1: ['10:30', '11:30'] }) });
  const d = group({ id: 'g4', name: 'G4', teacherId: 't3', roomId: 'r3', schedule: sch({ 1: ['10:00', '11:00'] }) });
  const occ = [a, b, c, d].flatMap((g) => expandGroup(g, MON, MON, [], []));
  const found = findConflicts(occ);
  const key = (x: { type: string; a: { groupId: string }; b: { groupId: string } }) => `${x.type}:${x.a.groupId}-${x.b.groupId}`;
  assert.deepEqual(found.map(key).sort(), ['room:g1-g3', 'teacher:g1-g2'].sort());
  const e = group({ id: 'g5', name: 'G5', schedule: sch({ 1: ['11:00', '12:00'] }) });
  assert.equal(findConflicts([a, e].flatMap((g) => expandGroup(g, MON, MON, [], []))).length, 0);
  const cancelled = expandGroup(b, MON, MON, [{ id: 'x', groupId: 'g2', date: MON, type: 'CANCELLED' }], []);
  assert.equal(findConflicts([...expandGroup(a, MON, MON, [], []), ...cancelled]).length, 0);
});

test('findConflicts: o\'rinbosar o\'qituvchi to\'qnashuvni yo\'qotadi', () => {
  const a = group();
  const other = group({ id: 'g2', name: 'G2', roomId: 'r2', schedule: sch({ 1: ['09:30', '10:30'] }) });
  const base = [a, other].flatMap((g) => expandGroup(g, MON, MON, [], []));
  assert.equal(findConflicts(base).filter((c) => c.type === 'teacher').length, 1);
  const replaced = expandGroup(a, MON, MON, [{ id: 'r', groupId: 'g1', date: MON, type: 'REPLACEMENT', teacherId: 't7' }], []);
  assert.equal(findConflicts([...replaced, ...expandGroup(other, MON, MON, [], [])]).length, 0);
});

test('findConflicts: qo\'shimcha dars oddiy darsga tushsa — guruh, o\'qituvchi va xona', () => {
  const ex = [{ id: 'e', groupId: 'g1', date: MON, type: 'EXTRA' as const, start: '10:00', end: '12:00' }];
  const conflicts = findConflicts(expandGroup(group(), MON, MON, ex, []));
  assert.deepEqual(conflicts.map((c) => c.type).sort(), ['group', 'room', 'teacher']);
});

test('findStudentConflicts: bitta o\'quvchi bir vaqtda ikki guruhda', () => {
  const a = group();
  const b = group({ id: 'g2', name: 'G2', teacherId: 't2', roomId: 'r2', schedule: sch({ 1: ['10:00', '12:00'] }) });
  const occ = [a, b].flatMap((g) => expandGroup(g, MON, MON, [], []));
  const members = new Map([
    ['g1', ['s1', 's2']],
    ['g2', ['s2', 's3']],
  ]);
  const found = findStudentConflicts(occ, members);
  assert.deepEqual(found.map((f) => f.subjectId), ['s2']);
  assert.deepEqual(findStudentConflicts(occ, new Map([['g1', ['s1']], ['g2', ['s3']]])), []);
});

test('findScheduleProblems: haftalik andoza, har kun alohida vaqt, sanalar', () => {
  const existing = {
    id: 'g1',
    name: 'G1',
    isActive: true,
    teacherId: 't1',
    roomId: 'r1',
    schedule: sch({ 1: ['09:00', '11:00'], 5: ['10:00', '12:00'] }),
    startDate: null as string | null,
    endDate: null as string | null,
  };
  const cand = (over: Record<string, unknown> = {}) => ({
    teacherId: 't1',
    roomId: null as string | null,
    schedule: sch({ 1: ['11:00', '13:00'], 5: ['11:30', '13:00'] }),
    startDate: null as string | null,
    endDate: null as string | null,
    ...over,
  });
  const p = findScheduleProblems(cand(), [existing]);
  assert.equal(p.length, 1);
  assert.equal(p[0].day, 5);
  assert.equal(p[0].type, 'teacher');
  assert.match(describeProblem(p[0]), /"G1"/);
  assert.equal(findScheduleProblems(cand({ teacherId: 't2' }), [existing]).length, 0);
  assert.equal(findScheduleProblems(cand({ teacherId: 't2', roomId: 'r1' }), [existing]).filter((x) => x.type === 'room').length, 1);
  assert.equal(findScheduleProblems(cand({ startDate: '2027-01-01' }), [{ ...existing, endDate: '2026-12-31' }]).length, 0);
  assert.equal(findScheduleProblems(cand(), [{ ...existing, isActive: false }]).length, 0);
});

test('parseExceptionInput: turlar bo\'yicha majburiy maydonlar', () => {
  const s = group().schedule;
  const get = (b: Record<string, unknown>) => parseExceptionInput(b, s);
  assert.equal(get({ type: 'xyz', date: MON }).ok, false);
  assert.equal(get({ type: 'CANCELLED', date: 'noto\'g\'ri' }).ok, false);
  assert.equal(get({ type: 'CANCELLED', date: '2026-12-15' }).ok, false); // seshanba — dars yo'q
  const c = get({ type: 'CANCELLED', date: MON, reason: '  Bayram   arafasi ', teacherId: 'x' });
  assert.ok(c.ok);
  if (c.ok) assert.deepEqual([c.data.reason, c.data.teacherId], ['Bayram arafasi', null]);
  assert.equal(get({ type: 'RESCHEDULED', date: MON }).ok, false);
  assert.equal(get({ type: 'RESCHEDULED', date: MON, newDate: MON }).ok, false);
  const r = get({ type: 'RESCHEDULED', date: MON, newDate: '2026-12-19' });
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual([r.data.newDate, r.data.start], ['2026-12-19', null]);
  assert.equal(get({ type: 'RESCHEDULED', date: MON, newDate: '2026-12-19', start: '15:00' }).ok, false);
  assert.equal(get({ type: 'EXTRA', date: '2026-12-15' }).ok, false);
  assert.equal(get({ type: 'EXTRA', date: '2026-12-15', start: '14:00', end: '13:00' }).ok, false);
  assert.equal(get({ type: 'EXTRA', date: '2026-12-15', start: '14:00', end: '16:00' }).ok, true);
  assert.equal(get({ type: 'MAKEUP', date: '2026-12-20', start: '10:00', end: '12:00' }).ok, true);
  assert.equal(get({ type: 'REPLACEMENT', date: MON }).ok, false);
  assert.equal(get({ type: 'REPLACEMENT', date: MON, teacherId: 't9' }).ok, true);
});

test('parseHolidayInput', () => {
  assert.deepEqual(parseHolidayInput({ date: '2027-01-01', name: '  Yangi   yil ' }), { ok: true, data: { date: '2027-01-01', name: 'Yangi yil' } });
  assert.equal(parseHolidayInput({ date: '2027-13-01', name: 'x y' }).ok, false);
  assert.equal(parseHolidayInput({ date: '2027-01-01', name: ' ' }).ok, false);
});

test('addDays oy va yil chegarasidan o\'tadi', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-01', -1), '2027-02-28');
});
