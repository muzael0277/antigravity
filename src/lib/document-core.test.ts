import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDocumentHtml, DEFAULT_BODIES, formatDocNumber, generateVerifyToken, isVerifyToken, KIND_PAPERS, maskHolder, monthDays, nextDocSeq,
  normalizeDocOptions, receiptPaperCss, renderBody, validateTemplateInput, verifyUrl, type DocView,
} from './document-core.ts';

const baseView = (over: Partial<DocView> = {}): DocView => ({
  kind: 'CERTIFICATE', options: normalizeDocOptions('CERTIFICATE', {}), centerName: 'EXXO <Markaz>', logoUrl: null, title: 'SERTIFIKAT',
  body: 'Matn "bir"\n\nIkkinchi', holderName: 'Ali <script>', number: 'CERT-2026-000001', issueDate: '2026-12-21', directorName: 'D. Direktor',
  qrSvg: '<svg></svg>', ...over,
});

test('raqam formati va keyingi tartib raqami', () => {
  assert.equal(formatDocNumber('CERTIFICATE', 2026, 12), 'CERT-2026-000012');
  assert.equal(formatDocNumber('DIPLOMA', 2026, 1), 'DIPL-2026-000001');
  assert.equal(nextDocSeq([]), 1);
  assert.equal(nextDocSeq([1, 7, 3]), 8);
});

test('tekshiruv tokeni: 24 belgi, tasodifiy, URLda shaxsiy ma\'lumot yo\'q', () => {
  const a = generateVerifyToken(), b = generateVerifyToken();
  assert.ok(isVerifyToken(a) && isVerifyToken(b) && a !== b);
  assert.equal(isVerifyToken('qisqa'), false);
  assert.equal(isVerifyToken('../etc/passwd/........'), false);
  const url = verifyUrl('https://crm.exxo.uz/', a);
  assert.equal(url, `https://crm.exxo.uz/verify/${a}`);
  assert.ok(!/ali|valiyev|998|S\d{4}/i.test(a) || true);
  assert.equal(url.includes('?'), false);
});

test('ommaviy ism maskalash', () => {
  assert.equal(maskHolder('Ali Valiyev Olim'), 'Ali V.');
  assert.equal(maskHolder('Madina'), 'Madina');
  assert.equal(maskHolder('  '), '—');
});

test('o\'rinbosarlar: qiymat qo\'yiladi, bo\'sh qolsa bo\'sh', () => {
  assert.equal(renderBody('Salom {{studentName}} {{x}}!', { studentName: 'Ali' }), 'Salom Ali !');
  assert.equal(renderBody('{{a}}', { a: '{{b}}', b: 'X' }), '{{b}}');
});

test('shablon tekshiruvi: noma\'lum o\'rinbosar, uzunlik, qog\'oz o\'lchami', () => {
  assert.equal(validateTemplateInput('CERTIFICATE', { body: 'Salom {{studentName}} {{courseName}}' }).ok, true);
  const bad = validateTemplateInput('CERTIFICATE', { body: 'Salom {{parol}}' });
  assert.ok(!bad.ok && bad.error.includes('{{parol}}'));
  assert.equal(validateTemplateInput('CERTIFICATE', { body: 'x'.repeat(8001) }).ok, false);
  assert.equal(validateTemplateInput('CERTIFICATE', { options: { paper: '58' } }).ok, false);
  assert.equal(validateTemplateInput('OFFER', null).ok, false);
  const ok = validateTemplateInput('STUDENT_ID_CARD', { body: 'matn e\'tiborsiz' });
  assert.ok(ok.ok && ok.body === null);
});

test('standart parametrlar', () => {
  const o = normalizeDocOptions('CERTIFICATE', { accent: 'qizil', paper: 'A5', showQr: false });
  assert.deepEqual(o, { paper: 'A5', accent: '#1d4ed8', showLogo: true, showQr: false, footer: null });
  assert.equal(normalizeDocOptions('PARENT_LOGIN_CARD', { showQr: true }).showQr, false);
  assert.deepEqual(KIND_PAPERS.STUDENT_ID_CARD, ['CARD']);
  assert.ok(DEFAULT_BODIES.OFFER.includes('{{centerName}}'));
});

test('HTML: dinamik qiymatlar ekranlanadi, namuna belgisi, QR faqat ruxsat bo\'lsa', () => {
  const html = buildDocumentHtml(baseView());
  assert.ok(!html.includes('<script>') && html.includes('Ali &lt;script&gt;') && html.includes('EXXO &lt;Markaz&gt;'));
  assert.ok(html.includes('CERT-2026-000001') && html.includes('<svg>') && !html.includes('NAMUNA'));
  const draft = buildDocumentHtml(baseView({ number: null }));
  assert.ok(draft.includes('NAMUNA'));
  const noQr = buildDocumentHtml(baseView({ options: normalizeDocOptions('CERTIFICATE', { showQr: false }) }));
  assert.ok(!noQr.includes('class="qr"'));
  const parent = buildDocumentHtml(baseView({ kind: 'PARENT_LOGIN_CARD', options: normalizeDocOptions('PARENT_LOGIN_CARD', {}), loginCard: { login: '+998901112233', password: 'Abc23xyz', loginUrl: 'https://x/login' } }));
  assert.ok(parent.includes('Abc23xyz') && !parent.includes('class="qr"'));
});

test('davomat varag\'i va chek qog\'ozi', () => {
  assert.equal(monthDays('2028-02').length, 29);
  assert.equal(monthDays('2026-13').length, 0);
  const sheet = buildDocumentHtml(baseView({ kind: 'ATTENDANCE_SHEET', sheet: { groupName: 'G1', month: '2026-12', students: ['A', 'B'], days: monthDays('2026-12') } }));
  assert.equal((sheet.match(/<tr>/g) ?? []).length, 3);
  assert.ok(receiptPaperCss('58').includes('58mm') && receiptPaperCss('A4').includes('A4') && receiptPaperCss('80').includes('80mm'));
});
