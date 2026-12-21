import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysYmd, canIssueCopy, daysOverdue, diffDaysYmd, formatCopyCode, loanState, normalizeIsbn, normalizeLibrary,
  parseBookInput, parseCopiesCount, parseCopyCodeNumber, reminderKind, resolveDueDate, validateLibraryInput,
} from './library-core.ts';

test('ISBN: nazorat raqami tekshiriladi, defis/bo\'sh joy olib tashlanadi', () => {
  assert.equal(normalizeIsbn('978-0-306-40615-7'), '9780306406157');
  assert.equal(normalizeIsbn('0-306-40615-2'), '0306406152');
  assert.equal(normalizeIsbn('080442957X'), '080442957X');
  assert.equal(normalizeIsbn('9780306406158'), null);
  assert.equal(normalizeIsbn('12345'), null);
  assert.equal(normalizeIsbn(123), null);
});

test('kitob kiritish: nom majburiy, ISBN va yil tekshiriladi, qisman yangilash', () => {
  assert.equal(parseBookInput({ title: '  ' }).ok, false);
  assert.equal(parseBookInput({ title: 'A', isbn: '123' }).ok, false);
  assert.equal(parseBookInput({ title: 'A', year: 1 }).ok, false);
  const ok = parseBookInput({ title: ' Alfa ', author: 'X', isbn: '9780306406157', year: '2001' });
  assert.ok(ok.ok && ok.value.title === 'Alfa' && ok.value.isbn === '9780306406157' && ok.value.year === 2001);
  const part = parseBookInput({ isActive: false }, { partial: true });
  assert.ok(part.ok && part.value.isActive === false && part.value.title === undefined);
  const clr = parseBookInput({ isbn: '' }, { partial: true });
  assert.ok(clr.ok && clr.value.isbn === null);
});

test('nusxa kodi va soni', () => {
  assert.equal(formatCopyCode(7), 'KT-000007');
  assert.equal(parseCopyCodeNumber('kt-000042'), 42);
  assert.equal(parseCopyCodeNumber('XX-1'), null);
  assert.equal(parseCopiesCount(undefined), 1);
  assert.equal(parseCopiesCount(50), 50);
  assert.equal(parseCopiesCount(51), null);
  assert.equal(parseCopiesCount(0), null);
});

test('sana arifmetikasi oy/yil chegarasida', () => {
  assert.equal(addDaysYmd('2026-12-25', 14), '2027-01-08');
  assert.equal(addDaysYmd('2028-02-28', 1), '2028-02-29');
  assert.equal(diffDaysYmd('2026-12-21', '2026-12-25'), 4);
  assert.equal(diffDaysYmd('2026-12-25', '2026-12-21'), -4);
});

test('qaytarish muddati: standart, o\'tgan sana, juda uzoq', () => {
  assert.deepEqual(resolveDueDate('2026-12-21', 14, undefined), { ok: true, due: '2027-01-04' });
  assert.equal(resolveDueDate('2026-12-21', 14, '2026-12-20').ok, false);
  assert.equal(resolveDueDate('2026-12-21', 14, '2026-13-40').ok, false);
  assert.equal(resolveDueDate('2026-12-21', 14, '2028-01-01').ok, false);
  assert.deepEqual(resolveDueDate('2026-12-21', 14, '2026-12-21'), { ok: true, due: '2026-12-21' });
});

test('qarz holati va kechikish kunlari', () => {
  const today = '2026-12-21';
  assert.equal(loanState({ dueDate: '2026-12-30', returnedAt: null }, today), 'ACTIVE');
  assert.equal(loanState({ dueDate: '2026-12-22', returnedAt: null }, today), 'DUE_SOON');
  assert.equal(loanState({ dueDate: '2026-12-21', returnedAt: null }, today), 'DUE_SOON');
  assert.equal(loanState({ dueDate: '2026-12-20', returnedAt: null }, today), 'OVERDUE');
  assert.equal(loanState({ dueDate: '2026-12-01', returnedAt: new Date() }, today), 'RETURNED');
  assert.equal(daysOverdue({ dueDate: '2026-12-18', returnedAt: null }, today), 3);
  assert.equal(daysOverdue({ dueDate: '2026-12-18', returnedAt: new Date() }, today), 0);
});

test('eslatma: oldin / kuni / kechikkan, kuniga bir marta, qaytarilgan emas', () => {
  const t = '2026-12-21';
  const l = (dueDate: string, lastReminderOn: string | null = null, returnedAt: Date | null = null) => ({ dueDate, lastReminderOn, returnedAt });
  assert.equal(reminderKind(l('2026-12-22'), t), 'DUE_TOMORROW');
  assert.equal(reminderKind(l('2026-12-21'), t), 'DUE_TODAY');
  assert.equal(reminderKind(l('2026-12-10'), t), 'OVERDUE');
  assert.equal(reminderKind(l('2026-12-25'), t), null);
  assert.equal(reminderKind(l('2026-12-10', t), t), null);
  assert.equal(reminderKind(l('2026-12-10', null, new Date()), t), null);
});

test('sozlama va nusxa holati', () => {
  assert.deepEqual(normalizeLibrary(null), { loanDays: 14, maxLoansPerStudent: 3 });
  assert.deepEqual(normalizeLibrary({ loanDays: 0, maxLoansPerStudent: 99 }), { loanDays: 14, maxLoansPerStudent: 3 });
  assert.equal(validateLibraryInput({ loanDays: 30, maxLoansPerStudent: 5 }).ok, true);
  assert.equal(validateLibraryInput({ loanDays: 0, maxLoansPerStudent: 5 }).ok, false);
  assert.equal(canIssueCopy('AVAILABLE'), true);
  assert.equal(canIssueCopy('LOANED'), false);
  assert.equal(canIssueCopy('LOST'), false);
});
