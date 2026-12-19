import { test } from 'node:test';
import assert from 'node:assert/strict';
import { A4_SIZE, LOGIN_CARD_SIZE, buildContractHtml, buildLoginCardHtml } from './student-print.ts';

const card = {
  centerName: 'Nur Academy',
  fullName: 'Karimov Sardor',
  studentCode: '1001',
  phone: '+998901234567',
  email: null,
  password: 'Ab3kT9xz',
  loginUrl: 'https://crm.exxo.uz/login',
};

test('kirish kartasi: ism, ID, login, parol va sahifa manzili bor', () => {
  const html = buildLoginCardHtml(card);
  for (const part of ['Nur Academy', 'Karimov Sardor', '1001', '+998901234567', 'Ab3kT9xz', 'https://crm.exxo.uz/login']) {
    assert.ok(html.includes(part), part);
  }
  assert.ok(html.includes(`size:${LOGIN_CARD_SIZE.widthMm}mm ${LOGIN_CARD_SIZE.heightMm}mm`));
});

test('kirish kartasi: parol faqat berilganda chiqadi, bo\'lmasa izoh turadi', () => {
  const html = buildLoginCardHtml({ ...card, password: null });
  assert.ok(!html.includes('Ab3kT9xz'));
  assert.ok(html.includes('avval berilgan parol'));
  assert.ok(html.includes('markaz xodimiga murojaat'));
  assert.ok(!html.includes('null') && !html.includes('undefined'));
});

test('kirish kartasi: telefon va email birga bo\'lsa ikkalasi ham chiqadi, bo\'lmasa chiziqcha', () => {
  const both = buildLoginCardHtml({ ...card, email: 'a@b.uz' });
  assert.ok(both.includes('+998901234567 yoki a@b.uz'));
  const none = buildLoginCardHtml({ ...card, phone: null, email: null, studentCode: null });
  assert.ok(none.includes('>—<'));
  assert.ok(!none.includes("O'quvchi ID"));
});

test('kirish kartasi: dinamik qiymatlar HTML sifatida chiqarilmaydi (XSS)', () => {
  const html = buildLoginCardHtml({
    ...card,
    fullName: '<script>alert(1)</script>',
    centerName: '"><img src=x onerror=1>',
    password: '<b>x</b>&',
  });
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;&amp;'));
});

test('shartnoma: sarlavha raqam bilan, matn qatorlari saqlanadi, A4', () => {
  const html = buildContractHtml({
    centerName: 'Nur Academy',
    title: "Ta'lim xizmatlari shartnomasi",
    number: 'SH-2026-0007',
    text: '1-band\n2-band <tag>',
  });
  assert.ok(html.includes("<title>Ta&#39;lim xizmatlari shartnomasi № SH-2026-0007</title>"));
  assert.ok(html.includes('1-band\n2-band &lt;tag&gt;'));
  assert.ok(html.includes('white-space:pre-wrap'));
  assert.ok(html.includes('size:A4'));
  assert.ok(!html.includes('<tag>'));
});

test('shartnoma: raqamsiz qoralama sarlavhada "№" siz', () => {
  const html = buildContractHtml({ centerName: 'M', title: 'Shartnoma', number: null, text: 'Matn' });
  assert.ok(html.includes('<title>Shartnoma</title>'));
  assert.ok(!html.includes('№'));
});

test('o\'lchamlar: karta vizitka kattaligida, A4 210x297', () => {
  assert.deepEqual(LOGIN_CARD_SIZE, { widthMm: 90, heightMm: 58 });
  assert.deepEqual(A4_SIZE, { widthMm: 210, heightMm: 297 });
});
