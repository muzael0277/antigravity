import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dedupeKey,
  formatMoney,
  isBirthday,
  isDebtDay,
  isValidBirthDate,
  parseAudience,
  parseDaysOfMonth,
  renderTemplate,
  smsInfo,
  smsPhone,
  smsSafeText,
  unknownVars,
} from './sms-core.ts';

test("shablon o'zgaruvchilari almashtiriladi", () => {
  const out = renderTemplate("{school}: {student}, qarz {debt} so'm, balans {balance}. {date}", {
    school: 'LX',
    student: 'Ali Valiyev',
    debt: 120000,
    balance: -120000,
    date: '2026-12-14',
  });
  assert.equal(out, "LX: Ali Valiyev, qarz 120 000 so'm, balans -120 000. 2026-12-14");
});

test("noma'lum o'zgaruvchi o'zgarmaydi, bo'sh qiymat bo'sh satr", () => {
  assert.equal(renderTemplate('Salom {ism} {group}!', { group: null }), 'Salom {ism} !');
  assert.deepEqual(unknownVars('{ism} {student} {ism} {x1}'), ['ism', 'x1']);
});

test('pul formati', () => {
  assert.equal(formatMoney(0), '0');
  assert.equal(formatMoney(1500), '1 500');
  assert.equal(formatMoney(1234567), '1 234 567');
  assert.equal(formatMoney(-50000), '-50 000');
});

test('lotin SMS: 160 / 153 belgi', () => {
  assert.equal(smsInfo('').parts, 0);
  assert.deepEqual(smsInfo('a'.repeat(160)), { encoding: 'GSM7', chars: 160, parts: 1, perPart: 160, remaining: 0 });
  const two = smsInfo('a'.repeat(161));
  assert.equal(two.parts, 2);
  assert.equal(two.perPart, 153);
  assert.equal(smsInfo('a'.repeat(306)).parts, 2);
  assert.equal(smsInfo('a'.repeat(307)).parts, 3);
});

test('GSM kengaytma belgilari 2 ta hisoblanadi', () => {
  const info = smsInfo('€'.repeat(80));
  assert.equal(info.encoding, 'GSM7');
  assert.equal(info.chars, 160);
  assert.equal(info.parts, 1);
});

test('kirill / unicode SMS: 70 / 67 belgi', () => {
  assert.equal(smsInfo('я'.repeat(70)).parts, 1);
  assert.equal(smsInfo('я'.repeat(70)).encoding, 'UCS2');
  assert.equal(smsInfo('я'.repeat(71)).parts, 2);
  assert.equal(smsInfo('я'.repeat(134)).parts, 2);
  assert.equal(smsInfo('я'.repeat(135)).parts, 3);
  // bitta kirill harf butun xabarni unicode qiladi
  assert.equal(smsInfo('a'.repeat(100) + 'ж').parts, 2);
});

test("o'zbek apostroflari oddiy ' ga almashtiriladi (160 belgi saqlanadi)", () => {
  const raw = "Oʻquvchi gʻalaba qozondi “zoʻr”";
  assert.equal(smsInfo(raw).encoding, 'UCS2');
  const safe = smsSafeText(raw);
  assert.equal(safe, "O'quvchi g'alaba qozondi \"zo'r\"");
  assert.equal(smsInfo(safe).encoding, 'GSM7');
});

test('telefon Eskiz formatiga', () => {
  assert.equal(smsPhone('+998 90 123-45-67'), '998901234567');
  assert.equal(smsPhone('901234567'), '998901234567');
  assert.equal(smsPhone('12345'), null);
  assert.equal(smsPhone(null), null);
});

test('takrorlanmas kalit', () => {
  assert.equal(
    dedupeKey({ centerId: 'c1', event: 'DEBT', ref: '2026-12-14', recipient: 'u1', channel: 'SMS' }),
    'c1:DEBT:2026-12-14:u1:SMS'
  );
});

test('oy kunlari', () => {
  assert.deepEqual(parseDaysOfMonth(''), []);
  assert.deepEqual(parseDaysOfMonth('20, 5,5'), [5, 20]);
  assert.equal(parseDaysOfMonth('0'), null);
  assert.equal(parseDaysOfMonth('32'), null);
  assert.equal(parseDaysOfMonth('abc'), null);
  assert.equal(isDebtDay([], '2026-12-14'), true);
  assert.equal(isDebtDay([5, 20], '2026-12-05'), true);
  assert.equal(isDebtDay([5, 20], '2026-12-06'), false);
  // 31 yo'q oyda oxirgi kunda
  assert.equal(isDebtDay([31], '2026-11-30'), true);
  assert.equal(isDebtDay([31], '2026-11-29'), false);
  assert.equal(isDebtDay([30], '2027-02-28'), true);
});

test("tug'ilgan kun", () => {
  assert.equal(isBirthday('2010-12-14', '2026-12-14'), true);
  assert.equal(isBirthday('2010-12-15', '2026-12-14'), false);
  assert.equal(isBirthday(null, '2026-12-14'), false);
  assert.equal(isBirthday('2008-02-29', '2027-02-28'), true);
  assert.equal(isBirthday('2008-02-29', '2028-02-28'), false);
  assert.equal(isBirthday('2008-02-29', '2028-02-29'), true);
  assert.equal(isValidBirthDate('2010-02-30', '2026-12-14'), false);
  assert.equal(isValidBirthDate('2010-02-28', '2026-12-14'), true);
  assert.equal(isValidBirthDate('2027-01-01', '2026-12-14'), false);
});

test('auditoriya tekshiruvi', () => {
  assert.equal(parseAudience({ type: 'x' }).ok, false);
  assert.equal(parseAudience({ type: 'groups', groupIds: [] }).ok, false);
  const r = parseAudience({ type: 'leads', leadStatuses: ['NEW', 'BAD', 'NEW'] });
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.audience.leadStatuses, ['NEW']);
  const d = parseAudience({ type: 'debtors', minDebt: '-5' });
  assert.ok(d.ok && d.audience.minDebt === 0);
});

// ---------------------------------------------------------------------------
// Phase 18
// ---------------------------------------------------------------------------
import {
  DAILY_EVENTS, DEFAULT_TEXTS as DT18, EVENT_HINTS as EH18, EVENT_LABELS as EL18, MAX_RETRY_ATTEMPTS, MESSAGE_EVENTS as ME18,
  addDaysYmd, inQuietHours, isRetryable, parseDaysBefore, parseQuiet, previewText, tashkentHm, unknownVars as UV18,
} from './sms-core.ts';

test('P18: har bir hodisada nom, izoh va ikkala matn bor; matnlarda noma\'lum o\'zgaruvchi yo\'q', () => {
  assert.ok(ME18.length >= 13);
  for (const e of ME18) {
    assert.ok(EL18[e] && EH18[e], e);
    assert.deepEqual(UV18(DT18[e].student), [], e);
    assert.deepEqual(UV18(DT18[e].parent), [], e);
  }
  assert.ok(DAILY_EVENTS.every((e) => (ME18 as readonly string[]).includes(e)));
});

test('P18: jim soatlar (yarim tundan o\'tadigan oraliq ham)', () => {
  assert.equal(inQuietHours('23:30', '22:00', '08:00'), true);
  assert.equal(inQuietHours('03:00', '22:00', '08:00'), true);
  assert.equal(inQuietHours('08:00', '22:00', '08:00'), false);
  assert.equal(inQuietHours('12:00', '22:00', '08:00'), false);
  assert.equal(inQuietHours('13:00', '13:00', '15:00'), true);
  assert.equal(inQuietHours('15:00', '13:00', '15:00'), false);
  assert.equal(inQuietHours('12:00', null, null), false);
  assert.equal(inQuietHours('12:00', '10:00', '10:00'), false);
});

test('P18: jim soat kiritishi tekshiriladi', () => {
  assert.deepEqual(parseQuiet('', ''), { ok: true, from: null, to: null });
  assert.deepEqual(parseQuiet('22:00', '08:00'), { ok: true, from: '22:00', to: '08:00' });
  assert.equal(parseQuiet('22:00', '').ok, false);
  assert.equal(parseQuiet('25:00', '08:00').ok, false);
  assert.equal(parseQuiet('08:00', '08:00').ok, false);
});

test('P18: Toshkent vaqti (UTC+5)', () => {
  assert.equal(tashkentHm(new Date('2026-12-21T19:30:00Z')), '00:30');
  assert.equal(tashkentHm(new Date('2026-12-21T03:05:00Z')), '08:05');
});

test('P18: qayta urinish qoidasi', () => {
  assert.equal(isRetryable({ status: 'FAILED', error: 'Provayder xatosi', attempts: 0 }), true);
  assert.equal(isRetryable({ status: 'FAILED', error: 'Provayder xatosi', attempts: MAX_RETRY_ATTEMPTS }), false);
  assert.equal(isRetryable({ status: 'FAILED', error: "Telefon raqami yo'q", attempts: 0 }), false);
  assert.equal(isRetryable({ status: 'SENT', error: null, attempts: 0 }), false);
  assert.equal(isRetryable({ status: 'FAILED', error: null, attempts: 1 }), true);
});

test('P18: necha kun oldin va sana arifmetikasi', () => {
  assert.equal(parseDaysBefore(''), null);
  assert.equal(parseDaysBefore('3'), 3);
  assert.ok(Number.isNaN(parseDaysBefore('31')));
  assert.ok(Number.isNaN(parseDaysBefore('1.5')));
  assert.equal(addDaysYmd('2026-12-30', 3), '2027-01-02');
  assert.equal(addDaysYmd('2026-03-01', -1), '2026-02-28');
});

test('P18: ko\'rib chiqish va SMS hajmi', () => {
  const p = previewText(DT18.TRIAL_REMINDER.student);
  assert.ok(p.text.includes('Ali Valiyev') && p.text.includes('15:00') && !p.text.includes('{'));
  assert.equal(p.sms.parts, 1);
  const long = previewText('x'.repeat(200));
  assert.equal(long.sms.parts, 2);
  assert.deepEqual(previewText('Salom {ism}').unknown, ['ism']);
});
