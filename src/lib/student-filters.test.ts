import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STUDENT_FILTERS,
  STUDENT_FILTER_LABELS,
  compareStudents,
  countByFilter,
  isStudentFilter,
  isStudentSort,
  matchesFilter,
  matchesQuery,
  paginate,
  type StudentFacts,
  type StudentFilter,
} from './student-filters.ts';

const facts = (over: Partial<StudentFacts> = {}): StudentFacts => ({
  status: 'ACTIVE',
  activeGroups: 1,
  frozenGroups: 0,
  hasDiscount: false,
  balance: 0,
  ...over,
});

const inFilters = (s: StudentFacts): StudentFilter[] => STUDENT_FILTERS.filter((f) => matchesFilter(f, s));

test('filtrlar ro\'yxati talabdagi 9 ta va hammasining yorlig\'i bor', () => {
  assert.equal(STUDENT_FILTERS.length, 9);
  for (const f of STUDENT_FILTERS) assert.ok(STUDENT_FILTER_LABELS[f].length > 0);
  assert.equal(isStudentFilter('DEBTORS'), true);
  assert.equal(isStudentFilter('debtors'), false);
  assert.equal(isStudentFilter(undefined), false);
});

test("oddiy o'qiyotgan o'quvchi: Hammasi + Faol o'qiyotgan", () => {
  assert.deepEqual(inFilters(facts()), ['ALL', 'STUDYING']);
});

test("guruhsiz faol o'quvchi: Hammasi + Guruhsiz", () => {
  assert.deepEqual(inFilters(facts({ activeGroups: 0 })), ['ALL', 'NO_GROUP']);
});

test("sinov davridagi o'quvchi: guruhsiz bo'lsa Hammasi + Guruhsiz + Sinov", () => {
  assert.deepEqual(inFilters(facts({ status: 'TRIAL', activeGroups: 0 })), ['ALL', 'NO_GROUP', 'TRIAL']);
  // sinovda, guruhi bor: "Faol o'qiyotgan" emas (u faqat O'qiyapti holati uchun)
  assert.deepEqual(inFilters(facts({ status: 'TRIAL', activeGroups: 1 })), ['ALL', 'TRIAL']);
});

test("barcha guruhlarida muzlatilgan o'quvchi: Faol o'qiyotganlarga kirmaydi", () => {
  assert.deepEqual(inFilters(facts({ activeGroups: 2, frozenGroups: 2 })), ['ALL', 'FROZEN']);
  // bittasi muzlatilgan, ikkinchisida o'qiyapti: ikkalasiga ham kiradi
  assert.deepEqual(inFilters(facts({ activeGroups: 2, frozenGroups: 1 })), ['ALL', 'STUDYING', 'FROZEN']);
});

test('chegirmali va qarzdor', () => {
  assert.deepEqual(inFilters(facts({ hasDiscount: true, balance: -50000 })), ['ALL', 'STUDYING', 'DISCOUNTED', 'DEBTORS']);
});

test("balans 0 yoki musbat — qarzdor emas; balans noma'lum (null) — qarzdorlar filtriga kirmaydi", () => {
  assert.equal(matchesFilter('DEBTORS', facts({ balance: 0 })), false);
  assert.equal(matchesFilter('DEBTORS', facts({ balance: 1 })), false);
  assert.equal(matchesFilter('DEBTORS', facts({ balance: -1 })), true);
  assert.equal(matchesFilter('DEBTORS', facts({ balance: null })), false);
});

test("bitirgan o'quvchi: Hammasi + Bitirganlar", () => {
  assert.deepEqual(inFilters(facts({ status: 'GRADUATED', activeGroups: 0 })), ['ALL', 'GRADUATED']);
});

test("arxivdagi o'quvchi: faqat Arxiv (Hammasiga kirmaydi); qidiruvda includeArchived bilan Hammasiga kiradi", () => {
  const s = facts({ status: 'ARCHIVED', activeGroups: 0 });
  assert.deepEqual(inFilters(s), ['ARCHIVED']);
  assert.equal(matchesFilter('ALL', s, { includeArchived: true }), true);
});

test("arxivdagi o'quvchi qarzi bo'lsa Qarzdorlar filtrida ko'rinadi (qarz holatdan qat'i nazar qarz)", () => {
  const s = facts({ status: 'ARCHIVED', activeGroups: 0, balance: -120000 });
  assert.deepEqual(inFilters(s), ['DEBTORS', 'ARCHIVED']);
  // arxivdagi o'quvchi chegirmali/muzlatilgan sifatida sanalmaydi
  assert.equal(matchesFilter('DISCOUNTED', facts({ status: 'ARCHIVED', hasDiscount: true }) ), false);
  assert.equal(matchesFilter('FROZEN', facts({ status: 'ARCHIVED', frozenGroups: 1 })), false);
});

test("countByFilter: sonlar ro'yxatdagi mos o'quvchilar soniga teng", () => {
  const rows: StudentFacts[] = [
    facts(), // ALL, STUDYING
    facts({ activeGroups: 0 }), // ALL, NO_GROUP
    facts({ status: 'TRIAL', activeGroups: 0 }), // ALL, NO_GROUP, TRIAL
    facts({ activeGroups: 1, frozenGroups: 1, hasDiscount: true }), // ALL, FROZEN, DISCOUNTED
    facts({ balance: -1000 }), // ALL, STUDYING, DEBTORS
    facts({ status: 'GRADUATED', activeGroups: 0 }), // ALL, GRADUATED
    facts({ status: 'ARCHIVED', activeGroups: 0, balance: -5 }), // DEBTORS, ARCHIVED
  ];
  const c = countByFilter(rows);
  assert.deepEqual(c, {
    ALL: 6,
    STUDYING: 2,
    NO_GROUP: 2,
    TRIAL: 1,
    FROZEN: 1,
    DISCOUNTED: 1,
    DEBTORS: 2,
    GRADUATED: 1,
    ARCHIVED: 1,
  });
  for (const f of STUDENT_FILTERS) {
    assert.equal(rows.filter((r) => matchesFilter(f, r)).length, c[f], f);
  }
});

test("matchesQuery: ism, ID, teg, email va telefon bo'yicha", () => {
  const s = {
    fullName: 'Karimov Anvar',
    phone: '+998901234567',
    phone2: '+998935550011',
    email: 'anvar@example.com',
    studentCode: 'GL4821',
    tags: ['VIP', 'Aksiya'],
  };
  assert.equal(matchesQuery(s, ''), true);
  assert.equal(matchesQuery(s, '  '), true);
  assert.equal(matchesQuery(s, 'karimov'), true);
  assert.equal(matchesQuery(s, 'ANVAR kar'), true); // har bir so'z topilishi kerak
  assert.equal(matchesQuery(s, 'anvar valiyev'), false);
  assert.equal(matchesQuery(s, 'gl4821'), true);
  assert.equal(matchesQuery(s, 'vip'), true);
  assert.equal(matchesQuery(s, 'example.com'), true);
  assert.equal(matchesQuery(s, '+998 90 123 45 67'), true); // bo'shliqli telefon yozuvi
  assert.equal(matchesQuery(s, '(90) 123-45-67'), true);
  assert.equal(matchesQuery(s, '+998 90 999'), false);
  assert.equal(matchesQuery(s, 'karimov 90123'), true); // ism + telefon bo'lagi
  assert.equal(matchesQuery(s, '901234567'), true);
  // ikki telefon raqami chegarasida tasodifiy mos kelish yo'q
  assert.equal(matchesQuery(s, '9879893'), false);
  assert.equal(matchesQuery(s, '+998901234567'), true);
  assert.equal(matchesQuery(s, '935550011'), true); // qo'shimcha telefon
  assert.equal(matchesQuery(s, '12'), false); // 3 raqamdan qisqa raqam telefon bo'yicha qidirilmaydi
  assert.equal(matchesQuery(s, '777'), false);
});

test("matchesQuery: ismdagi raqamli so'z telefon bilan adashmaydi", () => {
  const s = { fullName: 'Ali 2', phone: null, studentCode: null };
  assert.equal(matchesQuery(s, 'ali'), true);
  assert.equal(matchesQuery(s, '2'), true); // ism ichida topiladi
});

test('compareStudents: yangi, ism va qarz bo\'yicha', () => {
  const rows = [
    { fullName: 'Zafar', createdAt: '2026-01-01T00:00:00Z', balance: 10 },
    { fullName: 'Anvar', createdAt: '2026-03-01T00:00:00Z', balance: -500 },
    { fullName: 'Bobur', createdAt: '2026-02-01T00:00:00Z', balance: null },
    { fullName: 'Dilnoza', createdAt: '2026-02-01T00:00:00Z', balance: -500 },
  ];
  const names = (sort: 'NEW' | 'NAME' | 'DEBT') =>
    [...rows].sort(compareStudents(sort)).map((r) => r.fullName).join(',');
  assert.equal(names('NAME'), 'Anvar,Bobur,Dilnoza,Zafar');
  assert.equal(names('NEW'), 'Anvar,Bobur,Dilnoza,Zafar');
  // qarz: eng katta qarz birinchi; teng bo'lsa ism bo'yicha; null = 0
  assert.equal(names('DEBT'), 'Anvar,Dilnoza,Bobur,Zafar');
  assert.equal(isStudentSort('DEBT'), true);
  assert.equal(isStudentSort('x'), false);
});

test('paginate: sahifalash chegaralari', () => {
  const rows = Array.from({ length: 53 }, (_, i) => i);
  const p1 = paginate(rows, 1, 25);
  assert.equal(p1.items.length, 25);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.total, 53);
  assert.equal(paginate(rows, 3, 25).items.length, 3);
  // chegaradan tashqari sahifa oxirgisiga keltiriladi
  assert.equal(paginate(rows, 99, 25).page, 3);
  assert.equal(paginate(rows, -4, 25).page, 1);
  assert.equal(paginate(rows, 'x', 'y').pageSize, 25);
  assert.equal(paginate(rows, 1, 1000).pageSize, 100);
  const empty = paginate([], 1, 25);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.items.length, 0);
});
