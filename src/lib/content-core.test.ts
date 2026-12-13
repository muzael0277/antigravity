import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canUseAiChat,
  clampPostText,
  isEditable,
  isPublishable,
  kindNeedsImage,
  parseScheduleInput,
  weekRange,
} from './content-core.ts';

test('AI chat faqat admin va marketingga', () => {
  assert.equal(canUseAiChat('ADMIN'), true);
  assert.equal(canUseAiChat('MARKETER'), true);
  for (const role of ['MANAGER', 'RECEPTION', 'ACCOUNTANT', 'TEACHER', 'STUDENT', 'PARENT']) {
    assert.equal(canUseAiChat(role), false, role);
  }
  assert.equal(canUseAiChat(null), false);
});

test('Instagram rasm talab qiladi, Telegram matn bilan ham bo\'ladi', () => {
  assert.equal(kindNeedsImage('TELEGRAM'), false);
  assert.equal(kindNeedsImage('INSTAGRAM_POST'), true);
  assert.equal(kindNeedsImage('INSTAGRAM_STORY'), true);
});

test('matn uzunligi chegaralanadi', () => {
  assert.equal(clampPostText('TELEGRAM', 'a'.repeat(5000)).length, 1024);
  assert.equal(clampPostText('INSTAGRAM_POST', 'b'.repeat(3000)).length, 2200);
  assert.equal(clampPostText('TELEGRAM', '  salom  '), 'salom');
});

test('nashr qilingan post tahrirlanmaydi va qayta joylanmaydi', () => {
  assert.equal(isEditable('DRAFT'), true);
  assert.equal(isEditable('SCHEDULED'), true);
  assert.equal(isEditable('PUBLISHED'), false);
  assert.equal(isEditable('PUBLISHING'), false);
  assert.equal(isPublishable('FAILED'), true);
  assert.equal(isPublishable('PUBLISHED'), false);
});

test('rejalashtirish vaqti: Toshkent vaqti, o\'tgan vaqt rad etiladi', () => {
  const now = new Date('2026-12-13T10:00:00+05:00');
  const ok = parseScheduleInput('2026-12-14T09:30', now);
  assert.ok(ok);
  assert.equal(ok.toISOString(), '2026-12-14T04:30:00.000Z');
  assert.equal(parseScheduleInput('2026-12-13T09:00', now), null);
  assert.equal(parseScheduleInput('14.12.2026 09:30', now), null);
  assert.equal(parseScheduleInput(undefined, now), null);
});

test('hafta: dushanbadan yakshanbagacha', () => {
  // 2026-12-13 — yakshanba
  const w = weekRange('2026-12-13');
  assert.equal(w.from, '2026-12-07');
  assert.equal(w.to, '2026-12-13');
  assert.equal(w.days.length, 7);
  assert.equal(weekRange('2026-12-07').from, '2026-12-07');
});
