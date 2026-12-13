import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINK_CODE_ALPHABET, LINK_CODE_LENGTH, hashLinkCode, isLinkCodeShape, newLinkCode } from './link-code.ts';

test('newLinkCode: 8 belgi, faqat ruxsat etilgan alifbo', () => {
  for (let i = 0; i < 50; i++) {
    const code = newLinkCode();
    assert.equal(code.length, LINK_CODE_LENGTH);
    assert.ok(isLinkCodeShape(code), code);
  }
});

test('alifboda I, O, 0, 1 yo\'q (adashtirmaslik uchun)', () => {
  for (const ch of 'IO01') assert.equal(LINK_CODE_ALPHABET.includes(ch), false);
});

test('isLinkCodeShape: noto\'g\'ri shakllarni rad etadi', () => {
  assert.equal(isLinkCodeShape(''), false);
  assert.equal(isLinkCodeShape('ABC'), false);
  assert.equal(isLinkCodeShape('ABCDEFGHI'), false);
  assert.equal(isLinkCodeShape('ABCDEFG0'), false);
  assert.equal(isLinkCodeShape('abcdefgh'), false);
  assert.equal(isLinkCodeShape('ABCDEFGH'), true);
});

test('hashLinkCode: bosh/oxirgi bo\'shliq va registrga bog\'liq emas', () => {
  assert.equal(hashLinkCode('ABCD2345'), hashLinkCode('  abcd2345 '));
  assert.notEqual(hashLinkCode('ABCD2345'), hashLinkCode('ABCD2346'));
  assert.equal(hashLinkCode('ABCD2345').length, 64);
});
