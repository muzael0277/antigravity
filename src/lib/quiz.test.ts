import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeQuizQuestions } from './quiz.ts';

const base = { questionText: '2+2?', optionA: '3', optionB: '4', optionC: '5', optionD: '' };

test('to\'g\'ri javob belgilangan savol qabul qilinadi', () => {
  const r = normalizeQuizQuestions([{ ...base, correctOption: 'B' }]);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.questions[0].correctOption, 'B');
    assert.equal(r.questions[0].optionD, '-');
  }
});

test('to\'g\'ri javob belgilanmagan savol rad etiladi (A ga o\'tmaydi)', () => {
  const r = normalizeQuizQuestions([{ ...base, correctOption: '' }]);
  assert.equal(r.ok, false);
});

test('javob yo\'q (maydon umuman yo\'q) ham rad etiladi', () => {
  const r = normalizeQuizQuestions([{ ...base }]);
  assert.equal(r.ok, false);
});

test('bo\'sh variant tanlangan bo\'lsa rad etiladi', () => {
  const r = normalizeQuizQuestions([{ ...base, correctOption: 'D' }]);
  assert.equal(r.ok, false);
});

test('bo\'sh qator e\'tiborga olinmaydi', () => {
  const r = normalizeQuizQuestions([
    { questionText: '', optionA: '', optionB: '', optionC: '', optionD: '', correctOption: '' },
    { ...base, correctOption: 'A' },
  ]);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.questions.length, 1);
});

test('matn bor, variant yetishmasa rad etiladi', () => {
  const r = normalizeQuizQuestions([{ questionText: 'Savol', optionA: '', optionB: 'x', correctOption: 'B' }]);
  assert.equal(r.ok, false);
});

test('kichik harfli javob katta harfga o\'tkaziladi', () => {
  const r = normalizeQuizQuestions([{ ...base, correctOption: 'c' }]);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.questions[0].correctOption, 'C');
});
