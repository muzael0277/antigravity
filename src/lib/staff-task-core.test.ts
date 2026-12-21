import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths, daysUntilDue, isOverdue, needsReminder, nextDueDate, parseTaskInput, sortTasks, taskStats,
} from './staff-task-core.ts';

test('parseTaskInput: majburiy nom, standart qiymatlar, xatolar', () => {
  assert.equal(parseTaskInput({}).ok, false);
  const r = parseTaskInput({ title: '  Hisobot  ', dueDate: '2026-12-25' });
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.value.title, 'Hisobot');
    assert.equal(r.value.priority, 'MEDIUM');
    assert.equal(r.value.recurrence, 'NONE');
  }
  assert.equal(parseTaskInput({ title: 'x', priority: 'ZZ' }).ok, false);
  assert.equal(parseTaskInput({ title: 'x', dueDate: '2026-02-30' }).ok, false);
  assert.equal(parseTaskInput({ title: 'x', recurrence: 'DAILY' }).ok, false); // muddatsiz takror yo'q
  assert.equal(parseTaskInput({ title: 'x', recurrence: 'DAILY', dueDate: '2026-12-25', recurrenceEnd: '2026-12-01' }).ok, false);
});

test('parseTaskInput: partial faqat berilgan maydonlar', () => {
  const r = parseTaskInput({ priority: 'HIGH' }, { partial: true });
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(Object.keys(r.value), ['priority']);
  const c = parseTaskInput({ dueDate: null }, { partial: true });
  assert.ok(c.ok && c.value.dueDate === null);
});

test('addMonths: oy oxiri', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
});

test('nextDueDate: kunlik/haftalik/oylik, kechikib bajarilsa bugundan keyin', () => {
  assert.equal(nextDueDate('2026-12-21', 'DAILY', null, '2026-12-21'), '2026-12-22');
  assert.equal(nextDueDate('2026-12-21', 'WEEKLY', null, '2026-12-21'), '2026-12-28');
  assert.equal(nextDueDate('2026-12-21', 'MONTHLY', null, '2026-12-21'), '2027-01-21');
  assert.equal(nextDueDate('2026-12-10', 'DAILY', null, '2026-12-21'), '2026-12-22');
  assert.equal(nextDueDate('2026-12-10', 'WEEKLY', null, '2026-12-21'), '2026-12-24');
  assert.equal(nextDueDate('2026-10-31', 'MONTHLY', null, '2026-12-21'), '2026-12-31');
  assert.equal(nextDueDate('2026-12-21', 'DAILY', '2026-12-21', '2026-12-21'), null);
  assert.equal(nextDueDate('2026-12-21', 'NONE', null, '2026-12-21'), null);
});

test('isOverdue / daysUntilDue', () => {
  assert.equal(isOverdue('2026-12-20', 'TODO', '2026-12-21'), true);
  assert.equal(isOverdue('2026-12-20', 'DONE', '2026-12-21'), false);
  assert.equal(isOverdue('2026-12-21', 'TODO', '2026-12-21'), false);
  assert.equal(isOverdue(null, 'TODO', '2026-12-21'), false);
  assert.equal(daysUntilDue('2026-12-23', '2026-12-21'), 2);
  assert.equal(daysUntilDue('2026-12-19', '2026-12-21'), -2);
});

test('needsReminder: kunlik dedupe', () => {
  const t = { status: 'TODO', dueDate: '2026-12-21', lastReminderOn: null };
  assert.equal(needsReminder(t, '2026-12-21'), 'DUE_TODAY');
  assert.equal(needsReminder({ ...t, lastReminderOn: '2026-12-21' }, '2026-12-21'), null);
  assert.equal(needsReminder({ ...t, dueDate: '2026-12-22' }, '2026-12-21'), 'DUE_TOMORROW');
  assert.equal(needsReminder({ ...t, dueDate: '2026-12-20' }, '2026-12-21'), 'OVERDUE');
  assert.equal(needsReminder({ ...t, dueDate: '2026-12-30' }, '2026-12-21'), null);
  assert.equal(needsReminder({ ...t, status: 'DONE' }, '2026-12-21'), null);
});

test('sortTasks va taskStats', () => {
  const s = sortTasks([
    { priority: 'LOW', dueDate: null, createdAt: '1' },
    { priority: 'URGENT', dueDate: '2026-12-30', createdAt: '2' },
    { priority: 'URGENT', dueDate: '2026-12-22', createdAt: '3' },
  ]);
  assert.deepEqual(s.map((x) => x.createdAt), ['3', '2', '1']);
  const st = taskStats(
    [
      { status: 'DONE', dueDate: '2026-12-20', completedYmd: '2026-12-19' },
      { status: 'DONE', dueDate: '2026-12-20', completedYmd: '2026-12-22' },
      { status: 'TODO', dueDate: '2026-12-10' },
      { status: 'CANCELLED', dueDate: null },
    ],
    '2026-12-21'
  );
  assert.deepEqual(st, { total: 3, open: 1, done: 2, overdue: 1, doneOnTime: 1, onTimePercent: 50 });
});
