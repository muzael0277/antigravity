import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lessonPay, substitutePay } from './substitution.ts';

const base = { groupSum: 1_200_000, marks: 10, groupLessons: 12, fixedSum: 0, teacherLessons: 24 };

test("oylik stavkada bir dars = guruh summasi / darslar", () => {
  assert.equal(lessonPay({ ...base, rate: { type: 'PER_STUDENT', amount: 100_000 } }), 100_000);
  assert.equal(substitutePay(100_000), 50_000);
});

test("davomat stavkasida shu kungi belgilar", () => {
  assert.equal(lessonPay({ ...base, rate: { type: 'PER_ATTENDANCE', amount: 5_000 } }), 50_000);
});

test("qat'iy oylik ulushi qo'shiladi, darssiz oyda 0", () => {
  assert.equal(lessonPay({ ...base, rate: null, fixedSum: 2_400_000 }), 100_000);
  assert.equal(lessonPay({ ...base, rate: null, fixedSum: 2_400_000, teacherLessons: 0 }), 0);
});
