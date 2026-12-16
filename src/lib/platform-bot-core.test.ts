import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centerBotHint, redirectsToCenterBot } from './platform-bot-core.ts';

test('redirectsToCenterBot: platforma boti faqat ADMIN ga xizmat qiladi', () => {
  assert.equal(redirectsToCenterBot(true, 'ADMIN'), false);
  for (const role of ['STUDENT', 'PARENT', 'TEACHER', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT']) {
    assert.equal(redirectsToCenterBot(true, role), true, role);
  }
});

test('redirectsToCenterBot: markaz boti hech kimni yo‘naltirmaydi', () => {
  assert.equal(redirectsToCenterBot(false, 'STUDENT'), false);
  assert.equal(redirectsToCenterBot(false, 'ADMIN'), false);
});

test('centerBotHint: markaz boti havolasi', () => {
  const text = centerBotHint('@MarkazBot');
  assert.match(text, /@MarkazBot/);
  assert.match(text, /https:\/\/t\.me\/MarkazBot/);
});

test('centerBotHint: markaz boti yo‘q bo‘lsa administratorga yo‘naltiradi', () => {
  for (const u of [null, '', '  ']) {
    const text = centerBotHint(u);
    assert.doesNotMatch(text, /t\.me/);
    assert.match(text, /administrator/);
  }
});
