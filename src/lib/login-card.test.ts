import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_PASSWORD_LEN, MIN_PASSWORD_LEN, PASSWORD_ALPHABET, generatePassword } from './login-card.ts';
import { MIN_PASSWORD_LEN as POLICY_MIN } from './password-policy.ts';

test('generatePassword: standart uzunlik va faqat ruxsat etilgan belgilar', () => {
  for (let i = 0; i < 200; i++) {
    const p = generatePassword();
    assert.equal(p.length, CARD_PASSWORD_LEN);
    for (const ch of p) assert.ok(PASSWORD_ALPHABET.includes(ch), `${p}: ${ch}`);
  }
});

test('generatePassword: adashtiriladigan belgilar yo\'q (0 O 1 l I i o)', () => {
  assert.equal(/[01OIlio]/.test(PASSWORD_ALPHABET), false);
});

test('generatePassword: har doim kichik harf, katta harf va raqam bor', () => {
  for (let i = 0; i < 300; i++) {
    const p = generatePassword();
    assert.match(p, /[a-z]/);
    assert.match(p, /[A-Z]/);
    assert.match(p, /[2-9]/);
  }
});

test('generatePassword: uzunlik chegaralari (tizimdagi minimum 8 dan kam bo\'lmaydi, 32 dan oshmaydi)', () => {
  assert.equal(generatePassword(3).length, MIN_PASSWORD_LEN);
  assert.equal(generatePassword(12).length, 12);
  assert.equal(generatePassword(500).length, 32);
  assert.equal(generatePassword(Number.NaN).length, CARD_PASSWORD_LEN);
});

test('generatePassword: tasodifiylik manbai chaqiriladi va natijalar takrorlanmaydi', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) seen.add(generatePassword());
  assert.equal(seen.size, 500);
  // aniq tasodifiylik manbai bilan natija deterministik
  let n = 0;
  const fixed = () => n++ % 3;
  assert.equal(generatePassword(8, fixed), generatePassword(8, (() => { let k = 0; return () => k++ % 3; })()));
});

test('generatePassword minimumi parol siyosati bilan bir xil', () => {
  assert.equal(MIN_PASSWORD_LEN, POLICY_MIN);
});
