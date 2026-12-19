import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FORM_CONFIG,
  DEFAULT_STAGES,
  generateApiKey,
  hashApiKey,
  isValidSlug,
  normalizeTags,
  parseBearer,
  parseFollowUp,
  parseFormConfig,
  parseKeyInput,
  parseStageInput,
  parseSubmission,
  parseUtm,
  phoneTail,
  samePhone,
  stageRemovalBlock,
} from './lead-core.ts';

test('phoneTail/samePhone: format farqi hisobga olinmaydi', () => {
  assert.equal(phoneTail('+998 90 123-45-67'), '901234567');
  assert.equal(samePhone('+998901234567', '90 123 45 67'), true);
  assert.equal(samePhone('+998901234567', '+998901234568'), false);
  assert.equal(samePhone('123', '123'), false); // juda qisqa
  assert.equal(samePhone(null, undefined), false);
});

test('DEFAULT_STAGES: eski 5 ta holatning har biri bir martadan', () => {
  assert.deepEqual(DEFAULT_STAGES.map((s) => s.baseStatus), ['NEW', 'CONTACTED', 'TRIAL', 'ENROLLED', 'LOST']);
});

test('parseStageInput: yaratishda nom va tur majburiy, tahrirda ixtiyoriy', () => {
  assert.equal(parseStageInput({ name: '  ' }, false).ok, false);
  assert.equal(parseStageInput({ name: 'Telefon qilindi' }, false).ok, false); // tur yo'q
  const ok = parseStageInput({ name: 'Telefon  qilindi', baseStatus: 'CONTACTED', color: 'info', position: 2 }, false);
  assert.equal(ok.ok && ok.data.name, 'Telefon qilindi');
  assert.equal(parseStageInput({ baseStatus: 'WAT' }, true).ok, false);
  assert.equal(parseStageInput({ color: 'pink' }, true).ok, false);
  assert.equal(parseStageInput({ isActive: false }, true).ok, true);
  assert.equal(parseStageInput({ position: -1 }, true).ok, false);
});

test("stageRemovalBlock: lidi bor yoki oxirgi tur bosqichini olib bo'lmaydi", () => {
  const st = [
    { id: 'n1', baseStatus: 'NEW' as const, isActive: true },
    { id: 'c1', baseStatus: 'CONTACTED' as const, isActive: true },
    { id: 'c2', baseStatus: 'CONTACTED' as const, isActive: true },
    { id: 'w1', baseStatus: 'ENROLLED' as const, isActive: true },
    { id: 'l1', baseStatus: 'LOST' as const, isActive: true },
    { id: 'l2', baseStatus: 'LOST' as const, isActive: true },
  ];
  assert.match(stageRemovalBlock(st, 'c1', 3) ?? '', /3 ta lid/);
  assert.equal(stageRemovalBlock(st, 'c1', 0), null);
  assert.match(stageRemovalBlock(st, 'n1', 0) ?? '', /kamida bitta/);
  assert.match(stageRemovalBlock(st, 'w1', 0) ?? '', /kamida bitta/);
  assert.equal(stageRemovalBlock(st, 'l1', 0), null); // ikkinchisi bor
  assert.equal(stageRemovalBlock(st, 'nope', 0), 'Bosqich topilmadi');
});

test('normalizeTags: bo\'sh, takror va uzun teglar tozalanadi, 10 tadan oshmaydi', () => {
  const r = normalizeTags([' VIP ', 'vip', '', 'Qayta  murojaat', 5]);
  assert.deepEqual(r.ok && r.data, ['VIP', 'Qayta murojaat', '5']);
  assert.equal(normalizeTags('x').ok, false);
  assert.equal(normalizeTags(Array.from({ length: 11 }, (_, i) => `t${i}`)).ok, false);
  const long = normalizeTags(['a'.repeat(50)]);
  assert.equal(long.ok && long.data[0].length, 30);
});

test('parseFollowUp: o\'tmish, noto\'g\'ri va juda uzoq vaqt rad etiladi; null olib tashlaydi', () => {
  const now = new Date('2026-12-19T10:00:00Z');
  assert.equal(parseFollowUp({ followUpAt: '2026-12-18T10:00:00Z' }, now).ok, false);
  assert.equal(parseFollowUp({ followUpAt: 'kecha' }, now).ok, false);
  assert.equal(parseFollowUp({ followUpAt: '2028-01-01T00:00:00Z' }, now).ok, false);
  const ok = parseFollowUp({ followUpAt: '2026-12-20T09:00:00Z', followUpNote: '  Qayta  qo\'ng\'iroq ' }, now);
  assert.equal(ok.ok && ok.data.followUpAt?.toISOString(), '2026-12-20T09:00:00.000Z');
  assert.equal(ok.ok && ok.data.followUpNote, "Qayta qo'ng'iroq");
  const clear = parseFollowUp({ followUpAt: null, followUpNote: 'x' }, now);
  assert.deepEqual(clear.ok && clear.data, { followUpAt: null, followUpNote: null });
  assert.deepEqual(parseFollowUp({}, now).ok && parseFollowUp({}, now), { ok: true, data: {} });
});

test('parseUtm: ikkala yozuv shakli, uzunlik chegarasi', () => {
  const u = parseUtm({ utm_source: 'instagram', utmCampaign: 'yoz-2026', utm_medium: ' cpc ', utm_term: 'x'.repeat(300), referrer: 'https://t.me/x' });
  assert.equal(u.utmSource, 'instagram');
  assert.equal(u.utmCampaign, 'yoz-2026');
  assert.equal(u.utmMedium, 'cpc');
  assert.equal(u.utmTerm?.length, 100);
  assert.equal(u.utmContent, null);
  assert.equal(u.referrer, 'https://t.me/x');
});

test('parseFormConfig: standart sozlama, noto\'g\'ri rejim, maxsus maydonlar', () => {
  const d = parseFormConfig({});
  assert.deepEqual(d.ok && d.data, DEFAULT_FORM_CONFIG);
  assert.equal(parseFormConfig({ standard: { course: 'maybe' } }).ok, false);
  const ok = parseFormConfig({
    standard: { branch: 'required' },
    custom: [
      { key: 'age', label: 'Yosh', type: 'number', required: true },
      { key: 'level', label: 'Daraja', type: 'select', options: ['A1', 'A2', ''] },
    ],
  });
  assert.equal(ok.ok && ok.data.standard.branch, 'required');
  assert.deepEqual(ok.ok && ok.data.custom[1].options, ['A1', 'A2']);
  assert.equal(parseFormConfig({ custom: [{ key: 'Age', label: 'x', type: 'text' }] }).ok, false); // katta harf
  assert.equal(parseFormConfig({ custom: [{ key: 'a', label: 'x', type: 'text' }, { key: 'a', label: 'y', type: 'text' }] }).ok, false);
  assert.equal(parseFormConfig({ custom: [{ key: 'a', label: 'x', type: 'select', options: ['faqat bitta'] }] }).ok, false);
  assert.equal(parseFormConfig({ custom: [{ key: 'a', label: 'x', type: 'file' }] }).ok, false);
  assert.equal(parseFormConfig({ custom: Array.from({ length: 9 }, (_, i) => ({ key: `k${i}`, label: 'x', type: 'text' })) }).ok, false);
});

test('parseSubmission: majburiy maydonlar va forma sozlamasi', () => {
  assert.equal(parseSubmission({ phone: '901234567' }).ok, false);
  assert.equal(parseSubmission({ fullName: 'A', phone: '901234567' }).ok, false);
  assert.equal(parseSubmission({ fullName: 'Aziz Karimov' }).ok, false);
  const cfg = parseFormConfig({ standard: { course: 'required', branch: 'off', comment: 'off' } });
  assert.ok(cfg.ok);
  if (!cfg.ok) return;
  assert.match((parseSubmission({ fullName: 'Aziz', phone: '1' }, cfg.data) as { error: string }).error ?? '', /Kursni tanlang/);
  const r = parseSubmission({ fullName: 'Aziz Karimov', phone: '90 123 45 67', courseName: 'IELTS', branch: 'Chilonzor', comment: 'salom', utm_source: 'ig' }, cfg.data);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.data.courseName, 'IELTS');
  assert.equal(r.data.branchName, null); // "off" maydon e'tiborsiz
  assert.equal(r.data.notes, null);
  assert.equal(r.data.utm.utmSource, 'ig');
});

test('parseSubmission: maxsus maydonlar sozlamaga qarab tekshiriladi', () => {
  const cfg = parseFormConfig({
    custom: [
      { key: 'age', label: 'Yosh', type: 'number', required: true },
      { key: 'level', label: 'Daraja', type: 'select', options: ['A1', 'A2'] },
      { key: 'note', label: 'Eslatma', type: 'text' },
    ],
  });
  assert.ok(cfg.ok);
  if (!cfg.ok) return;
  const base = { fullName: 'Aziz Karimov', phone: '901234567' };
  assert.equal(parseSubmission({ ...base, customFields: {} }, cfg.data).ok, false); // yosh majburiy
  assert.equal(parseSubmission({ ...base, customFields: { age: 'o\'n' } }, cfg.data).ok, false);
  assert.equal(parseSubmission({ ...base, customFields: { age: 12, level: 'C9' } }, cfg.data).ok, false);
  const ok = parseSubmission({ ...base, customFields: { age: '12', level: 'A2', hack: 'x' } }, cfg.data);
  assert.deepEqual(ok.ok && ok.data.customFields, { age: 12, level: 'A2' }); // noma'lum kalit tashlanadi
});

test('parseSubmission (API): maxsus maydonlar cheklangan', () => {
  const r = parseSubmission({ fullName: 'Aziz Karimov', phone: '901234567', customFields: { grade: 9, school: '12-maktab', x: null } });
  assert.deepEqual(r.ok && r.data.customFields, { grade: 9, school: '12-maktab' });
  assert.equal(parseSubmission({ fullName: 'Aziz Karimov', phone: '901234567', customFields: { '1bad': 'x' } }).ok, false);
  assert.equal(parseSubmission({ fullName: 'Aziz Karimov', phone: '901234567', customFields: { a: { b: 1 } } }).ok, false);
  const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, i]));
  assert.equal(parseSubmission({ fullName: 'Aziz Karimov', phone: '901234567', customFields: many }).ok, false);
});

test('isValidSlug', () => {
  assert.equal(isValidSlug('yoz-kursi-2026'), true);
  assert.equal(isValidSlug('Yoz'), false);
  assert.equal(isValidSlug('a'), false);
  assert.equal(isValidSlug('-ab'), false);
  assert.equal(isValidSlug('ab-'), false);
  assert.equal(isValidSlug('a_b'), false);
  assert.equal(isValidSlug(undefined), false);
});

test("API kalit: prefiks, xesh, har safar noyob; Bearer ajratish", () => {
  const a = generateApiKey();
  const b = generateApiKey();
  assert.ok(a.key.startsWith('exxo_lk_'));
  assert.notEqual(a.key, b.key);
  assert.equal(a.hash, hashApiKey(a.key));
  assert.equal(a.hash.length, 64);
  assert.ok(a.key.startsWith(a.prefix));
  assert.ok(!a.prefix.includes(a.key.slice(-10)));
  assert.equal(parseBearer(`Bearer ${a.key}`), a.key);
  assert.equal(parseBearer(`bearer ${a.key}`), a.key);
  assert.equal(parseBearer('Bearer abc'), null); // prefikssiz
  assert.equal(parseBearer(a.key), null);
  assert.equal(parseBearer(null), null);
});

test('parseKeyInput', () => {
  assert.equal(parseKeyInput({}).ok, false);
  const ok = parseKeyInput({ name: ' Reklama sayti ' });
  assert.deepEqual(ok.ok && ok.data, { name: 'Reklama sayti', rateLimitPerMin: 60 });
  assert.equal(parseKeyInput({ name: 'x', rateLimitPerMin: 0 }).ok, false);
  assert.equal(parseKeyInput({ name: 'x', rateLimitPerMin: 601 }).ok, false);
  assert.equal(parseKeyInput({ name: 'x', rateLimitPerMin: 100 }).ok, true);
});
