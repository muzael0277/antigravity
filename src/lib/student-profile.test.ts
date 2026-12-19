import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GUARDIAN_RELATIONS,
  STUDENT_STATUSES,
  STUDENT_STATUS_LABELS,
  ageFromBirthDate,
  allowedNextStatuses,
  checkStatusChange,
  isCalendarYmd,
  isStudentStatus,
  normalizeTags,
  parseGuardianInput,
  parseNoteText,
  parseProfilePatch,
  requiresNoGroups,
} from './student-profile.ts';

const TODAY = '2026-12-19';

// ---------------------------------------------------------------------------
// Holat o'tishlari
// ---------------------------------------------------------------------------

test("holatlar ro'yxati va yorliqlari to'liq", () => {
  assert.deepEqual([...STUDENT_STATUSES], ['ACTIVE', 'TRIAL', 'GRADUATED', 'ARCHIVED']);
  for (const s of STUDENT_STATUSES) assert.ok(STUDENT_STATUS_LABELS[s].length > 0);
  assert.equal(isStudentStatus('ACTIVE'), true);
  assert.equal(isStudentStatus('active'), false);
  assert.equal(isStudentStatus(null), false);
});

test("o'tish jadvali: arxivdan faqat 'qayta tiklash' (ACTIVE)", () => {
  assert.deepEqual([...allowedNextStatuses('ARCHIVED')], ['ACTIVE']);
  assert.ok(allowedNextStatuses('ACTIVE').includes('ARCHIVED'));
  assert.ok(allowedNextStatuses('TRIAL').includes('ACTIVE'));
  assert.equal(allowedNextStatuses('TRIAL').includes('GRADUATED'), false);
  assert.equal(allowedNextStatuses('GRADUATED').includes('TRIAL'), false);
});

test('guruhdan chiqish talabi faqat bitirish va arxivlashda', () => {
  assert.equal(requiresNoGroups('GRADUATED'), true);
  assert.equal(requiresNoGroups('ARCHIVED'), true);
  assert.equal(requiresNoGroups('ACTIVE'), false);
  assert.equal(requiresNoGroups('TRIAL'), false);
});

test("checkStatusChange: yaroqsiz holat va o'sha holat", () => {
  const bad = checkStatusChange({ from: 'ACTIVE', to: 'DELETED', activeGroupCount: 0 });
  assert.equal(bad.ok, false);
  const same = checkStatusChange({ from: 'ACTIVE', to: 'ACTIVE', activeGroupCount: 0 });
  assert.equal(same.ok, false);
  if (!same.ok) assert.equal(same.status, 400);
});

test("checkStatusChange: ruxsat etilmagan o'tish 409", () => {
  const r = checkStatusChange({ from: 'ARCHIVED', to: 'GRADUATED', activeGroupCount: 0 });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.status, 409);
    assert.equal(r.code, 'BAD_TRANSITION');
  }
});

test('checkStatusChange: arxivlash sababi majburiy (kamida 3 belgi)', () => {
  for (const reason of [undefined, null, '', '  ', 'ab']) {
    const r = checkStatusChange({ from: 'ACTIVE', to: 'ARCHIVED', reason, activeGroupCount: 0 });
    assert.equal(r.ok, false, String(reason));
    if (!r.ok) assert.equal(r.code, 'REASON_REQUIRED');
  }
  const ok = checkStatusChange({ from: 'ACTIVE', to: 'ARCHIVED', reason: "  Boshqa shaharga   ko'chdi ", activeGroupCount: 0 });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.reason, "Boshqa shaharga ko'chdi");
});

test("checkStatusChange: sabab 300 belgidan uzun bo'lmasin", () => {
  const r = checkStatusChange({ from: 'ACTIVE', to: 'ARCHIVED', reason: 'x'.repeat(301), activeGroupCount: 0 });
  assert.equal(r.ok, false);
});

test("checkStatusChange: guruhi bor o'quvchini arxivlash/bitirish — 409 HAS_GROUPS", () => {
  for (const to of ['ARCHIVED', 'GRADUATED']) {
    const r = checkStatusChange({ from: 'ACTIVE', to, reason: 'sabab bor', activeGroupCount: 2 });
    assert.equal(r.ok, false, to);
    if (!r.ok) {
      assert.equal(r.status, 409);
      assert.equal(r.code, 'HAS_GROUPS');
      assert.match(r.error, /2 ta guruh/);
    }
  }
});

test("checkStatusChange: leaveGroups bilan o'tadi va guruhdan chiqarish talab qilinadi", () => {
  const r = checkStatusChange({ from: 'ACTIVE', to: 'GRADUATED', activeGroupCount: 2, leaveGroups: true });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.leaveGroups, true);
    assert.equal(r.to, 'GRADUATED');
    assert.equal(r.reason, null);
  }
});

test("checkStatusChange: guruhi yo'q bo'lsa leaveGroups kerak emas; sinov/faol holatlar guruhga bog'liq emas", () => {
  const a = checkStatusChange({ from: 'ACTIVE', to: 'ARCHIVED', reason: 'ketdi', activeGroupCount: 0, leaveGroups: true });
  assert.equal(a.ok, true);
  if (a.ok) assert.equal(a.leaveGroups, false);
  const b = checkStatusChange({ from: 'ACTIVE', to: 'TRIAL', activeGroupCount: 3 });
  assert.equal(b.ok, true);
  const c = checkStatusChange({ from: 'ARCHIVED', to: 'ACTIVE', activeGroupCount: 0 });
  assert.equal(c.ok, true);
  if (c.ok) assert.equal(c.reason, null);
});

// ---------------------------------------------------------------------------
// Teglar
// ---------------------------------------------------------------------------

test("normalizeTags: tozalash, # olib tashlash, takrorlarni o'chirish", () => {
  const r = normalizeTags(['  VIP ', '#vip', 'Aksiya   2026', '', 'AKSIYA 2026', '##Yangi']);
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.data, ['VIP', 'Aksiya 2026', 'Yangi']);
});

test("normalizeTags: vergul bilan ajratilgan matn va bo'sh qiymatlar", () => {
  const a = normalizeTags('a, b ,c,, a');
  assert.equal(a.ok && a.data.join('|'), 'a|b|c');
  const n = normalizeTags(null);
  assert.equal(n.ok && n.data.length, 0);
  const e = normalizeTags('');
  assert.equal(e.ok && e.data.length, 0);
});

test("normalizeTags: chegaralar va noto'g'ri turlar", () => {
  assert.equal(normalizeTags(['x'.repeat(31)]).ok, false);
  assert.equal(normalizeTags(['x'.repeat(30)]).ok, true);
  const many = Array.from({ length: 21 }, (_, i) => `t${i}`);
  assert.equal(normalizeTags(many).ok, false);
  assert.equal(normalizeTags(many.slice(0, 20)).ok, true);
  assert.equal(normalizeTags([1 as unknown as string]).ok, false);
  assert.equal(normalizeTags(5).ok, false);
  assert.equal(normalizeTags(['a\u0000b']).ok, false);
});

// ---------------------------------------------------------------------------
// Profil maydonlari
// ---------------------------------------------------------------------------

test("parseProfilePatch: yuborilmagan maydon o'zgarmaydi", () => {
  const r = parseProfilePatch({}, TODAY);
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.data, {});
});

test("parseProfilePatch: to'g'ri qiymatlar va bo'shlarni tozalash", () => {
  const r = parseProfilePatch(
    {
      gender: 'FEMALE',
      shift: 'EVENING',
      phone2: '90 123 45 67',
      address: '  Toshkent,   Chilonzor  ',
      school: '  ',
      gradeLevel: '7-sinf',
      registeredOn: '2026-01-05',
      tags: ['vip'],
    },
    TODAY
  );
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.data.gender, 'FEMALE');
    assert.equal(r.data.shift, 'EVENING');
    assert.equal(r.data.phone2, '+998901234567');
    assert.equal(r.data.address, 'Toshkent, Chilonzor');
    assert.equal(r.data.school, null);
    assert.equal(r.data.gradeLevel, '7-sinf');
    assert.equal(r.data.registeredOn, '2026-01-05');
    assert.deepEqual(r.data.tags, ['vip']);
  }
});

test("parseProfilePatch: null/bo'sh qiymat maydonni tozalaydi", () => {
  const r = parseProfilePatch({ gender: '', shift: null, phone2: '', registeredOn: '' }, TODAY);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.data.gender, null);
    assert.equal(r.data.shift, null);
    assert.equal(r.data.phone2, null);
    assert.equal(r.data.registeredOn, null);
  }
});

test("parseProfilePatch: noto'g'ri qiymatlar rad etiladi", () => {
  const cases: Array<Record<string, unknown>> = [
    { gender: 'X' },
    { shift: 'NIGHT' },
    { phone2: '12345' },
    { address: 'a'.repeat(201) },
    { school: 'a'.repeat(121) },
    { gradeLevel: 'a'.repeat(41) },
    { address: 5 },
    { registeredOn: '2026-13-01' },
    { registeredOn: '2026-02-30' }, // kalendarda yo'q sana
    { registeredOn: '2025-02-29' }, // kabisa yil emas
    { registeredOn: '2026-04-31' },
    { registeredOn: '2026-12-20' }, // kelajak
    { registeredOn: '1999-12-31' },
    { registeredOn: '05.01.2026' },
    { tags: 7 },
  ];
  for (const c of cases) assert.equal(parseProfilePatch(c, TODAY).ok, false, JSON.stringify(c));
});

test('parseProfilePatch: bugungi sana ruxsat etiladi', () => {
  assert.equal(parseProfilePatch({ registeredOn: TODAY }, TODAY).ok, true);
  assert.equal(parseProfilePatch({ registeredOn: '2024-02-29' }, TODAY).ok, true, 'kabisa yil kuni');
});

test('isCalendarYmd: faqat kalendarda mavjud sanalar', () => {
  for (const ok of ['2024-02-29', '2026-12-31', '2000-01-01']) assert.equal(isCalendarYmd(ok), true, ok);
  for (const bad of ['2026-02-30', '2025-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00', '2026-1-1', '', null, 5]) {
    assert.equal(isCalendarYmd(bad), false, String(bad));
  }
});

// ---------------------------------------------------------------------------
// Ota-ona kontaktlari
// ---------------------------------------------------------------------------

test('parseGuardianInput: yaratishda ism va telefon majburiy', () => {
  assert.equal(parseGuardianInput({ phone: '+998901234567' }, { partial: false }).ok, false);
  assert.equal(parseGuardianInput({ fullName: 'Ali' }, { partial: false }).ok, false);
  assert.equal(parseGuardianInput({ fullName: 'A', phone: '+998901234567' }, { partial: false }).ok, false);
  const ok = parseGuardianInput(
    { fullName: '  Karimov   Anvar ', relation: 'FATHER', phone: '90 123 45 67', isPrimary: true, workplace: 'Bank' },
    { partial: false }
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.data.fullName, 'Karimov Anvar');
    assert.equal(ok.data.relation, 'FATHER');
    assert.equal(ok.data.phone, '+998901234567');
    assert.equal(ok.data.isPrimary, true);
    assert.equal(ok.data.workplace, 'Bank');
  }
});

test("parseGuardianInput: standart qarindoshlik OTHER, noto'g'risi xato", () => {
  const r = parseGuardianInput({ fullName: 'Ali Valiyev', phone: '+998901234567' }, { partial: false });
  assert.equal(r.ok && r.data.relation, 'OTHER');
  assert.equal(
    parseGuardianInput({ fullName: 'Ali Valiyev', phone: '+998901234567', relation: 'UNCLE' }, { partial: false }).ok,
    false
  );
  assert.deepEqual([...GUARDIAN_RELATIONS], ['FATHER', 'MOTHER', 'GRANDPARENT', 'SIBLING', 'GUARDIAN', 'OTHER']);
});

test('parseGuardianInput: qisman tahrirlash faqat yuborilganini tekshiradi', () => {
  const r = parseGuardianInput({ workplace: 'Maktab' }, { partial: true });
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.data, { workplace: 'Maktab' });
  assert.equal(parseGuardianInput({ phone: '' }, { partial: true }).ok, false);
  assert.equal(parseGuardianInput({ fullName: ' ' }, { partial: true }).ok, false);
  const clear = parseGuardianInput({ phone2: '' }, { partial: true });
  assert.equal(clear.ok && clear.data.phone2, null);
});

// ---------------------------------------------------------------------------
// Izohlar va yosh
// ---------------------------------------------------------------------------

test('parseNoteText: tozalash va chegaralar', () => {
  const r = parseNoteText('  Birinchi   qator\r\n\n\n\nIkkinchi  ');
  assert.equal(r.ok && r.data, 'Birinchi qator\n\nIkkinchi');
  assert.equal(parseNoteText('   ').ok, false);
  assert.equal(parseNoteText(5).ok, false);
  assert.equal(parseNoteText('x'.repeat(2001)).ok, false);
  assert.equal(parseNoteText('x'.repeat(2000)).ok, true);
  assert.equal(parseNoteText('a\u0000b').ok, false);
});

test("ageFromBirthDate: tug'ilgan kun o'tmagan bo'lsa bir yosh kam", () => {
  assert.equal(ageFromBirthDate('2014-12-19', TODAY), 12);
  assert.equal(ageFromBirthDate('2014-12-20', TODAY), 11);
  assert.equal(ageFromBirthDate('2026-12-19', TODAY), 0);
  assert.equal(ageFromBirthDate('2027-01-01', TODAY), null);
  assert.equal(ageFromBirthDate(null, TODAY), null);
  assert.equal(ageFromBirthDate('xx', TODAY), null);
});
