/**
 * Integratsiya tekshiruvi (HTTP): 3-bosqich — o'quvchilar bo'limi.
 * Ro'yxat va filtr sonlari, qidiruv, tartiblash, sahifalash, profil va tahrirlash, qo'shimcha maydonlar,
 * ota-ona kontaktlari, izohlar, surat, hujjat va shartnoma raqamlari, kirish kartasi, tab ma'lumotlari
 * (o'qituvchi doirasi bilan), holat o'zgarishi (arxiv/tiklash, parallel so'rovlar), filialga ko'chirish,
 * faoliyat tarixi, `/api/users` kengaytmasi, xabar auditoriyasi, markazlararo izolyatsiya va huquqlar.
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi. Baza nomi `exxo_upgrade`, `*_test` yoki `*_itest`
 * bo'lmasa, to'xtaydi (production bazaga hech qachon yozmaydi). Ulanish satri hech qachon chop etilmaydi.
 * Yaratilgan markazlar oxirida o'chiriladi. Kirish so'rovlari limiti (bazadagi hisoblagich) test bazada
 * boshida tozalanadi, shunda skriptni qayta ishga tushirish mumkin.
 *
 * Ishga tushirish (test baza bilan, `npm test` ga kirmaydi):
 *   DATABASE_URL=<test baza> JWT_SECRET=<kamida 16 belgi> npx next build
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> npx next start -p 3999
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> NO_PROXY=127.0.0.1 node scripts/integration/phase3-students.mjs
 */
import { PrismaClient } from '@prisma/client';
import { SignJWT } from 'jose';

const BASE = process.env.ITEST_BASE_URL || 'http://127.0.0.1:3999';
const dbUrl = process.env.DATABASE_URL || '';
const secretText = process.env.JWT_SECRET || '';

let dbName = '';
try {
  dbName = new URL(dbUrl).pathname.replace(/^\//, '');
} catch {
  /* quyida rad etiladi */
}
if (!/^(exxo_upgrade|.+_test|.+_itest)$/.test(dbName)) {
  console.error(`RAD ETILDI: baza nomi test bazaga o'xshamaydi ("${dbName}"). Production bazaga ulanmang.`);
  process.exit(2);
}
if (secretText.length < 16) {
  console.error('RAD ETILDI: JWT_SECRET (kamida 16 belgi) kerak: server va skript bir xil qiymat ishlatishi shart.');
  process.exit(2);
}

try {
  const ping = await fetch(`${BASE}/api/groups`);
  if (ping.status !== 401) throw new Error(`kutilmagan javob: ${ping.status}`);
} catch (e) {
  console.error(`RAD ETILDI: ${BASE} da ilova ishlamayapti (${e.message}). Avval "next start -p 3999" ni test baza bilan ishga tushiring.`);
  process.exit(2);
}

const prisma = new PrismaClient();
const secret = new TextEncoder().encode(secretText);
const rand = Math.random().toString(36).slice(2, 8);

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  const tail = ok || !detail ? '' : `  -> ${String(detail).slice(0, 600)}`;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${tail}`);
}

const json = (v) => JSON.stringify(v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (got, want) => got.length === want.length && want.every((x) => got.includes(x));

async function cookieFor(user) {
  const token = await new SignJWT({ userId: user.id, role: user.role, centerId: user.centerId, sv: user.sv ?? 0 })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(secret);
  return `crm_token=${token}`;
}

async function api(user, method, path, body) {
  const headers = {};
  if (user) headers.cookie = await cookieFor(user);
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const parsed = await res.json().catch(() => ({}));
  return { status: res.status, json: parsed, headers: res.headers };
}

/** multipart so'rov: maydon qiymati matn yoki { bytes, name, type } (fayl) */
async function form(user, method, path, fields) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v && typeof v === 'object' && 'bytes' in v) fd.append(k, new File([v.bytes], v.name, { type: v.type ?? 'application/octet-stream' }), v.name);
    else fd.append(k, String(v));
  }
  const headers = {};
  if (user) headers.cookie = await cookieFor(user);
  const res = await fetch(`${BASE}${path}`, { method, headers, body: fd });
  const parsed = await res.json().catch(() => ({}));
  return { status: res.status, json: parsed, headers: res.headers };
}

/** Ikkilik javob (surat, fayl) */
async function bin(user, path) {
  const headers = {};
  if (user) headers.cookie = await cookieFor(user);
  const res = await fetch(`${BASE}${path}`, { headers });
  return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
}

/** Jurnal yozuvlari yozilguncha (fire-and-forget) kutadi */
async function auditRows(where, min = 1) {
  for (let i = 0; i < 30; i++) {
    const rows = await prisma.auditLog.findMany({ where, orderBy: { createdAt: 'asc' } });
    if (rows.length >= min) return rows;
    await sleep(120);
  }
  return prisma.auditLog.findMany({ where, orderBy: { createdAt: 'asc' } });
}

const tashkentToday = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const TODAY = tashkentToday();
const M = TODAY.slice(0, 7);
const key = (tag) => `p3-${rand}-${tag}`;

// Telefonlar bazada global unikal; API ham qabul qiladigan to'g'ri format
let phoneSeq = 0;
const phone = () => `+99890${String((Date.now() % 10_000_000) + phoneSeq++).padStart(7, '0')}`;

// Rasm va fayl namunalari (mazmuni bo'yicha aniqlanadi, kengaytma emas)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const HTML = Buffer.from('<html><body><script>alert(1)</script></body></html>   ');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

async function seed() {
  // Test bazada kirish urinishlari hisoblagichini tozalash (qayta ishga tushirish uchun)
  await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'login:ip:' } } });

  const mk = async (tag) => {
    const center = await prisma.center.create({
      data: { name: `ITEST3 ${tag} ${rand}`, slug: `itest3-${tag}-${rand}`, billingStartedAt: new Date('2026-12-01T00:00:00Z') },
    });
    const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
    const user = (role, n, extra = {}) =>
      prisma.user.create({
        data: {
          centerId: center.id,
          branchId: branch.id,
          fullName: `${role} ${tag} ${n}`,
          email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest.local`,
          role,
          ...extra,
        },
      });
    return { center, branch, user };
  };
  const a = await mk('a');
  const b = await mk('b');
  const branch2 = await prisma.branch.create({ data: { centerId: a.center.id, name: 'Filial 2', isMain: false } });

  // Maxsus rollar: "tahrirchi" (arxivlash huquqisiz) va "ko'ruvchi" (moliyasiz, faqat ko'radi)
  const roleEd = await prisma.customRole.create({
    data: { centerId: a.center.id, name: 'Tahrirchi', baseRole: 'RECEPTION', permissions: { students: ['view', 'edit'] } },
  });
  const roleView = await prisma.customRole.create({
    data: { centerId: a.center.id, name: "Ko'ruvchi", baseRole: 'RECEPTION', permissions: { students: ['view'] } },
  });

  const admin = await a.user('ADMIN', 1);
  const reception = await a.user('RECEPTION', 1);
  const editor = await a.user('RECEPTION', 2, { customRoleId: roleEd.id });
  const viewer = await a.user('RECEPTION', 3, { customRoleId: roleView.id });
  const accountant = await a.user('ACCOUNTANT', 1);
  const teacher1 = await a.user('TEACHER', 1);
  const teacher2 = await a.user('TEACHER', 2);
  const adminB = await b.user('ADMIN', 1);
  const teacherB = await b.user('TEACHER', 1);

  const stu = (n, name, extra = {}) =>
    a.user('STUDENT', n, { fullName: `${name} ${rand}`, phone: phone(), studentCode: `P3A${String(n).padStart(2, '0')}`, ...extra });
  const s1 = await stu(1, 'Aziz Karimov', { tags: ['vip'] });
  const s2 = await stu(2, 'Bekzod Aliyev', { branchId: branch2.id, tags: ['VIP'] });
  const s3 = await stu(3, 'Davron Sobirov', { studentStatus: 'TRIAL' });
  const s4 = await stu(4, 'Elmurod Qodirov', { studentStatus: 'GRADUATED' });
  const s5 = await stu(5, 'Farrux Tursunov', { studentStatus: 'ARCHIVED', statusReason: "Boshqa shaharga ko'chdi", statusChangedAt: new Date() });
  const s6 = await stu(6, 'Gulnora Yusupova');
  const s7 = await stu(7, 'Hasan Rahimov');
  const s8 = await stu(8, 'Ilhom Normatov', { isActive: false });
  const s9 = await stu(9, 'Jasur Ergashev');
  const sB = await b.user('STUDENT', 1, { fullName: `Aziz Karimov ${rand}`, phone: phone(), studentCode: 'P3B01' });
  const parent1 = await a.user('PARENT', 1, { fullName: `Ota Karimov ${rand}`, phone: phone() });
  await prisma.parentStudent.create({ data: { centerId: a.center.id, parentId: parent1.id, studentId: s1.id } });

  const courseA = await prisma.course.create({
    data: { centerId: a.center.id, branchId: a.branch.id, name: `IELTS ${rand}`, monthlyFee: 260000, durationMonths: 3 },
  });
  const courseB = await prisma.course.create({
    data: { centerId: b.center.id, branchId: b.branch.id, name: `IELTS-B ${rand}`, monthlyFee: 200000, durationMonths: 3 },
  });
  const mkGroup = (center, branch, course, teacher, name) =>
    prisma.group.create({
      data: {
        centerId: center.id,
        branchId: branch.id,
        courseId: course.id,
        teacherId: teacher.id,
        name,
        daysOfWeek: 'Du-Chor-Ju',
        startTime: '09:00',
        endTime: '11:00',
      },
    });
  const gA1 = await mkGroup(a.center, a.branch, courseA, teacher1, `GA1-${rand}`);
  const gA2 = await mkGroup(a.center, a.branch, courseA, teacher2, `GA2-${rand}`);
  const gB1 = await mkGroup(b.center, b.branch, courseB, teacherB, `GB1-${rand}`);
  const enroll = (groupId, studentId) => prisma.groupStudent.create({ data: { centerId: a.center.id, groupId, studentId } });
  await enroll(gA1.id, s1.id);
  await enroll(gA1.id, s6.id);
  await enroll(gA2.id, s7.id);
  // s1: joriy oy hisobi 260 000 (qarzdor); s6: muzlatilgan; s7: 20% chegirma
  await prisma.charge.create({
    data: {
      centerId: a.center.id,
      studentId: s1.id,
      groupId: gA1.id,
      source: 'CRON',
      kind: 'MONTHLY',
      period: M,
      periodStart: `${M}-01`,
      amount: 260000,
      unitPrice: 260000,
      priceSource: 'COURSE',
    },
  });
  await prisma.groupFreeze.create({
    data: { centerId: a.center.id, groupId: gA1.id, studentId: s6.id, fromDate: addDays(TODAY, -1), toDate: addDays(TODAY, 10), reason: 'Sinov' },
  });
  await prisma.studentPrice.create({
    data: { centerId: a.center.id, studentId: s7.id, groupId: gA2.id, discountPercent: 20, validFrom: '2026-01-01' },
  });
  return {
    a: { ...a, branch2 },
    b,
    admin,
    reception,
    editor,
    viewer,
    accountant,
    teacher1,
    teacher2,
    adminB,
    teacherB,
    s1,
    s2,
    s3,
    s4,
    s5,
    s6,
    s7,
    s8,
    s9,
    sB,
    parent1,
    gA1,
    gA2,
    gB1,
  };
}

// ---------------------------------------------------------------------------
// 1. Ro'yxat, filtr sonlari, qidiruv, tartiblash, sahifalash
// ---------------------------------------------------------------------------
async function listTests(S) {
  const { a, admin, adminB, teacher1, accountant, reception, viewer, s1, s2, s3, s4, s5, s6, s7, s8, s9, sB } = S;
  const get = (user, qs = '') => api(user, 'GET', `/api/students${qs}`);
  const ids = (r) => (r.json.items || []).map((x) => x.id);

  let r = await get(admin);
  const expected = { ALL: 8, STUDYING: 2, NO_GROUP: 4, TRIAL: 1, FROZEN: 1, DISCOUNTED: 1, DEBTORS: 1, GRADUATED: 1, ARCHIVED: 1 };
  check("ro'yxat: 200 va barcha filtr sonlari to'g'ri", r.status === 200 && Object.entries(expected).every(([k, v]) => r.json.counts?.[k] === v), json(r.json.counts));
  check("ro'yxat: 'Hammasi' arxivdagini ko'rsatmaydi (8 ta)", r.json.total === 8 && same(ids(r), [s1, s2, s3, s4, s6, s7, s8, s9].map((s) => s.id)), json(ids(r)));
  const item = (id) => (r.json.items || []).find((x) => x.id === id);
  check("ro'yxat: satrda ID, holat, guruh va balans", item(s1.id)?.studentCode === 'P3A01' && item(s1.id)?.status === 'ACTIVE' && item(s1.id)?.groups?.length === 1 && item(s1.id)?.balance === -260000, json(item(s1.id)));
  check("ro'yxat: muzlatilgan guruh belgisi", item(s6.id)?.groups?.[0]?.frozen === true, json(item(s6.id)));
  check("ro'yxat: chegirma belgisi", item(s7.id)?.hasDiscount === true && item(s1.id)?.hasDiscount === false);
  check("ro'yxat: hisobi o'chirilgan o'quvchi isActive=false bilan (holati alohida)", item(s8.id)?.isActive === false && item(s8.id)?.status === 'ACTIVE');
  check("ro'yxat: teglar ro'yxati va canSeeBalance qaytadi", Array.isArray(r.json.tags) && r.json.canSeeBalance === true);

  const filters = {
    STUDYING: [s1, s7],
    NO_GROUP: [s2, s3, s8, s9],
    TRIAL: [s3],
    FROZEN: [s6],
    DISCOUNTED: [s7],
    DEBTORS: [s1],
    GRADUATED: [s4],
    ARCHIVED: [s5],
  };
  for (const [f, want] of Object.entries(filters)) {
    r = await get(admin, `?filter=${f}`);
    check(`filtr ${f}: ${want.length} ta`, r.status === 200 && same(ids(r), want.map((s) => s.id)), json(ids(r)));
  }

  r = await get(admin, `?q=${encodeURIComponent(`Karimov ${rand}`)}`);
  check("qidiruv: ism bo'yicha (boshqa markaz o'quvchisi chiqmaydi)", same(ids(r), [s1.id]), json(ids(r)));
  r = await get(admin, `?q=${encodeURIComponent(s2.phone.slice(-6))}`);
  check("qidiruv: telefon bo'yicha", same(ids(r), [s2.id]), json(ids(r)));
  r = await get(admin, '?q=p3a03');
  check("qidiruv: o'quvchi ID'si (kichik harf bilan)", same(ids(r), [s3.id]), json(ids(r)));
  r = await get(admin, `?q=${encodeURIComponent(`Tursunov ${rand}`)}`);
  check("qidiruv: arxivdagi o'quvchi ham topiladi", same(ids(r), [s5.id]), json(ids(r)));
  r = await get(admin, '?q=vip');
  check("qidiruv: teg bo'yicha", same(ids(r), [s1.id, s2.id]), json(ids(r)));

  r = await get(admin, '?sort=NAME');
  const names = (r.json.items || []).map((x) => x.fullName);
  check("tartiblash: ism bo'yicha", r.json.sort === 'NAME' && json(names) === json([...names].sort((x, y) => x.localeCompare(y, 'uz'))), json(names));
  r = await get(admin, '?sort=DEBT');
  check('tartiblash: eng katta qarz birinchi', r.json.items?.[0]?.id === s1.id, json(r.json.items?.[0]));
  r = await get(admin, '?sort=EVIL&filter=EVIL');
  check("noto'g'ri tartib va filtr: standartga qaytadi (NEW / ALL)", r.status === 200 && r.json.sort === 'NEW' && r.json.filter === 'ALL' && r.json.total === 8);

  r = await get(admin, '?pageSize=3&page=1&sort=NAME');
  const page1 = ids(r);
  check('sahifalash: 1-sahifada 3 ta, jami 8, 3 sahifa', page1.length === 3 && r.json.total === 8 && r.json.totalPages === 3 && r.json.page === 1, json({ n: page1.length, t: r.json.total }));
  r = await get(admin, '?pageSize=3&page=2&sort=NAME');
  const page2 = ids(r);
  r = await get(admin, '?pageSize=3&page=3&sort=NAME');
  const page3 = ids(r);
  check("sahifalash: sahifalar kesishmaydi va hammasini qamraydi", page3.length === 2 && new Set([...page1, ...page2, ...page3]).size === 8);
  r = await get(admin, '?pageSize=3&page=99&sort=NAME');
  check("sahifalash: ortiqcha sahifa oxirgisiga tushadi", r.json.page === 3 && r.json.items.length === 2);
  r = await get(admin, '?pageSize=100000');
  check("sahifalash: sahifa hajmi 100 dan oshmaydi", r.json.pageSize === 100, `${r.json.pageSize}`);

  r = await get(admin, `?branchId=${a.branch2.id}`);
  check("filial filtri: faqat 2-filial o'quvchisi, sonlar shu doirada", same(ids(r), [s2.id]) && r.json.counts.ALL === 1 && r.json.counts.NO_GROUP === 1 && r.json.counts.DEBTORS === 0, json(r.json.counts));
  r = await get(admin, '?tag=VIP');
  check("teg filtri: katta-kichik harfga e'tiborsiz, sonlar shu doirada", same(ids(r), [s1.id, s2.id]) && r.json.counts.ALL === 2, json(ids(r)));

  r = await get(adminB);
  check("izolyatsiya: B markaz faqat o'z o'quvchisini ko'radi", r.status === 200 && same(ids(r), [sB.id]) && r.json.counts.ALL === 1 && r.json.counts.DEBTORS === 0, json(ids(r)));
  r = await get(adminB, `?branchId=${a.branch2.id}`);
  check("izolyatsiya: boshqa markaz filiali bo'yicha filtr bo'sh", r.status === 200 && r.json.total === 0);

  r = await get(teacher1);
  check("ro'yxat: o'qituvchiga ruxsat yo'q (403)", r.status === 403, `${r.status}`);
  r = await get(null);
  check("ro'yxat: kirmagan foydalanuvchi (401)", r.status === 401, `${r.status}`);
  r = await get(accountant);
  check("buxgalter: ro'yxat va balans ko'rinadi", r.status === 200 && r.json.canSeeBalance === true && r.json.items.find((x) => x.id === s1.id)?.balance === -260000, `${r.status}`);
  r = await get(reception);
  check("qabulxona: ro'yxat 200", r.status === 200 && r.json.total === 8, `${r.status} ${r.json.total}`);
  r = await get(viewer);
  check("moliya huquqisiz xodim: balans yashirin (null), qarzdorlar soni 0", r.status === 200 && r.json.canSeeBalance === false && r.json.items.every((x) => x.balance === null) && r.json.counts.DEBTORS === 0, json(r.json.counts));
  r = await get(viewer, '?filter=DEBTORS');
  check("moliya huquqisiz xodim: 'Qarzdorlar' filtri bo'sh", r.status === 200 && r.json.total === 0, `${r.json.total}`);
}

// ---------------------------------------------------------------------------
// 2. Profil, tahrirlash va huquqlar
// ---------------------------------------------------------------------------
async function profileTests(S) {
  const { admin, adminB, reception, accountant, viewer, teacher1, s1, s2, sB, gA1, parent1 } = S;
  const url = `/api/students/${s1.id}`;

  let r = await api(admin, 'GET', url);
  check("profil: 200, ism, ID, holat, hisob faolligi", r.status === 200 && r.json.student?.fullName === s1.fullName && r.json.student?.studentCode === 'P3A01' && r.json.student?.status === 'ACTIVE' && r.json.student?.isActive === true, json(r.json.student));
  check("profil: guruhlar (GA1) va bog'langan ota-ona hisobi", r.json.groups?.length === 1 && r.json.groups[0].name === gA1.name && r.json.parentAccounts?.some((p) => p.id === parent1.id), json(r.json.groups));
  check("profil: balans (−260 000) va huquqlar (admin)", r.json.balance?.balance === -260000 && r.json.perms?.edit === true && r.json.perms?.archive === true && r.json.perms?.finance === true, json({ b: r.json.balance, p: r.json.perms }));

  r = await api(viewer, 'GET', url);
  check("profil: moliya huquqisiz xodimga balans berilmaydi, tahrir huquqi yo'q", r.status === 200 && r.json.balance === null && r.json.perms?.edit === false && r.json.perms?.archive === false && r.json.perms?.finance === false, json({ b: r.json.balance, p: r.json.perms }));
  r = await api(accountant, 'GET', url);
  check("profil: buxgalter ko'radi (moliya), tahrirlay olmaydi", r.status === 200 && r.json.perms?.finance === true && r.json.perms?.edit === false && r.json.balance?.balance === -260000, json(r.json.perms));
  r = await api(teacher1, 'GET', url);
  check("profil: o'qituvchiga ruxsat yo'q (403)", r.status === 403, `${r.status}`);
  r = await api(null, 'GET', url);
  check('profil: kirmagan foydalanuvchi (401)', r.status === 401, `${r.status}`);
  r = await api(adminB, 'GET', url);
  check("izolyatsiya: boshqa markaz profilni ko'ra olmaydi (404)", r.status === 404, `${r.status}`);
  r = await api(admin, 'GET', `/api/students/${sB.id}`);
  check("izolyatsiya: A markaz admini B markaz o'quvchisini ko'ra olmaydi (404)", r.status === 404, `${r.status}`);
  r = await api(admin, 'GET', `/api/students/${S.parent1.id}`);
  check("profil: o'quvchi bo'lmagan foydalanuvchi ID'si (ota-ona) topilmaydi (404)", r.status === 404, `${r.status}`);

  // Tahrirlash
  r = await api(admin, 'PATCH', url, {
    gender: 'MALE',
    shift: 'MORNING',
    school: '  12-maktab  ',
    gradeLevel: '9-sinf',
    address: 'Toshkent, Chilonzor',
    phone2: '+998935556677',
    registeredOn: '2026-01-15',
    tags: ['#VIP', 'vip', ' Yangi  '],
  });
  const st = r.json.student;
  check("tahrirlash: 200 va maydonlar saqlandi (bo'shliq tozalanadi)", r.status === 200 && st?.gender === 'MALE' && st?.shift === 'MORNING' && st?.school === '12-maktab' && st?.gradeLevel === '9-sinf' && st?.address === 'Toshkent, Chilonzor' && st?.phone2 === '+998935556677' && st?.registeredOn === '2026-01-15', json(st));
  check("tahrirlash: teglar tozalanadi (# olinadi, takrorlar o'chadi)", json(st?.tags) === json(['VIP', 'Yangi']), json(st?.tags));
  const upd = await auditRows({ centerId: S.a.center.id, entityType: 'Student', entityId: s1.id, action: 'UPDATE' });
  check("tahrirlash: jurnalga faqat o'zgargan maydonlar yoziladi (oldingi teg saqlanadi)", upd.length >= 1 && json(upd[0].before?.tags) === json(['vip']) && upd[0].after?.gender === 'MALE', json(upd[0]));

  const bad = [
    ['jins', { gender: 'X' }],
    ['smena', { shift: 'NIGHT' }],
    ["qo'shimcha telefon", { phone2: '123' }],
    ["kelajak sanasi", { registeredOn: '2999-01-01' }],
    ['2000-yildan oldingi sana', { registeredOn: '1999-01-01' }],
    ['mavjud bo\'lmagan sana', { registeredOn: '2026-02-30' }],
    ['21 ta teg', { tags: Array.from({ length: 21 }, (_, i) => `teg${i}`) }],
    ['uzun teg', { tags: ['x'.repeat(31)] }],
    ['uzun manzil', { address: 'a'.repeat(201) }],
    ["bo'sh so'rov", {}],
    ["noma'lum maydon", { unknownField: 1 }],
  ];
  for (const [name, body] of bad) {
    r = await api(admin, 'PATCH', url, body);
    check(`tahrirlash: ${name} rad etiladi (400)`, r.status === 400, `${r.status} ${json(r.json)}`);
  }
  r = await api(admin, 'PATCH', url, { address: '' });
  check("tahrirlash: bo'sh matn maydonni tozalaydi", r.status === 200 && r.json.student?.address === null, json(r.json.student?.address));
  r = await api(reception, 'PATCH', url, { gradeLevel: '9-A sinf' });
  check('tahrirlash: qabulxona (tahrir huquqi bor) 200', r.status === 200 && r.json.student?.gradeLevel === '9-A sinf', `${r.status}`);
  r = await api(viewer, 'PATCH', url, { gradeLevel: 'X' });
  check("tahrirlash: faqat ko'rish huquqi — 403", r.status === 403, `${r.status}`);
  r = await api(accountant, 'PATCH', url, { gradeLevel: 'X' });
  check('tahrirlash: buxgalter — 403', r.status === 403, `${r.status}`);
  r = await api(null, 'PATCH', url, { gradeLevel: 'X' });
  check('tahrirlash: kirmagan — 401', r.status === 401, `${r.status}`);
  r = await api(adminB, 'PATCH', url, { gradeLevel: 'X' });
  check("tahrirlash: boshqa markaz — 404 va o'zgarmaydi", r.status === 404 && (await prisma.user.findUnique({ where: { id: s1.id }, select: { gradeLevel: true } })).gradeLevel === '9-A sinf', `${r.status}`);
  // Hisob maydonlari bu yo'l bilan o'zgarmaydi (faqat /api/users orqali)
  r = await api(admin, 'PATCH', url, { fullName: 'Hack', phone: '+998901234500', isActive: false, studentStatus: 'ARCHIVED' });
  check("tahrirlash: ism, telefon, faollik va holat bu yo'l bilan o'zgarmaydi (400)", r.status === 400, `${r.status} ${json(r.json)}`);
  const after = await prisma.user.findUnique({ where: { id: s1.id }, select: { fullName: true, isActive: true, studentStatus: true, phone: true } });
  check("tahrirlash: hisob ma'lumotlari saqlanib qoldi", after.fullName === s1.fullName && after.isActive === true && after.studentStatus === 'ACTIVE' && after.phone === s1.phone, json(after));
  void s2;
}

// ---------------------------------------------------------------------------
// 3. Qo'shimcha maydonlar (sozlama va qiymatlar)
// ---------------------------------------------------------------------------
async function customFieldTests(S) {
  const { admin, adminB, reception, viewer, s1, s2 } = S;
  let r = await api(admin, 'POST', '/api/custom-fields', { label: 'Qiziqish', type: 'SELECT', options: ['Futbol', 'Shaxmat', 'Rasm'] });
  check("maydon yaratish: SELECT, 201 va kalit nomdan hosil bo'ladi", r.status === 201 && r.json.field?.type === 'SELECT' && /^[a-z][a-z0-9_]+$/.test(r.json.field?.key), json(r.json));
  const select = r.json.field;
  S.reqFieldKey = null;
  r = await api(admin, 'POST', '/api/custom-fields', { label: 'qiziqish', type: 'TEXT' });
  check("maydon yaratish: bir xil nom (katta-kichik harfsiz) — 409", r.status === 409, `${r.status} ${json(r.json)}`);
  r = await api(admin, 'POST', '/api/custom-fields', { label: 'Noto\'g\'ri tur', type: 'BOOL' });
  check("maydon yaratish: noto'g'ri tur — 400", r.status === 400, `${r.status}`);
  r = await api(admin, 'POST', '/api/custom-fields', { label: 'Bitta variant', type: 'SELECT', options: ['Faqat bitta'] });
  check("maydon yaratish: SELECT uchun kamida 2 ta variant — 400", r.status === 400, `${r.status}`);
  r = await api(admin, 'POST', '/api/custom-fields', { label: 'A', type: 'TEXT' });
  check("maydon yaratish: juda qisqa nom — 400", r.status === 400, `${r.status}`);
  r = await api(reception, 'POST', '/api/custom-fields', { label: 'Qabulxona maydoni', type: 'TEXT' });
  check("maydon yaratish: sozlama huquqisiz xodim — 403", r.status === 403, `${r.status}`);
  r = await api(null, 'POST', '/api/custom-fields', { label: 'Maydon', type: 'TEXT' });
  check('maydon yaratish: kirmagan — 401', r.status === 401, `${r.status}`);

  r = await api(admin, 'POST', '/api/custom-fields', { label: 'Pasport seriyasi', type: 'TEXT', required: true });
  check('majburiy maydon yaratildi', r.status === 201 && r.json.field?.required === true, json(r.json));
  S.reqFieldKey = r.json.field?.key;
  r = await api(admin, 'POST', '/api/custom-fields', { label: 'Ball', type: 'NUMBER' });
  const num = r.json.field;
  r = await api(admin, 'POST', '/api/custom-fields', { label: 'Bitirish sanasi', type: 'DATE' });
  const date = r.json.field;
  check('maydonlar: NUMBER va DATE yaratildi', !!num?.key && !!date?.key);

  r = await api(viewer, 'GET', '/api/custom-fields?all=1');
  check("maydonlar ro'yxati: ko'rish huquqi bilan 200, boshqarish huquqi yo'q", r.status === 200 && r.json.canManage === false && r.json.fields?.length === 4, json({ s: r.status, m: r.json.canManage, n: r.json.fields?.length }));
  r = await api(admin, 'GET', '/api/custom-fields?all=1');
  check("maydonlar ro'yxati: admin boshqarishi mumkin", r.status === 200 && r.json.canManage === true && r.json.max === 30, json({ m: r.json.canManage, max: r.json.max }));

  r = await api(admin, 'PATCH', `/api/custom-fields/${select.id}`, { label: 'Qiziqish turi' });
  check("maydonni tahrirlash: nom o'zgardi, kalit o'zgarmadi", r.status === 200 && r.json.field?.label === 'Qiziqish turi' && r.json.field?.key === select.key, json(r.json));
  r = await api(admin, 'PATCH', `/api/custom-fields/${select.id}`, { type: 'TEXT' });
  check("maydonni tahrirlash: turni o'zgartirib bo'lmaydi (400)", r.status === 400, `${r.status}`);
  r = await api(admin, 'PATCH', `/api/custom-fields/${select.id}`, { options: ['Faqat bitta'] });
  check("maydonni tahrirlash: 2 tadan kam variant (400)", r.status === 400, `${r.status}`);
  r = await api(admin, 'PATCH', `/api/custom-fields/${select.id}`, {});
  check("maydonni tahrirlash: bo'sh so'rov (400)", r.status === 400, `${r.status}`);
  r = await api(reception, 'PATCH', `/api/custom-fields/${select.id}`, { label: 'Hack' });
  check('maydonni tahrirlash: sozlama huquqisiz — 403', r.status === 403, `${r.status}`);
  r = await api(adminB, 'PATCH', `/api/custom-fields/${select.id}`, { label: 'Hack' });
  check('izolyatsiya: boshqa markaz maydonini tahrirlab bo\'lmaydi (404)', r.status === 404, `${r.status}`);
  r = await api(adminB, 'GET', '/api/custom-fields?all=1');
  check("izolyatsiya: B markaz A markaz maydonlarini ko'rmaydi", r.status === 200 && r.json.fields?.length === 0, json(r.json.fields));

  // Qiymatlar
  const patch = (user, id, customFields) => api(user, 'PATCH', `/api/students/${id}`, { customFields });
  r = await patch(admin, s1.id, { [select.key]: 'Futbol', [num.key]: '12', [date.key]: '2027-06-30', [S.reqFieldKey]: 'AA1234567' });
  const cf = r.json.student?.customFields;
  check("qiymatlar: 4 ta maydon saqlandi (raqam son sifatida)", r.status === 200 && cf?.[select.key] === 'Futbol' && Number(cf?.[num.key]) === 12 && cf?.[date.key] === '2027-06-30' && cf?.[S.reqFieldKey] === 'AA1234567', json(cf));
  r = await patch(admin, s1.id, { [select.key]: 'Tennis' });
  check("qiymatlar: ro'yxatda yo'q variant — 400", r.status === 400, `${r.status} ${json(r.json)}`);
  r = await patch(admin, s1.id, { zzz_yoq: 'x' });
  check("qiymatlar: noma'lum maydon — 400", r.status === 400, `${r.status}`);
  r = await patch(admin, s1.id, { [num.key]: 'abc' });
  check("qiymatlar: raqam maydoniga matn — 400", r.status === 400, `${r.status}`);
  r = await patch(admin, s1.id, { [date.key]: '2026-13-45' });
  check("qiymatlar: noto'g'ri sana — 400", r.status === 400, `${r.status}`);
  r = await patch(admin, s1.id, { [S.reqFieldKey]: '' });
  check("qiymatlar: majburiy maydonni tozalab bo'lmaydi — 400", r.status === 400 && /majburiy/.test(r.json.error || ''), json(r.json));
  r = await patch(admin, s1.id, { [num.key]: '' });
  check("qiymatlar: ixtiyoriy maydonni tozalash mumkin va boshqalar saqlanadi", r.status === 200 && r.json.student?.customFields?.[num.key] === undefined && r.json.student?.customFields?.[select.key] === 'Futbol', json(r.json.student?.customFields));
  r = await api(admin, 'PATCH', `/api/students/${s1.id}`, { customFields: 'yomon' });
  check("qiymatlar: noto'g'ri format — 400", r.status === 400, `${r.status}`);
  r = await api(admin, 'GET', `/api/students/${s1.id}`);
  check("profil: maydon ta'riflari va qiymatlar qaytadi", r.json.fieldDefs?.length === 4 && r.json.student?.customFields?.[select.key] === 'Futbol', json(r.json.fieldDefs?.map((d) => d.key)));

  // O'chirish o'rniga faolsizlantirish: eski qiymat yo'qolmaydi
  r = await api(admin, 'POST', '/api/custom-fields', { label: 'Vaqtincha', type: 'TEXT' });
  const temp = r.json.field;
  await patch(admin, s1.id, { [temp.key]: 'saqlansin' });
  r = await api(admin, 'PATCH', `/api/custom-fields/${temp.id}`, { isActive: false });
  check('maydonni faolsizlantirish: 200', r.status === 200 && r.json.field?.isActive === false, json(r.json));
  r = await api(viewer, 'GET', '/api/custom-fields');
  check("faolsiz maydon oddiy ro'yxatda ko'rinmaydi", !r.json.fields?.some((f) => f.id === temp.id), json(r.json.fields?.map((f) => f.key)));
  r = await api(admin, 'GET', '/api/custom-fields?all=1');
  check("faolsiz maydon sozlamada ko'rinadi (o'chirilmagan)", r.json.fields?.some((f) => f.id === temp.id && f.isActive === false), json(r.json.fields?.length));
  r = await api(admin, 'GET', `/api/students/${s1.id}`);
  check("faolsiz maydon qiymati bor o'quvchida saqlanadi va ko'rinadi", r.json.student?.customFields?.[temp.key] === 'saqlansin' && r.json.fieldDefs?.some((d) => d.key === temp.key), json(r.json.student?.customFields));
  r = await api(admin, 'GET', `/api/students/${s2.id}`);
  check("faolsiz maydon qiymati yo'q o'quvchida ko'rinmaydi", !r.json.fieldDefs?.some((d) => d.key === temp.key), json(r.json.fieldDefs?.map((d) => d.key)));

  // Chegara: 30 ta maydon
  const now = (await api(admin, 'GET', '/api/custom-fields?all=1')).json.fields.length;
  for (let i = now; i < 30; i++) {
    const c = await api(admin, 'POST', '/api/custom-fields', { label: `Qo'shimcha maydon ${i + 1}`, type: 'TEXT' });
    if (c.status !== 201) check(`maydon #${i + 1} yaratildi`, false, json(c.json));
  }
  r = await api(admin, 'POST', '/api/custom-fields', { label: 'Ortiqcha maydon', type: 'TEXT' });
  check('chegara: 31-maydon yaratib bo\'lmaydi (409)', r.status === 409 && /30/.test(r.json.error || ''), `${r.status} ${json(r.json)}`);
  // Parallel yaratish ham chegaradan oshmaydi: bitta o'rin bo'shatib bo'lmaydi, shuning uchun jami hisoblanadi
  const total = await prisma.customFieldDef.count({ where: { centerId: S.a.center.id } });
  check('chegara: bazada ko\'pi bilan 30 ta maydon', total === 30, `${total}`);
}

// ---------------------------------------------------------------------------
// 4. Ota-ona / vasiy kontaktlari
// ---------------------------------------------------------------------------
async function guardianTests(S) {
  const { admin, adminB, viewer, s1, s2, s3 } = S;
  const base = `/api/students/${s1.id}/guardians`;
  let r = await api(admin, 'POST', base, { fullName: 'Karim Karimov', relation: 'FATHER', phone: '+998901112233', workplace: 'Bank' });
  check("ota-ona: birinchi kontakt 201 va avtomatik asosiy", r.status === 201 && r.json.guardian?.isPrimary === true && r.json.guardian?.relation === 'FATHER', json(r.json));
  const g1 = r.json.guardian;
  r = await api(admin, 'POST', base, { fullName: 'Dilnoza Karimova', relation: 'MOTHER', phone: '+998902223344', isPrimary: true });
  const g2 = r.json.guardian;
  let rows = await prisma.studentGuardian.findMany({ where: { studentId: s1.id } });
  check("ota-ona: isPrimary=true yuborilsa avvalgisi asosiy bo'lmay qoladi (bitta asosiy)", rows.length === 2 && rows.filter((x) => x.isPrimary).length === 1 && rows.find((x) => x.id === g2.id)?.isPrimary === true, json(rows.map((x) => x.isPrimary)));
  r = await api(admin, 'PATCH', `${base}/${g2.id}`, { isPrimary: false });
  check("ota-ona: yagona asosiy kontaktni bekor qilib bo'lmaydi (400)", r.status === 400, `${r.status} ${json(r.json)}`);
  r = await api(admin, 'PATCH', `${base}/${g1.id}`, { isPrimary: true, relation: 'GRANDPARENT', workplace: 'Maktab' });
  rows = await prisma.studentGuardian.findMany({ where: { studentId: s1.id } });
  check("ota-ona: asosiyni almashtirish va tahrirlash", r.status === 200 && r.json.guardian?.relation === 'GRANDPARENT' && rows.find((x) => x.id === g1.id)?.isPrimary === true && rows.filter((x) => x.isPrimary).length === 1, json(rows.map((x) => x.isPrimary)));

  const bad = [
    ["noto'g'ri telefon", { fullName: 'Ota Ona', phone: '12' }],
    ['ismsiz', { phone: '+998903334455' }],
    ['telefonsiz', { fullName: 'Ota Ona' }],
    ["noto'g'ri qarindoshlik", { fullName: 'Ota Ona', phone: '+998903334455', relation: 'UNCLE' }],
  ];
  for (const [name, body] of bad) {
    r = await api(admin, 'POST', base, body);
    check(`ota-ona: ${name} — 400`, r.status === 400, `${r.status} ${json(r.json)}`);
  }
  r = await api(admin, 'PATCH', `${base}/${g2.id}`, {});
  check("ota-ona: bo'sh tahrirlash so'rovi — 400", r.status === 400, `${r.status}`);

  r = await api(admin, 'DELETE', `${base}/${g1.id}`);
  rows = await prisma.studentGuardian.findMany({ where: { studentId: s1.id } });
  check("ota-ona: asosiy kontakt o'chirilsa, qolgani asosiy bo'ladi", r.status === 200 && rows.length === 1 && rows[0].id === g2.id && rows[0].isPrimary === true, json(rows.map((x) => x.isPrimary)));
  r = await api(admin, 'DELETE', `${base}/${g1.id}`);
  check("ota-ona: o'chirilgan kontaktni qayta o'chirish — 404", r.status === 404, `${r.status}`);

  // 10 tagacha
  let created = 0;
  for (let i = 0; i < 9; i++) {
    const c = await api(admin, 'POST', base, { fullName: `Qarindosh ${i + 1}`, phone: phone(), relation: 'OTHER' });
    if (c.status === 201) created++;
  }
  check("ota-ona: 10 tagacha qo'shiladi", created === 9 && (await prisma.studentGuardian.count({ where: { studentId: s1.id } })) === 10, `${created}`);
  r = await api(admin, 'POST', base, { fullName: 'Ortiqcha', phone: phone() });
  check("ota-ona: 11-kontakt rad etiladi (409)", r.status === 409, `${r.status}`);

  // Parallel: bitta asosiy
  const par = await Promise.all(
    Array.from({ length: 5 }, (_, i) => api(admin, 'POST', `/api/students/${s2.id}/guardians`, { fullName: `Ota ${i} Aliyev`, phone: phone(), isPrimary: true }))
  );
  const prim = await prisma.studentGuardian.count({ where: { studentId: s2.id, isPrimary: true } });
  check("parallel: 5 ta asosiy kontakt so'rovi — hammasi 201, oxirida bitta asosiy", par.every((x) => x.status === 201) && prim === 1, `${par.map((x) => x.status)} primary=${prim}`);
  // Parallel: chegaradan oshmaydi
  await prisma.studentGuardian.createMany({
    data: Array.from({ length: 9 }, (_, i) => ({ centerId: S.a.center.id, studentId: s3.id, fullName: `Oldindan ${i}`, relation: 'OTHER', phone: phone(), isPrimary: i === 0 })),
  });
  const lim = await Promise.all(Array.from({ length: 3 }, (_, i) => api(admin, 'POST', `/api/students/${s3.id}/guardians`, { fullName: `Parallel ${i}`, phone: phone() })));
  const cnt = await prisma.studentGuardian.count({ where: { studentId: s3.id } });
  check("parallel: chegara (10) buzilmaydi — bittasi 201, qolganlari 409", lim.filter((x) => x.status === 201).length === 1 && lim.filter((x) => x.status === 409).length === 2 && cnt === 10, `${lim.map((x) => x.status)} count=${cnt}`);

  // Boshqa o'quvchi kontakti shu o'quvchi yo'li bilan o'zgarmaydi
  r = await api(admin, 'PATCH', `/api/students/${s2.id}/guardians/${g2.id}`, { workplace: 'Hack' });
  check("ota-ona: boshqa o'quvchining kontakti shu yo'l bilan o'zgarmaydi (404)", r.status === 404, `${r.status}`);
  r = await api(viewer, 'POST', base, { fullName: 'Ko\'ruvchi', phone: phone() });
  check("ota-ona: faqat ko'rish huquqi — 403", r.status === 403, `${r.status}`);
  r = await api(viewer, 'DELETE', `${base}/${g2.id}`);
  check("ota-ona: faqat ko'rish huquqi (o'chirish) — 403", r.status === 403, `${r.status}`);
  r = await api(null, 'POST', base, { fullName: 'Mehmon', phone: phone() });
  check('ota-ona: kirmagan — 401', r.status === 401, `${r.status}`);
  r = await api(adminB, 'POST', base, { fullName: 'Begona', phone: phone() });
  check("ota-ona: boshqa markaz — 404", r.status === 404, `${r.status}`);
  r = await api(adminB, 'DELETE', `${base}/${g2.id}`);
  check("ota-ona: boshqa markaz (o'chirish) — 404 va kontakt saqlanadi", r.status === 404 && (await prisma.studentGuardian.count({ where: { id: g2.id } })) === 1, `${r.status}`);

  // Jurnalda to'liq telefon raqamlari yo'q
  await sleep(500);
  const logs = await prisma.auditLog.findMany({ where: { centerId: S.a.center.id, entityType: 'Student', entityId: s1.id } });
  const text = json(logs);
  check("jurnal: ota-ona to'liq telefon raqami yozilmagan", logs.length > 0 && !text.includes('901112233') && !text.includes('902223344'), `${logs.length}`);
}

// ---------------------------------------------------------------------------
// 5. Izohlar
// ---------------------------------------------------------------------------
async function noteTests(S) {
  const { admin, adminB, reception, editor, viewer, s1, s2 } = S;
  const base = `/api/students/${s1.id}/notes`;
  let r = await api(reception, 'POST', base, { text: "  Ota-onasi bilan gaplashildi  " });
  const n1 = r.json.note;
  check("izoh: qabulxona yozdi (201), matn tozalandi, muallif saqlandi", r.status === 201 && n1?.text === 'Ota-onasi bilan gaplashildi' && n1?.authorId === reception.id && n1?.pinned === false, json(r.json));
  r = await api(editor, 'POST', base, { text: 'Muharrir izohi' });
  const n2 = r.json.note;
  check('izoh: tahrirchi yozdi (201)', r.status === 201 && n2?.authorId === editor.id, json(r.json));
  r = await api(admin, 'POST', base, { text: 'Muhim izoh', pinned: true });
  const n3 = r.json.note;
  check("izoh: mahkamlangan izoh (201)", r.status === 201 && n3?.pinned === true, json(r.json));

  r = await api(viewer, 'GET', base);
  check("izohlar: ko'rish huquqi bilan 200, mahkamlangan birinchi, moderator emas", r.status === 200 && r.json.notes?.length === 3 && r.json.notes[0].id === n3.id && r.json.me === viewer.id && r.json.canModerate === false, json({ n: r.json.notes?.length, m: r.json.canModerate }));
  r = await api(admin, 'GET', base);
  check('izohlar: admin moderator', r.json.canModerate === true);

  r = await api(editor, 'PATCH', `${base}/${n1.id}`, { text: 'Boshqa muallif izohini o\'zgartirish' });
  check("izoh: boshqa muallif izohini tahrirchi o'zgartira olmaydi (403)", r.status === 403, `${r.status}`);
  r = await api(editor, 'DELETE', `${base}/${n1.id}`);
  check("izoh: boshqa muallif izohini tahrirchi o'chira olmaydi (403)", r.status === 403 && (await prisma.studentNote.count({ where: { id: n1.id } })) === 1, `${r.status}`);
  r = await api(editor, 'PATCH', `${base}/${n2.id}`, { text: "Yangilangan izoh" });
  check("izoh: muallif o'z izohini o'zgartiradi (200)", r.status === 200 && r.json.note?.text === 'Yangilangan izoh', json(r.json));
  r = await api(reception, 'PATCH', `${base}/${n3.id}`, { pinned: false });
  check("izoh: arxivlash huquqi bor xodim (moderator) boshqaning izohini o'zgartiradi (200)", r.status === 200 && r.json.note?.pinned === false, json(r.json));

  const bad = [
    ["bo'sh matn", { text: '   ' }],
    ['2001 belgi', { text: 'a'.repeat(2001) }],
    ['boshqaruv belgisi', { text: 'abc\u0001def' }],
    ['matn emas', { text: 123 }],
  ];
  for (const [name, body] of bad) {
    r = await api(admin, 'POST', base, body);
    check(`izoh: ${name} — 400`, r.status === 400, `${r.status} ${json(r.json)}`);
  }
  r = await api(admin, 'PATCH', `${base}/${n1.id}`, {});
  check("izoh: bo'sh tahrirlash so'rovi — 400", r.status === 400, `${r.status}`);
  r = await api(viewer, 'POST', base, { text: 'Ko\'ruvchi' });
  check("izoh: faqat ko'rish huquqi — 403", r.status === 403, `${r.status}`);
  r = await api(null, 'GET', base);
  check('izohlar: kirmagan — 401', r.status === 401, `${r.status}`);
  r = await api(adminB, 'GET', base);
  check('izohlar: boshqa markaz — 404', r.status === 404, `${r.status}`);
  r = await api(adminB, 'POST', base, { text: 'Begona' });
  check("izoh: boshqa markaz yoza olmaydi (404)", r.status === 404, `${r.status}`);
  r = await api(admin, 'PATCH', `/api/students/${s2.id}/notes/${n1.id}`, { text: 'Boshqa o\'quvchi yo\'li' });
  check("izoh: boshqa o'quvchining izohi shu yo'l bilan o'zgarmaydi (404)", r.status === 404, `${r.status}`);

  r = await api(admin, 'DELETE', `${base}/${n1.id}`);
  r = await api(admin, 'GET', base);
  check("izoh: moderator o'chirdi, 2 ta qoldi", r.json.notes?.length === 2 && !r.json.notes.some((n) => n.id === n1.id), json(r.json.notes?.length));

  await sleep(500);
  const logs = await prisma.auditLog.findMany({ where: { centerId: S.a.center.id, entityType: 'Student', entityId: s1.id } });
  const text = json(logs);
  check("jurnal: izoh matni jurnalga yozilmagan, faqat hodisa", text.includes("Izoh qo'shildi") && !text.includes('Muharrir izohi') && !text.includes('Yangilangan izoh'), `${logs.length}`);
}

// ---------------------------------------------------------------------------
// 6. Surat
// ---------------------------------------------------------------------------
async function photoTests(S) {
  const { admin, adminB, accountant, viewer, teacher1, s1, s2, parent1 } = S;
  const base = `/api/students/${s1.id}/photo`;
  let r = await bin(admin, base);
  check("surat: hali yo'q (404)", r.status === 404, `${r.status}`);

  let u = await form(admin, 'POST', base, { file: { bytes: PNG, name: 'surat.png', type: 'image/png' } });
  check("surat: PNG yuklandi (200), manzil qaytdi", u.status === 200 && /^\/api\/students\/.+\/photo\?v=/.test(u.json.photoUrl || ''), json(u.json));
  r = await bin(admin, base);
  check("surat: ko'rsatiladi (inline), turi mazmundan, nosniff", r.status === 200 && r.headers.get('content-type') === 'image/png' && r.headers.get('x-content-type-options') === 'nosniff' && !/attachment/.test(r.headers.get('content-disposition') || '') && r.buf.equals(PNG), `${r.status} ${r.headers.get('content-type')}`);
  const filesBefore = await prisma.storedFile.count({ where: { centerId: S.a.center.id } });
  u = await form(admin, 'POST', base, { file: { bytes: JPG, name: 'yangi.jpg', type: 'image/jpeg' } });
  const filesAfter = await prisma.storedFile.count({ where: { centerId: S.a.center.id } });
  r = await bin(admin, base);
  check("surat: almashtirildi (JPG), eski fayl o'chirildi", u.status === 200 && r.headers.get('content-type') === 'image/jpeg' && filesAfter === filesBefore, `${u.status} ${filesBefore}/${filesAfter}`);

  const bad = [
    ['HTML (.png nomi bilan)', { bytes: HTML, name: 'x.png', type: 'image/png' }, 400],
    ['SVG', { bytes: SVG, name: 'x.svg', type: 'image/svg+xml' }, 400],
    ['SVG (.png nomi bilan)', { bytes: SVG, name: 'x.png', type: 'image/png' }, 400],
    ['GIF', { bytes: Buffer.from('GIF89a' + 'x'.repeat(30)), name: 'x.gif', type: 'image/gif' }, 400],
    ["bo'sh fayl", { bytes: Buffer.alloc(0), name: 'bosh.png', type: 'image/png' }, 400],
    ['2 MB dan katta', { bytes: Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]), name: 'katta.png', type: 'image/png' }, 413],
  ];
  for (const [name, file, status] of bad) {
    u = await form(admin, 'POST', base, { file });
    check(`surat: ${name} rad etiladi (${status})`, u.status === status, `${u.status} ${json(u.json)}`);
  }
  u = await form(admin, 'POST', base, {});
  check('surat: fayl tanlanmagan (400)', u.status === 400, `${u.status}`);
  r = await bin(admin, base);
  check("surat: rad etilgan yuklashlardan keyin avvalgi surat saqlanadi", r.status === 200 && r.headers.get('content-type') === 'image/jpeg');

  r = await api(admin, 'GET', `/api/students/${s1.id}`);
  check("profil: surat manzili qaytadi", /\/photo\?v=/.test(r.json.student?.photoUrl || ''), json(r.json.student?.photoUrl));
  r = await api(admin, 'GET', '/api/students?q=Karimov');
  check("ro'yxat: surat manzili qaytadi", /\/photo\?v=/.test(r.json.items?.find((x) => x.id === s1.id)?.photoUrl || ''));

  // Kim ko'ra oladi
  const seen = async (user) => (await bin(user, base)).status;
  check("surat ko'rish: o'quvchining o'zi (200)", (await seen(s1)) === 200);
  check("surat ko'rish: bog'langan ota-ona (200)", (await seen(parent1)) === 200);
  check("surat ko'rish: buxgalter (moliya huquqi) (200)", (await seen(accountant)) === 200);
  check("surat ko'rish: o'quvchilarni ko'ruvchi xodim (200)", (await seen(viewer)) === 200);
  check("surat ko'rish: boshqa o'quvchi (403)", (await seen(s2)) === 403);
  check("surat ko'rish: o'qituvchi (403)", (await seen(teacher1)) === 403);
  check("surat ko'rish: boshqa markaz (404)", (await seen(adminB)) === 404);
  check('surat ko\'rish: kirmagan (401)', (await seen(null)) === 401);
  u = await form(viewer, 'POST', base, { file: { bytes: PNG, name: 'a.png', type: 'image/png' } });
  check("surat yuklash: faqat ko'rish huquqi — 403", u.status === 403, `${u.status}`);
  u = await form(adminB, 'POST', base, { file: { bytes: PNG, name: 'a.png', type: 'image/png' } });
  check('surat yuklash: boshqa markaz — 404', u.status === 404, `${u.status}`);
  r = await api(viewer, 'DELETE', base);
  check("surat o'chirish: faqat ko'rish huquqi — 403", r.status === 403, `${r.status}`);

  r = await api(admin, 'DELETE', base);
  const row = await prisma.user.findUnique({ where: { id: s1.id }, select: { photoPath: true } });
  check("surat o'chirish: 200 va yo'l tozalandi", r.status === 200 && row.photoPath === null, `${r.status}`);
  r = await bin(admin, base);
  check("surat: o'chirilgandan keyin 404", r.status === 404, `${r.status}`);
  r = await api(admin, 'DELETE', base);
  check("surat o'chirish: suratsiz — 404", r.status === 404, `${r.status}`);
}

// ---------------------------------------------------------------------------
// 7. Hujjatlar va shartnoma
// ---------------------------------------------------------------------------
async function documentTests(S) {
  const { admin, adminB, editor, viewer, teacher1, s1, s2, sB } = S;
  const docs = `/api/students/${s1.id}/documents`;
  let r = await api(admin, 'GET', `${docs}?draft=contract`);
  check("shartnoma qoralamasi: 200, ism matnda, raqam belgisi saqlanadi", r.status === 200 && r.json.text?.includes(s1.fullName) && r.json.text?.includes(r.json.numberToken) && !!r.json.title, json({ s: r.status, t: (r.json.text || '').slice(0, 80) }));
  const draft = r.json;
  r = await api(viewer, 'GET', `${docs}?draft=contract`);
  check("shartnoma qoralamasi: faqat ko'rish huquqi — 403", r.status === 403, `${r.status}`);
  r = await api(admin, 'GET', `${docs}?draft=ixtiyoriy`);
  check("shartnoma qoralamasi: noma'lum tur — 400", r.status === 400, `${r.status}`);

  r = await api(admin, 'POST', docs, { title: "Ta'lim shartnomasi", content: draft.text });
  const c1 = r.json.document;
  check("shartnoma: saqlandi (201), raqam SH-YYYY-NNNN", r.status === 201 && /^SH-\d{4}-\d{4}$/.test(c1?.number || '') && c1?.kind === 'CONTRACT', json(r.json));
  r = await api(admin, 'GET', `${docs}/${c1.id}`);
  check("shartnoma matni: raqam o'rniga qo'yilgan, belgi qolmagan", r.status === 200 && r.json.document?.content?.includes(c1.number) && !r.json.document.content.includes(draft.numberToken), json((r.json.document?.content || '').slice(0, 120)));
  r = await api(admin, 'GET', docs);
  check("hujjatlar ro'yxati: shartnoma ko'rinadi, ichki fayl yo'li chiqmaydi", r.status === 200 && r.json.documents?.some((d) => d.id === c1.id && d.number === c1.number) && !json(r.json).includes('filePath') && r.json.canEdit === true, json(r.json).slice(0, 300));

  const par = await Promise.all(Array.from({ length: 5 }, () => api(admin, 'POST', docs, { content: draft.text })));
  const nums = par.map((x) => x.json.document?.number);
  check("parallel: 5 ta shartnoma — hammasi 201, raqamlar noyob", par.every((x) => x.status === 201) && new Set(nums).size === 5, `${par.map((x) => x.status)} ${nums}`);
  const seqs = [c1.number, ...nums].map((n) => Number(n.slice(-4))).sort((x, y) => x - y);
  check("shartnoma raqamlari ketma-ket (bo'shliqsiz)", seqs.every((v, i) => i === 0 || v === seqs[i - 1] + 1), json(seqs));
  r = await api(adminB, 'POST', `/api/students/${sB.id}/documents`, { content: draft.text.replace(s1.fullName, sB.fullName) });
  check("shartnoma raqamlari markaz bo'yicha alohida (B markazda 0001)", r.status === 201 && /-0001$/.test(r.json.document?.number || ''), json(r.json));

  const badContracts = [
    ["noma'lum o'rinbosar", { content: `${draft.text}\n{{hack}}` }],
    ['juda qisqa matn', { content: 'qisqa' }],
    ['30 000 belgidan uzun', { content: 'a'.repeat(30001) }],
    ['uzun sarlavha', { title: 'x'.repeat(151), content: draft.text }],
  ];
  for (const [name, body] of badContracts) {
    r = await api(admin, 'POST', docs, body);
    check(`shartnoma: ${name} — 400`, r.status === 400, `${r.status} ${json(r.json)}`);
  }
  r = await api(viewer, 'POST', docs, { content: draft.text });
  check("shartnoma: faqat ko'rish huquqi — 403", r.status === 403, `${r.status}`);

  // Fayl yuklash
  let u = await form(admin, 'POST', docs, { file: { bytes: PDF, name: 'pasport nusxasi.pdf', type: 'application/pdf' }, kind: 'PASSPORT', title: 'Pasport' });
  const pass = u.json.document;
  check("hujjat: PDF yuklandi (201)", u.status === 201 && pass?.kind === 'PASSPORT' && pass?.title === 'Pasport', json(u.json));
  const dl = await bin(admin, `${docs}/${pass.id}`);
  check("hujjat: yuklab olish (attachment), mazmun bir xil", dl.status === 200 && /attachment/.test(dl.headers.get('content-disposition') || '') && dl.headers.get('content-type') === 'application/pdf' && dl.buf.equals(PDF), `${dl.status}`);
  u = await form(admin, 'POST', docs, { file: { bytes: PNG, name: 'guvohnoma.png', type: 'image/png' }, kind: 'CERTIFICATE' });
  check("hujjat: rasm yuklandi, sarlavha fayl nomidan (201)", u.status === 201 && u.json.document?.title === 'guvohnoma', json(u.json));
  const badFiles = [
    ['HTML (.pdf nomi bilan)', { file: { bytes: HTML, name: 'x.pdf', type: 'application/pdf' }, kind: 'OTHER' }, 400],
    ['PNG mazmuni .pdf nomi bilan', { file: { bytes: PNG, name: 'x.pdf', type: 'application/pdf' }, kind: 'OTHER' }, 400],
    ['SVG', { file: { bytes: SVG, name: 'x.svg', type: 'image/svg+xml' }, kind: 'OTHER' }, 400],
    ['tur CONTRACT (fayl bilan)', { file: { bytes: PDF, name: 'x.pdf', type: 'application/pdf' }, kind: 'CONTRACT' }, 400],
    ['tur tanlanmagan', { file: { bytes: PDF, name: 'x.pdf', type: 'application/pdf' } }, 400],
    ['5 MB dan katta', { file: { bytes: Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]), name: 'katta.pdf', type: 'application/pdf' }, kind: 'OTHER' }, 413],
    ["bo'sh fayl", { file: { bytes: Buffer.alloc(0), name: 'bosh.pdf', type: 'application/pdf' }, kind: 'OTHER' }, 400],
  ];
  for (const [name, fields, status] of badFiles) {
    u = await form(admin, 'POST', docs, fields);
    check(`hujjat: ${name} rad etiladi (${status})`, u.status === status, `${u.status} ${json(u.json)}`);
  }
  u = await form(viewer, 'POST', docs, { file: { bytes: PDF, name: 'x.pdf', type: 'application/pdf' }, kind: 'OTHER' });
  check("hujjat yuklash: faqat ko'rish huquqi — 403", u.status === 403, `${u.status}`);
  u = await form(adminB, 'POST', docs, { file: { bytes: PDF, name: 'x.pdf', type: 'application/pdf' }, kind: 'OTHER' });
  check('hujjat yuklash: boshqa markaz — 404', u.status === 404, `${u.status}`);

  r = await api(viewer, 'GET', docs);
  check("hujjatlar: ko'rish huquqi bilan ro'yxat, tahrirlay olmaydi", r.status === 200 && r.json.canEdit === false, `${r.status}`);
  r = await api(teacher1, 'GET', docs);
  check("hujjatlar: o'qituvchiga ruxsat yo'q (403)", r.status === 403, `${r.status}`);
  r = await api(null, 'GET', docs);
  check('hujjatlar: kirmagan — 401', r.status === 401, `${r.status}`);
  r = await api(adminB, 'GET', docs);
  check('hujjatlar: boshqa markaz — 404', r.status === 404, `${r.status}`);
  r = await api(adminB, 'GET', `${docs}/${pass.id}`);
  check('hujjat olish: boshqa markaz — 404', r.status === 404, `${r.status}`);
  r = await api(admin, 'GET', `/api/students/${s2.id}/documents/${pass.id}`);
  check("hujjat olish: boshqa o'quvchi yo'li bilan — 404", r.status === 404, `${r.status}`);

  // O'chirish
  r = await api(editor, 'DELETE', `${docs}/${c1.id}`);
  check("hujjat: shartnomani arxiv huquqisiz o'chirib bo'lmaydi (403)", r.status === 403 && (await prisma.studentDocument.count({ where: { id: c1.id } })) === 1, `${r.status}`);
  r = await api(editor, 'DELETE', `${docs}/${pass.id}`);
  check("hujjat: oddiy hujjatni tahrirchi o'chira oladi (200)", r.status === 200 && (await prisma.studentDocument.count({ where: { id: pass.id } })) === 0, `${r.status}`);
  r = await api(admin, 'DELETE', `${docs}/${c1.id}`);
  check("hujjat: admin shartnomani o'chira oladi (200)", r.status === 200, `${r.status}`);
  r = await api(admin, 'DELETE', `${docs}/${c1.id}`);
  check("hujjat: o'chirilganini qayta o'chirish — 404", r.status === 404, `${r.status}`);
  const next = await api(admin, 'POST', docs, { content: draft.text });
  check("shartnoma raqami o'chirilgandan keyin ham takrorlanmaydi", next.status === 201 && !nums.includes(next.json.document?.number) && next.json.document?.number !== c1.number, json(next.json));
}

// ---------------------------------------------------------------------------
// 8. Tab ma'lumotlari (davomat, baho, uy vazifasi, testlar, xabarlar, faoliyat)
// ---------------------------------------------------------------------------
async function tabTests(S) {
  const { admin, adminB, reception, accountant, teacher1, teacher2, teacherB, s1, s2, gA1, gA2 } = S;
  const centerId = S.a.center.id;
  const lesson = (groupId, daysAgo) => prisma.lessonSession.create({ data: { centerId, groupId, lessonDate: addDays(TODAY, -daysAgo), topic: `Dars -${daysAgo}` } });
  const l1 = await lesson(gA1.id, 3);
  const l2 = await lesson(gA1.id, 2);
  const l3 = await lesson(gA1.id, 1);
  const l4 = await lesson(gA2.id, 5);
  const att = (lessonId, status, extra = {}) => prisma.attendance.create({ data: { centerId, lessonId, studentId: s1.id, status, ...extra } });
  await att(l1.id, 'PRESENT', { score: 8, homeworkGrade: 'EXCELLENT' });
  await att(l2.id, 'ABSENT');
  await att(l3.id, 'LATE', { score: 6, homeworkGrade: 'GOOD' });
  await att(l4.id, 'PRESENT', { score: 10 });

  const hw = (groupId, teacherId, title, dueDate) => prisma.assignment.create({ data: { centerId, groupId, teacherId, type: 'HOMEWORK', title, dueDate } });
  const h1 = await hw(gA1.id, teacher1.id, 'Uy vazifasi 1', addDays(TODAY, -1));
  await hw(gA1.id, teacher1.id, 'Uy vazifasi 2 (topshirilmagan)', addDays(TODAY, -2));
  const h3 = await hw(gA2.id, teacher2.id, 'Boshqa guruh vazifasi', addDays(TODAY, -1));
  await prisma.assignmentSubmission.create({ data: { centerId, assignmentId: h1.id, studentId: s1.id, answerText: 'Javob', score: 9, gradedAt: new Date() } });
  await prisma.assignmentSubmission.create({ data: { centerId, assignmentId: h3.id, studentId: s1.id, answerText: 'Javob', score: 3, gradedAt: new Date() } });
  const q1 = await prisma.assignment.create({ data: { centerId, groupId: gA1.id, teacherId: teacher1.id, type: 'QUIZ', title: 'Test 1' } });
  const q2 = await prisma.assignment.create({ data: { centerId, groupId: gA2.id, teacherId: teacher2.id, type: 'QUIZ', title: 'Test 2 (eski)' } });
  await prisma.quizAttempt.create({
    data: { centerId, assignmentId: q1.id, studentId: s1.id, attemptNo: 1, status: 'SUBMITTED', submittedAt: new Date(), percent: 80, passed: true, correctCount: 4, totalCount: 5, score: 4, maxScore: 5 },
  });
  await prisma.assignmentSubmission.create({ data: { centerId, assignmentId: q2.id, studentId: s1.id, quizCorrectCount: 2, quizTotalCount: 5 } });
  await prisma.messageLog.create({ data: { centerId, channel: 'SMS', kind: 'BULK', recipientType: 'STUDENT', userId: s1.id, studentId: s1.id, recipientName: s1.fullName, phone: s1.phone, text: "Salom, o'quvchi", status: 'SENT' } });
  await prisma.messageLog.create({ data: { centerId, channel: 'TELEGRAM', kind: 'AUTO', event: 'DEBT', recipientType: 'PARENT', userId: S.parent1.id, studentId: s1.id, recipientName: S.parent1.fullName, text: 'Qarz haqida eslatma', status: 'SENT' } });
  await prisma.messageLog.create({ data: { centerId, channel: 'SMS', kind: 'BULK', recipientType: 'STUDENT', userId: s2.id, studentId: s2.id, text: "Boshqa o'quvchiga", status: 'SENT' } });

  const tab = (user, id, name) => api(user, 'GET', `/api/students/${id}/tabs/${name}`);

  let r = await tab(admin, s1.id, 'attendance');
  let sm = r.json.summary;
  check("davomat: admin hamma guruhlarni ko'radi (4 dars: 2 keldi, 1 kechikdi, 1 kelmadi, 75%)", r.status === 200 && sm?.total === 4 && sm?.present === 2 && sm?.late === 1 && sm?.absent === 1 && sm?.rate === 75 && sm?.byGroup?.length === 2, json(sm));
  check("davomat: ro'yxat yangidan eskiga", r.json.items?.length === 4 && r.json.items[0].lessonDate >= r.json.items[3].lessonDate, json(r.json.items?.map((x) => x.lessonDate)));
  r = await tab(teacher1, s1.id, 'attendance');
  sm = r.json.summary;
  check("davomat: o'qituvchi faqat o'z guruhini ko'radi (3 dars, 67%), boshqa guruh yozuvi chiqmaydi", r.status === 200 && sm?.total === 3 && sm?.byGroup?.length === 1 && sm?.rate === 67 && r.json.items?.every((x) => x.groupName === S.gA1.name), json(sm));
  r = await tab(teacher2, s1.id, 'attendance');
  check("davomat: o'qituvchi o'z guruhida bo'lmagan o'quvchini ko'ra olmaydi (404)", r.status === 404, `${r.status}`);
  r = await tab(teacher1, s2.id, 'attendance');
  check("davomat: o'qituvchi guruhsiz o'quvchini ko'ra olmaydi (404)", r.status === 404, `${r.status}`);
  r = await tab(teacherB, s1.id, 'attendance');
  check("davomat: boshqa markaz o'qituvchisi (404)", r.status === 404, `${r.status}`);
  r = await tab(accountant, s1.id, 'attendance');
  check("davomat: buxgalterga ruxsat yo'q (403)", r.status === 403, `${r.status}`);
  r = await tab(null, s1.id, 'attendance');
  check('davomat: kirmagan (401)', r.status === 401, `${r.status}`);
  r = await tab(adminB, s1.id, 'attendance');
  check('davomat: boshqa markaz admini (404)', r.status === 404, `${r.status}`);

  r = await tab(admin, s1.id, 'grades');
  check("baholar: admin — 3 ta ball, o'rtacha 8", r.status === 200 && r.json.summary?.count === 3 && r.json.summary?.average === 8 && r.json.items?.length === 3, json(r.json.summary));
  r = await tab(teacher1, s1.id, 'grades');
  check("baholar: o'qituvchi — faqat o'z guruhi (2 ta ball, o'rtacha 7)", r.json.summary?.count === 2 && r.json.summary?.average === 7, json(r.json.summary));

  r = await tab(admin, s1.id, 'homework');
  check("uy vazifasi: admin — 2 topshirilgan, o'rtacha 6, 1 topshirilmagan (muddati o'tgan)", r.status === 200 && r.json.summary?.submitted === 2 && r.json.summary?.averageScore === 6 && r.json.summary?.pending === 1 && r.json.summary?.overdue === 1, json(r.json.summary));
  check("uy vazifasi: darsdagi baholar (A'lo 1, Yaxshi 1)", r.json.lessonGrades?.counts?.total === 2 && r.json.lessonGrades?.counts?.EXCELLENT === 1 && r.json.lessonGrades?.counts?.GOOD === 1, json(r.json.lessonGrades?.counts));
  r = await tab(teacher1, s1.id, 'homework');
  check("uy vazifasi: o'qituvchi — faqat o'z guruhi (1 topshirilgan, o'rtacha 9)", r.json.summary?.submitted === 1 && r.json.summary?.averageScore === 9 && r.json.summary?.pending === 1, json(r.json.summary));

  r = await tab(admin, s1.id, 'online-tests');
  check("onlayn testlar: admin — 2 urinish (1 yangi + 1 eski), o'rtacha 60%, 1 o'tgan", r.status === 200 && r.json.summary?.attempts === 2 && r.json.summary?.finished === 2 && r.json.summary?.averagePercent === 60 && r.json.summary?.passed === 1, json(r.json.summary));
  r = await tab(teacher1, s1.id, 'online-tests');
  check("onlayn testlar: o'qituvchi — faqat o'z guruhi (1 urinish, 80%)", r.json.summary?.attempts === 1 && r.json.summary?.averagePercent === 80, json(r.json.summary));

  r = await tab(admin, s1.id, 'communications');
  check("xabarlar: o'quvchi va ota-onaga yuborilganlar (2 ta), boshqa o'quvchi xabari chiqmaydi", r.status === 200 && r.json.total === 2 && r.json.items?.length === 2 && !json(r.json).includes("Boshqa o'quvchiga"), json(r.json).slice(0, 300));
  r = await tab(reception, s1.id, 'communications');
  check('xabarlar: qabulxona (xabarlar huquqi bor) 200', r.status === 200, `${r.status}`);
  r = await tab(teacher1, s1.id, 'communications');
  check("xabarlar: o'qituvchiga ruxsat yo'q (403)", r.status === 403, `${r.status}`);
  r = await tab(accountant, s1.id, 'communications');
  check('xabarlar: buxgalterga ruxsat yo\'q (403)', r.status === 403, `${r.status}`);

  r = await tab(admin, s1.id, 'activity');
  check("faoliyat tarixi: admin 200 va ro'yxat", r.status === 200 && Array.isArray(r.json.items), `${r.status}`);
  r = await tab(reception, s1.id, 'activity');
  check('faoliyat tarixi: jurnal huquqisiz (qabulxona) — 403', r.status === 403, `${r.status}`);
  r = await tab(accountant, s1.id, 'activity');
  check('faoliyat tarixi: buxgalter — 403', r.status === 403, `${r.status}`);
  r = await tab(admin, s1.id, 'exams');
  check("noma'lum tab (exams hali yo'q) — 404", r.status === 404, `${r.status}`);
  r = await tab(admin, s1.id, 'yoq-tab');
  check("noma'lum tab — 404", r.status === 404, `${r.status}`);
  r = await tab(admin, 'yoq-id', 'attendance');
  check("tab: mavjud bo'lmagan o'quvchi — 404", r.status === 404, `${r.status}`);
}

// ---------------------------------------------------------------------------
// 9. Guruh, to'lov, filial va holat oqimi (s9) + faoliyat tarixi
// ---------------------------------------------------------------------------
async function flowTests(S) {
  const { admin, adminB, editor, viewer, reception, a, s9, sB, gA1, gA2 } = S;
  const centerId = a.center.id;
  const counts = async () => ({
    charges: await prisma.charge.count({ where: { centerId, studentId: s9.id } }),
    payments: await prisma.payment.count({ where: { centerId, studentId: s9.id } }),
  });

  let r = await api(admin, 'POST', `/api/groups/${gA1.id}/students`, { studentId: s9.id });
  check("oqim: o'quvchi guruhga qo'shildi", r.status === 200 || r.status === 201, `${r.status} ${json(r.json)}`);
  r = await api(admin, 'POST', `/api/groups/${gA1.id}/students`, { action: 'transfer', studentId: s9.id, toGroupId: gA2.id, date: TODAY });
  check("oqim: boshqa guruhga ko'chirildi", r.status === 200 || r.status === 201, `${r.status} ${json(r.json)}`);
  r = await api(admin, 'POST', '/api/finance', { type: 'payment', forMonth: M, studentId: s9.id, lines: [{ amount: 50000, method: 'CASH' }], idempotencyKey: key('s9pay') });
  check("oqim: to'lov qabul qilindi", r.status === 201, `${r.status} ${json(r.json).slice(0, 200)}`);
  const before = await counts();
  const members = await prisma.groupStudent.findMany({ where: { centerId, studentId: s9.id } });
  check("oqim: o'quvchi faqat yangi guruhda", members.length === 1 && members[0].groupId === gA2.id, json(members.map((m) => m.groupId)));

  // Filialga ko'chirish
  const tb = `/api/students/${s9.id}/transfer-branch`;
  r = await api(admin, 'POST', tb, { branchId: a.branch2.id });
  check("filial: boshqa filial guruhida bo'lsa tasdiq so'raladi (409 needsConfirm, guruhlar ro'yxati)", r.status === 409 && r.json.needsConfirm === true && r.json.groups?.length === 1, json(r.json));
  check("filial: tasdiqsiz o'zgarmadi", (await prisma.user.findUnique({ where: { id: s9.id }, select: { branchId: true } })).branchId === a.branch.id);
  r = await api(admin, 'POST', tb, { branchId: a.branch2.id, confirm: true });
  check("filial: tasdiq bilan ko'chirildi (200)", r.status === 200 && r.json.ok === true && r.json.to === 'Filial 2', json(r.json));
  const moved = await prisma.user.findUnique({ where: { id: s9.id }, select: { branchId: true } });
  const after = await counts();
  const stillIn = await prisma.groupStudent.count({ where: { centerId, studentId: s9.id } });
  check("filial: guruh a'zoligi, hisoblar va to'lovlar o'zgarmadi (moliyaviy tarix saqlanadi)", moved.branchId === a.branch2.id && stillIn === 1 && after.charges === before.charges && after.payments === before.payments, json({ before, after }));
  r = await api(admin, 'POST', tb, { branchId: a.branch2.id });
  check("filial: allaqachon shu filialda (400)", r.status === 400, `${r.status}`);
  r = await api(admin, 'POST', tb, { branchId: S.b.branch.id });
  check("filial: boshqa markaz filiali rad etiladi (400)", r.status === 400, `${r.status} ${json(r.json)}`);
  r = await api(admin, 'POST', tb, {});
  check('filial: filial tanlanmagan (400)', r.status === 400, `${r.status}`);
  r = await api(viewer, 'POST', tb, { branchId: a.branch.id });
  check("filial: faqat ko'rish huquqi — 403", r.status === 403, `${r.status}`);
  r = await api(adminB, 'POST', tb, { branchId: S.b.branch.id });
  check('filial: boshqa markaz — 404', r.status === 404, `${r.status}`);
  r = await api(null, 'POST', tb, { branchId: a.branch.id });
  check('filial: kirmagan — 401', r.status === 401, `${r.status}`);

  // Holat: arxivlash
  const st = `/api/students/${s9.id}/status`;
  r = await api(admin, 'POST', st, { status: 'ARCHIVED' });
  check("holat: arxivlash sababsiz — 400", r.status === 400 && r.json.code === 'REASON_REQUIRED', json(r.json));
  r = await api(admin, 'POST', st, { status: 'ARCHIVED', reason: "Ko'chib ketdi" });
  check("holat: guruhdagi o'quvchini guruhdan chiqarmasdan arxivlab bo'lmaydi (409 HAS_GROUPS)", r.status === 409 && r.json.code === 'HAS_GROUPS' && r.json.groups?.includes(gA2.name), json(r.json));
  check("holat: rad etilganda hech narsa o'zgarmadi", (await prisma.user.findUnique({ where: { id: s9.id }, select: { studentStatus: true } })).studentStatus === 'ACTIVE' && (await prisma.groupStudent.count({ where: { centerId, studentId: s9.id } })) === 1);
  r = await api(editor, 'POST', st, { status: 'ARCHIVED', reason: "Ko'chib ketdi", leaveGroups: true });
  check("holat: arxivlash huquqisiz (tahrirchi) arxivlay olmaydi (403)", r.status === 403, `${r.status} ${json(r.json)}`);
  r = await api(admin, 'POST', st, { status: 'ARCHIVED', reason: "  Ko'chib   ketdi ", leaveGroups: true });
  const arch = await prisma.user.findUnique({ where: { id: s9.id }, select: { studentStatus: true, statusReason: true, isActive: true, statusChangedAt: true } });
  check("holat: guruhlardan chiqarib arxivlandi, sabab tozalab saqlandi", r.status === 200 && r.json.to === 'ARCHIVED' && r.json.leftGroups?.length === 1 && arch.studentStatus === 'ARCHIVED' && arch.statusReason === "Ko'chib ketdi" && !!arch.statusChangedAt, json({ r: r.json, arch }));
  check("holat: hisob faolligi (isActive) o'zgarmadi — akademik holatdan mustaqil", arch.isActive === true);
  const fin = await counts();
  check("holat: a'zolik olindi, lekin hisob va to'lovlar tarixi o'chmadi", (await prisma.groupStudent.count({ where: { centerId, studentId: s9.id } })) === 0 && fin.charges >= before.charges && fin.payments === before.payments, json({ before, fin }));
  r = await api(admin, 'GET', '/api/students?filter=ARCHIVED');
  check("holat: arxiv filtrida ko'rinadi", r.json.items?.some((x) => x.id === s9.id), json(r.json.items?.map((x) => x.id)));
  r = await api(admin, 'GET', '/api/students');
  check("holat: 'Hammasi' ro'yxatidan chiqdi", !r.json.items?.some((x) => x.id === s9.id));
  r = await api(admin, 'GET', '/api/users');
  check("Foydalanuvchilar bo'limi arxivdagi o'quvchini ham ko'rsatadi (o'zgarmagan)", r.json.users?.some((u) => u.id === s9.id), `${r.status}`);
  r = await api(admin, 'POST', st, { status: 'ARCHIVED', reason: 'Yana' });
  check("holat: allaqachon arxivda (400)", r.status === 400, `${r.status} ${json(r.json)}`);
  r = await api(admin, 'POST', st, { status: 'GRADUATED' });
  check("holat: arxivdan to'g'ridan-to'g'ri bitirgan bo'lib bo'lmaydi (409)", r.status === 409 && r.json.code === 'BAD_TRANSITION', json(r.json));

  // Tiklash
  r = await api(editor, 'POST', st, { status: 'ACTIVE' });
  check("tiklash: arxivlash huquqisiz (tahrirchi) tiklay olmaydi (403)", r.status === 403, `${r.status}`);
  r = await api(viewer, 'POST', st, { status: 'ACTIVE' });
  check("tiklash: faqat ko'rish huquqi — 403", r.status === 403, `${r.status}`);
  r = await api(adminB, 'POST', st, { status: 'ACTIVE' });
  check('tiklash: boshqa markaz — 404', r.status === 404, `${r.status}`);
  r = await api(null, 'POST', st, { status: 'ACTIVE' });
  check('tiklash: kirmagan — 401', r.status === 401, `${r.status}`);
  r = await api(admin, 'POST', st, { status: 'ACTIVE' });
  const restored = await prisma.user.findUnique({ where: { id: s9.id }, select: { studentStatus: true, isActive: true } });
  check("tiklash: arxivdan tiklandi (200), hisob faolligi o'zgarmadi", r.status === 200 && restored.studentStatus === 'ACTIVE' && restored.isActive === true, json(r.json));

  // Sinov holati (oddiy tahrir huquqi yetadi)
  r = await api(editor, 'POST', st, { status: 'TRIAL' });
  check("holat: sinovga o'tkazish — tahrir huquqi yetadi (200)", r.status === 200 && r.json.to === 'TRIAL', json(r.json));
  r = await api(admin, 'POST', st, { status: 'GRADUATED' });
  check("holat: sinovdan bitirishga o'tib bo'lmaydi (409)", r.status === 409 && r.json.code === 'BAD_TRANSITION', json(r.json));
  r = await api(editor, 'POST', st, { status: 'ACTIVE' });
  check("holat: sinovdan o'qiyotganga (200)", r.status === 200 && r.json.to === 'ACTIVE', json(r.json));
  r = await api(admin, 'POST', st, { status: 'NOMA\'LUM' });
  check("holat: noma'lum holat (400)", r.status === 400, `${r.status}`);
  r = await api(admin, 'POST', st, { status: 'ACTIVE' });
  check("holat: o'sha holatga o'tkazish (400)", r.status === 400, `${r.status}`);
  r = await api(admin, 'POST', st, { status: 'ARCHIVED', reason: 'ab' });
  check("holat: juda qisqa sabab (400)", r.status === 400, `${r.status}`);
  r = await api(admin, 'POST', st, { status: 'ARCHIVED', reason: 'x'.repeat(301) });
  check("holat: 300 belgidan uzun sabab (400)", r.status === 400, `${r.status}`);
  r = await api(admin, 'POST', `/api/students/${sB.id}/status`, { status: 'TRIAL' });
  check("izolyatsiya: A markaz admini B markaz o'quvchisi holatini o'zgartira olmaydi (404)", r.status === 404 && (await prisma.user.findUnique({ where: { id: sB.id }, select: { studentStatus: true } })).studentStatus === 'ACTIVE', `${r.status}`);

  // Bitirish va qaytarish (guruhsiz)
  r = await api(admin, 'POST', st, { status: 'GRADUATED' });
  check("holat: guruhsiz o'quvchini bitirgan qilish (200)", r.status === 200 && r.json.to === 'GRADUATED', json(r.json));
  r = await api(admin, 'GET', '/api/students?filter=GRADUATED');
  check("holat: 'Bitirgan' filtrida ko'rinadi", r.json.items?.some((x) => x.id === s9.id));
  r = await api(admin, 'POST', st, { status: 'ACTIVE' });
  check("holat: bitirgandan qaytarish (200)", r.status === 200, `${r.status}`);

  // Jurnal va faoliyat tarixi
  const rows = await auditRows({ centerId, entityType: 'Student', entityId: s9.id, action: { in: ['ARCHIVE', 'RESTORE'] } }, 2);
  check("jurnal: ARCHIVE va RESTORE yozuvlari (sabab bilan)", rows.some((x) => x.action === 'ARCHIVE' && /sabab/.test(x.summary) && x.after?.statusReason === "Ko'chib ketdi") && rows.some((x) => x.action === 'RESTORE'), json(rows.map((x) => x.action)));
  await sleep(600);
  r = await api(admin, 'GET', `/api/students/${s9.id}/tabs/activity`);
  const items = r.json.items || [];
  const byType = (t) => items.filter((x) => x.entityType === t).length;
  check("faoliyat tarixi: guruhga qo'shish va ko'chirish yozuvlari ko'rinadi", byType('GroupStudent') >= 2, json(items.map((x) => `${x.entityType}:${x.action}`)));
  check("faoliyat tarixi: to'lov yozuvi ko'rinadi", byType('Payment') >= 1, json(items.map((x) => x.entityType)));
  check("faoliyat tarixi: filial, arxiv va tiklash yozuvlari ko'rinadi", byType('Student') >= 5 && items.some((x) => x.action === 'ARCHIVE') && items.some((x) => /filialga/.test(x.summary)), json(items.map((x) => x.summary)).slice(0, 400));
  check("faoliyat tarixi: yangisi birinchi, boshqa o'quvchi yozuvlari aralashmagan", items.every((x, i) => i === 0 || x.createdAt <= items[i - 1].createdAt) && !items.some((x) => x.summary.includes(S.s1.fullName)), '');
  r = await api(viewer, 'GET', `/api/students/${s9.id}/tabs/activity`);
  check("faoliyat tarixi: jurnal huquqisiz — 403", r.status === 403, `${r.status}`);
  void reception;
}

// ---------------------------------------------------------------------------
// 10. Holat: parallel so'rovlar, qo'shimcha holatlar
// ---------------------------------------------------------------------------
async function statusExtraTests(S) {
  const { admin, editor, a, s5, s2, gA2 } = S;
  const centerId = a.center.id;
  const mkStudent = (tag, extra = {}) =>
    prisma.user.create({
      data: { centerId, branchId: a.branch.id, fullName: `Parallel ${tag} ${rand}`, email: `par.${tag}.${rand}@itest.local`, phone: phone(), role: 'STUDENT', ...extra },
    });

  // Tayyor arxiv yozuvini tiklash
  let r = await api(admin, 'POST', `/api/students/${s5.id}/status`, { status: 'ACTIVE' });
  const row = await prisma.user.findUnique({ where: { id: s5.id }, select: { studentStatus: true, statusReason: true } });
  check("tiklash: sozlangan arxivdagi o'quvchi tiklandi", r.status === 200 && row.studentStatus === 'ACTIVE', json({ r: r.json, row }));

  // Parallel arxivlash: bittasi muvaffaqiyatli, ikkinchisi rad etiladi, jurnalda bitta yozuv
  const p1 = await mkStudent('arxiv');
  const par = await Promise.all([1, 2].map(() => api(admin, 'POST', `/api/students/${p1.id}/status`, { status: 'ARCHIVED', reason: 'Parallel sinov' })));
  const codes = par.map((x) => x.status).sort();
  check("parallel arxivlash: bittasi 200, ikkinchisi 400/409 (500 yo'q)", codes[0] === 200 && (codes[1] === 400 || codes[1] === 409), json(codes));
  await sleep(500);
  const archRows = await prisma.auditLog.count({ where: { centerId, entityType: 'Student', entityId: p1.id, action: 'ARCHIVE' } });
  check("parallel arxivlash: jurnalda bitta ARCHIVE yozuvi", archRows === 1, `${archRows}`);

  // Parallel arxivlash guruhdagi o'quvchi uchun (guruhdan chiqarish bilan)
  const p2 = await mkStudent('guruh');
  await prisma.groupStudent.create({ data: { centerId, groupId: gA2.id, studentId: p2.id } });
  const par2 = await Promise.all([1, 2, 3].map(() => api(admin, 'POST', `/api/students/${p2.id}/status`, { status: 'ARCHIVED', reason: 'Parallel guruh', leaveGroups: true })));
  const c2 = par2.map((x) => x.status);
  const left = await prisma.groupStudent.count({ where: { centerId, studentId: p2.id } });
  const st2 = await prisma.user.findUnique({ where: { id: p2.id }, select: { studentStatus: true } });
  check("parallel arxivlash (guruhdan chiqarish bilan): aynan bitta 200, 500 yo'q, a'zolik olingan", c2.filter((c) => c === 200).length === 1 && c2.every((c) => [200, 400, 409].includes(c)) && left === 0 && st2.studentStatus === 'ARCHIVED', json({ c2, left, st: st2.studentStatus }));

  // Sinov va ketma-ket o'tishlar boshqa o'quvchi bilan
  r = await api(editor, 'POST', `/api/students/${S.s2.id}/status`, { status: 'TRIAL' });
  check("holat: tahrirchi ACTIVE → TRIAL (200)", r.status === 200, `${r.status}`);
  r = await api(admin, 'POST', `/api/students/${S.s2.id}/status`, { status: 'ARCHIVED', reason: 'Qiziqmay qoldi' });
  check("holat: sinovdagi o'quvchini arxivlash (guruhsiz) (200)", r.status === 200 && r.json.leftGroups?.length === 0, json(r.json));
  const users = await api(admin, 'GET', '/api/users');
  check("Foydalanuvchilar bo'limi: arxivdagi o'quvchi ham ro'yxatda", users.json.users?.some((u) => u.id === s2.id) && users.json.users?.some((u) => u.id === p1.id), `${users.status}`);
}

// ---------------------------------------------------------------------------
// 11. Kirish kartasi (yangi parol)
// ---------------------------------------------------------------------------
async function loginCardTests(S) {
  const { admin, adminB, editor, viewer, teacher1, a, s1, s8 } = S;
  const url = `/api/students/${s1.id}/login-card`;
  const oldCookieUser = { ...s1, sv: 0 };
  const login = (identifier, password) =>
    fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier, password }) });
  const cookieOf = (res) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('crm_token='));

  let r = await api(admin, 'POST', url);
  const pw = r.json.password;
  check("kirish kartasi: 200, 8 belgili parol, telefon, ID, markaz nomi", r.status === 200 && typeof pw === 'string' && pw.length >= 8 && r.json.login?.phone === s1.phone && r.json.studentCode === 'P3A01' && r.json.centerName === a.center.name && r.json.isActive === true, json({ ...r.json, password: '***' }));
  check("kirish kartasi: javob keshlanmaydi (no-store)", /no-store/.test(r.headers.get('cache-control') || ''), `${r.headers.get('cache-control')}`);
  const dbu = await prisma.user.findUnique({ where: { id: s1.id }, select: { passwordHash: true, sessionVersion: true } });
  check("kirish kartasi: parol bazada xesh sifatida, ochiq matn emas; sessiya versiyasi oshdi", !!dbu.passwordHash && dbu.passwordHash !== pw && !dbu.passwordHash.includes(pw) && dbu.sessionVersion >= 1, `sv=${dbu.sessionVersion}`);

  let res = await login(s1.phone, pw);
  const cookie = cookieOf(res);
  check("kirish kartasi: yangi parol bilan telefon orqali kirish (200)", res.status === 200 && !!cookie, `${res.status}`);
  const me = await fetch(`${BASE}/api/auth/me`, { headers: { cookie } });
  const meJson = await me.json().catch(() => ({}));
  check("kirish kartasi: yangi sessiya amal qiladi", me.status === 200 && meJson.user?.id === s1.id, `${me.status}`);
  const old = await api(oldCookieUser, 'GET', '/api/auth/me');
  check("kirish kartasi: eski sessiya bekor bo'ldi (401)", old.status === 401, `${old.status}`);

  r = await api(admin, 'POST', url);
  const pw2 = r.json.password;
  check("kirish kartasi: qayta berilganda yangi parol boshqacha", r.status === 200 && pw2 !== pw, '');
  res = await login(s1.phone, pw);
  check("kirish kartasi: oldingi parol endi ishlamaydi (401)", res.status === 401, `${res.status}`);
  res = await login(s1.phone, pw2);
  check("kirish kartasi: oxirgi parol ishlaydi (200)", res.status === 200, `${res.status}`);

  await sleep(500);
  const logs = await prisma.auditLog.findMany({ where: { centerId: a.center.id, entityId: s1.id } });
  const text = json(logs);
  check("jurnal: parollar jurnalga yozilmagan, hodisa yozilgan", logs.some((x) => /Kirish kartasi/.test(x.summary)) && !text.includes(pw) && !text.includes(pw2), `${logs.length}`);

  // Kirishga yaroqsiz o'quvchi: telefon va email yo'q
  const nologin = await prisma.user.create({ data: { centerId: a.center.id, branchId: a.branch.id, fullName: `Kontaktsiz ${rand}`, role: 'STUDENT' } });
  r = await api(admin, 'POST', `/api/students/${nologin.id}/login-card`);
  check("kirish kartasi: telefon ham email ham yo'q — 400", r.status === 400, `${r.status} ${json(r.json)}`);
  const emailOnly = await prisma.user.create({ data: { centerId: a.center.id, branchId: a.branch.id, fullName: `Emailli ${rand}`, role: 'STUDENT', email: `emailonly.${rand}@itest.local` } });
  r = await api(admin, 'POST', `/api/students/${emailOnly.id}/login-card`);
  check("kirish kartasi: faqat email bilan ham beriladi", r.status === 200 && r.json.login?.email === emailOnly.email && r.json.login?.phone === null, json({ ...r.json, password: '***' }));
  r = await api(admin, 'POST', `/api/students/${s8.id}/login-card`);
  check("kirish kartasi: hisobi o'chirilgan o'quvchi — isActive=false belgisi bilan (UI ogohlantiradi)", r.status === 200 && r.json.isActive === false, `${r.status}`);

  r = await api(editor, 'POST', url);
  check("kirish kartasi: tahrir huquqi bor xodim bera oladi (200)", r.status === 200, `${r.status}`);
  r = await api(viewer, 'POST', url);
  check("kirish kartasi: faqat ko'rish huquqi — 403", r.status === 403, `${r.status}`);
  r = await api(teacher1, 'POST', url);
  check("kirish kartasi: o'qituvchi — 403", r.status === 403, `${r.status}`);
  r = await api(null, 'POST', url);
  check('kirish kartasi: kirmagan — 401', r.status === 401, `${r.status}`);
  r = await api(adminB, 'POST', url);
  check('kirish kartasi: boshqa markaz — 404 va parol o\'zgarmadi', r.status === 404, `${r.status}`);
  const keep = await prisma.user.findUnique({ where: { id: s1.id }, select: { sessionVersion: true } });
  check("kirish kartasi: rad etilgan so'rovlar parolni o'zgartirmadi (sessiya versiyasi 3)", keep.sessionVersion === 3, `sv=${keep.sessionVersion}`);
}

// ---------------------------------------------------------------------------
// 12. /api/users kengaytmasi (o'quvchi yaratish)
// ---------------------------------------------------------------------------
async function usersExtensionTests(S) {
  const { admin, editor, reception, a } = S;
  const create = (user, body) => api(user, 'POST', '/api/users', body);
  const base = (extra = {}) => ({ role: 'STUDENT', fullName: `Yangi Talaba ${rand}`, phone: phone(), ...extra });

  const full = base({
    generatePassword: true,
    birthDate: '2012-05-20',
    gender: 'FEMALE',
    shift: 'AFTERNOON',
    school: '5-maktab',
    gradeLevel: '6-sinf',
    address: 'Toshkent',
    phone2: phone(),
    registeredOn: '2026-12-01',
    tags: ['yangi', 'IELTS'],
    studentStatus: 'TRIAL',
    customFields: { [S.reqFieldKey]: 'AB1234567' },
    guardians: [
      { fullName: 'Ota Yangi', relation: 'FATHER', phone: phone() },
      { fullName: 'Ona Yangi', relation: 'MOTHER', phone: phone(), isPrimary: true },
    ],
  });
  let r = await create(admin, full);
  const id = r.json.user?.id;
  check("yaratish: to'liq profil bilan 201, ID berildi, parol bir marta qaytdi (no-store)", r.status === 201 && !!r.json.user?.studentCode && typeof r.json.initialPassword === 'string' && r.json.initialPassword.length >= 8 && /no-store/.test(r.headers.get('cache-control') || ''), json({ ...r.json, initialPassword: '***' }));
  const row = await prisma.user.findUnique({ where: { id }, include: { guardians: true } });
  check("yaratish: profil maydonlari, sinov holati va teglar saqlandi", row?.gender === 'FEMALE' && row.shift === 'AFTERNOON' && row.school === '5-maktab' && row.gradeLevel === '6-sinf' && row.birthDate === '2012-05-20' && row.studentStatus === 'TRIAL' && json(row.tags) === json(['yangi', 'IELTS']) && row.registeredOn === '2026-12-01', json({ g: row?.gender, s: row?.studentStatus, t: row?.tags }));
  check("yaratish: qo'shimcha maydon qiymati saqlandi", row?.customFields?.[S.reqFieldKey] === 'AB1234567', json(row?.customFields));
  check("yaratish: 2 ta ota-ona kontakti, bittasi (Ona) asosiy", row?.guardians?.length === 2 && row.guardians.filter((g) => g.isPrimary).length === 1 && row.guardians.find((g) => g.isPrimary)?.relation === 'MOTHER', json(row?.guardians?.map((g) => [g.relation, g.isPrimary])));
  const loginRes = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: row.phone, password: r.json.initialPassword }) });
  check("yaratish: yaratilgan parol bilan kirish mumkin (200)", loginRes.status === 200, `${loginRes.status}`);
  await sleep(400);
  const created = await prisma.auditLog.findFirst({ where: { centerId: a.center.id, entityType: 'User', entityId: id, action: 'CREATE' } });
  check("yaratish: jurnalda holat va kontaktlar soni bor, parol yo'q", created?.after?.studentStatus === 'TRIAL' && created?.after?.guardianCount === 2 && !json(created).includes(r.json.initialPassword), json(created?.after));

  // Eski (minimal) forma o'zgarmagan: yangi maydonlarsiz ham ishlaydi, majburiy qo'shimcha maydon bo'lsa ham
  r = await create(admin, { ...base(), password: 'secret123' });
  const legacy = await prisma.user.findUnique({ where: { id: r.json.user?.id }, include: { guardians: true } });
  check("yaratish: eski forma (faqat ism, telefon, parol) 201, holat ACTIVE, kontaktlar yo'q, parol qaytmaydi", r.status === 201 && legacy?.studentStatus === 'ACTIVE' && legacy.guardians.length === 0 && r.json.initialPassword === undefined && !!r.json.user?.studentCode, json(r.json));
  r = await create(reception, { ...base(), password: 'secret123' });
  check("yaratish: qabulxona 201", r.status === 201, `${r.status}`);

  const bad = [
    ['holat ARCHIVED', base({ generatePassword: true, studentStatus: 'ARCHIVED' })],
    ['holat GRADUATED', base({ generatePassword: true, studentStatus: 'GRADUATED' })],
    ["kelajak tug'ilgan sana", base({ generatePassword: true, birthDate: '2999-01-01' })],
    ["noto'g'ri tug'ilgan sana", base({ generatePassword: true, birthDate: 'abc' })],
    ['6 ta ota-ona', base({ generatePassword: true, guardians: Array.from({ length: 6 }, (_, i) => ({ fullName: `Ota ${i}`, phone: phone() })) })],
    ['telefonsiz ota-ona', base({ generatePassword: true, guardians: [{ fullName: 'Telefonsiz' }] })],
    ["noto'g'ri jins", base({ generatePassword: true, gender: 'Q' })],
    ['majburiy maydonsiz (customFields yuborilsa)', base({ generatePassword: true, customFields: {} })],
    ["noma'lum maydon", base({ generatePassword: true, customFields: { yoq_maydon: 'x', [S.reqFieldKey]: 'AB1' } })],
    ['qisqa parol', base({ password: '123' })],
    ['xodim uchun generatePassword (parol yaratilmaydi)', { role: 'TEACHER', fullName: `Ustoz ${rand}`, phone: phone(), generatePassword: true }],
  ];
  for (const [name, body] of bad) {
    r = await create(admin, body);
    check(`yaratish: ${name} — 400`, r.status === 400, `${r.status} ${json(r.json)}`);
  }
  const dup = base({ password: 'secret123' });
  await create(admin, dup);
  r = await create(admin, { ...base({ password: 'secret123' }), phone: dup.phone });
  check('yaratish: takroriy telefon — 409', r.status === 409, `${r.status}`);
  r = await create(editor, base({ password: 'secret123' }));
  check("yaratish: yaratish huquqisiz (tahrirchi) — 403", r.status === 403, `${r.status}`);
  r = await create(null, base({ password: 'secret123' }));
  check('yaratish: kirmagan — 401', r.status === 401, `${r.status}`);
}

// ---------------------------------------------------------------------------
// 13. Xabar auditoriyasi: arxiv/bitirgan o'quvchilar "faol" ro'yxatga kirmaydi
// ---------------------------------------------------------------------------
async function audienceTests(S) {
  const { admin, adminB, a } = S;
  const centerId = a.center.id;
  const count = (where) => prisma.user.count({ where: { centerId, role: 'STUDENT', ...where } });
  const ask = (user, studentStatus) => api(user, 'POST', '/api/messages/audience', { audience: { type: 'students', studentStatus }, toStudents: true, toParents: false, sms: true, telegram: false });

  const activeWant = await count({ isActive: true, studentStatus: { in: ['ACTIVE', 'TRIAL'] } });
  const inactiveWant = await count({ OR: [{ isActive: false }, { studentStatus: { in: ['GRADUATED', 'ARCHIVED'] } }] });
  const allWant = await count({});
  const archived = await count({ studentStatus: 'ARCHIVED' });
  let r = await ask(admin, 'ACTIVE');
  check(`auditoriya: "faol" — arxiv/bitirgan/hisobi o'chiriqlar kirmaydi (${activeWant})`, r.status === 200 && r.json.subjects === activeWant, json({ got: r.json.subjects, want: activeWant }));
  r = await ask(admin, 'INACTIVE');
  check(`auditoriya: "nofaol" — arxiv, bitirgan yoki hisobi o'chirilgan (${inactiveWant})`, r.status === 200 && r.json.subjects === inactiveWant && archived >= 2, json({ got: r.json.subjects, want: inactiveWant, archived }));
  r = await ask(admin, 'ALL');
  check(`auditoriya: "hammasi" (${allWant})`, r.status === 200 && r.json.subjects === allWant, json({ got: r.json.subjects, want: allWant }));
  check("auditoriya: faol + nofaol = hammasi", (await ask(admin, 'ACTIVE')).json.subjects + (await ask(admin, 'INACTIVE')).json.subjects === allWant);
  r = await ask(adminB, 'ALL');
  check("auditoriya: B markazda faqat o'z o'quvchilari (1)", r.status === 200 && r.json.subjects === 1, json(r.json.subjects));
}

// ---------------------------------------------------------------------------
// 14. Hamma marshrutlar: kirmagan (401) va boshqa markaz (404) bir xil tekshiriladi
// ---------------------------------------------------------------------------
async function sweepTests(S) {
  const { admin, adminB, s1, sB } = S;
  const routes = [
    ['GET', (id) => `/api/students/${id}`],
    ['PATCH', (id) => `/api/students/${id}`, { gradeLevel: 'X' }],
    ['POST', (id) => `/api/students/${id}/status`, { status: 'TRIAL' }],
    ['POST', (id) => `/api/students/${id}/transfer-branch`, { branchId: S.a.branch.id }],
    ['POST', (id) => `/api/students/${id}/guardians`, { fullName: 'Begona', phone: '+998901119900' }],
    ['GET', (id) => `/api/students/${id}/notes`],
    ['POST', (id) => `/api/students/${id}/notes`, { text: 'Begona' }],
    ['GET', (id) => `/api/students/${id}/photo`],
    ['POST', (id) => `/api/students/${id}/login-card`],
    ['GET', (id) => `/api/students/${id}/documents`],
    ['GET', (id) => `/api/students/${id}/documents?draft=contract`],
    ['GET', (id) => `/api/students/${id}/tabs/attendance`],
    ['GET', (id) => `/api/students/${id}/tabs/homework`],
    ['GET', (id) => `/api/students/${id}/tabs/communications`],
    ['GET', (id) => `/api/students/${id}/tabs/activity`],
  ];
  for (const [method, path, body] of routes) {
    const label = `${method} ${path(':id').replace(':id', '{id}')}`;
    const anon = await api(null, method, path(s1.id), body);
    check(`${label}: kirmagan — 401`, anon.status === 401, `${anon.status}`);
    const cross = await api(admin, method, path(sB.id), body);
    check(`${label}: A admini B o'quvchisiga — 404`, cross.status === 404, `${cross.status}`);
    const crossB = await api(adminB, method, path(s1.id), body);
    check(`${label}: B admini A o'quvchisiga — 404`, crossB.status === 404, `${crossB.status}`);
  }
  const noStudent = await api(admin, 'GET', '/api/students/yoq-id-123');
  check("mavjud bo'lmagan o'quvchi ID'si — 404", noStudent.status === 404, `${noStudent.status}`);
}

/** 3c: arxivdagi o'quvchini guruhga qo'shish taqiqi, guruh variantlari ro'yxati va "a'zolikni davom ettirish" */
async function profileActionTests(S) {
  const { admin, adminB, viewer, accountant, a, s1, s5, s6, gA1, gA2 } = S;
  const centerId = a.center.id;

  // --- Arxivdagi o'quvchi guruhga qo'shilmaydi ---
  // Oldingi bo'limlar s5 ni tiklagan bo'lishi mumkin: holatni aniq o'rnatamiz
  await prisma.groupStudent.deleteMany({ where: { centerId, studentId: s5.id } });
  await prisma.user.update({ where: { id: s5.id }, data: { studentStatus: 'ARCHIVED' } });
  let r = await api(admin, 'POST', `/api/groups/${gA1.id}/students`, { studentId: s5.id });
  check("guruh: arxivdagi o'quvchini qo'shib bo'lmaydi (409)", r.status === 409 && /tiklang/i.test(r.json.error ?? ''), `${r.status} ${json(r.json)}`);
  check("guruh: rad etilganda a'zolik yaratilmadi", (await prisma.groupStudent.count({ where: { centerId, studentId: s5.id } })) === 0);

  // --- Guruh variantlari (qo'shish / ko'chirish oynalari uchun) ---
  const go = (id) => `/api/students/${id}/group-options`;
  r = await api(admin, 'GET', go(s6.id));
  const g1 = r.json.groups?.find((g) => g.id === gA1.id);
  const g2 = r.json.groups?.find((g) => g.id === gA2.id);
  check("variantlar: a'zo bo'lgan guruh member=true, boshqasi member=false", r.status === 200 && g1?.member === true && g2?.member === false, json(r.json).slice(0, 300));
  check('variantlar: kurs, ustoz, jadval va filial nomi bor', !!g1 && !!g1.course && !!g1.teacher && /09:00/.test(g1.time) && !!g1.branchName, json(g1));
  check("variantlar: boshqa markaz guruhlari ko'rinmaydi", r.json.groups?.every((g) => g.id !== S.gB1.id) === true);
  r = await api(admin, 'GET', go(s5.id));
  check("variantlar: arxivdagi o'quvchi uchun archived=true", r.status === 200 && r.json.archived === true, json(r.json).slice(0, 200));
  r = await api(viewer, 'GET', go(s6.id));
  check("variantlar: guruh tahrirlash huquqisiz — 403", r.status === 403, `${r.status}`);
  r = await api(accountant, 'GET', go(s6.id));
  check("variantlar: buxgalter (guruh huquqisiz) — 403", r.status === 403, `${r.status}`);
  r = await api(adminB, 'GET', go(s6.id));
  check('variantlar: boshqa markaz — 404', r.status === 404, `${r.status}`);
  r = await api(null, 'GET', go(s6.id));
  check('variantlar: kirmagan — 401', r.status === 401, `${r.status}`);

  // --- A'zolikni davom ettirish (muzlatishni sanadan tugatish) ---
  const stu = await prisma.user.create({
    data: {
      centerId,
      branchId: a.branch.id,
      fullName: `Davom ${rand}`,
      email: `resume.${rand}@itest.local`,
      role: 'STUDENT',
      studentCode: 'P3A90',
    },
  });
  r = await api(admin, 'POST', `/api/groups/${gA2.id}/students`, { studentId: stu.id, startDate: TODAY });
  check("davom: sinov o'quvchisi guruhga qo'shildi", r.status === 201 || r.status === 200, `${r.status} ${json(r.json)}`);
  const bill = `/api/students/${stu.id}/billing`;
  const balanceOf = async () => json((await api(admin, 'GET', bill)).json.balance);

  r = await api(admin, 'POST', bill, { action: 'freeze', groupId: gA2.id, fromDate: addDays(TODAY, 2), toDate: addDays(TODAY, 9), reason: 'Sinov' });
  const f1 = r.json.freeze;
  check('davom: muzlatish yaratildi (201)', r.status === 201 && !!f1?.id, `${r.status} ${json(r.json)}`);
  if (!f1?.id) return;

  r = await api(admin, 'POST', bill, { action: 'resumeFreeze', freezeId: f1.id, date: 'kecha' });
  check("davom: noto'g'ri sana — 400", r.status === 400, `${r.status} ${json(r.json)}`);
  r = await api(admin, 'POST', bill, { action: 'resumeFreeze', freezeId: 'yoq-id' });
  check('davom: mavjud bo\'lmagan muzlatish — 404', r.status === 404, `${r.status}`);
  r = await api(viewer, 'POST', bill, { action: 'resumeFreeze', freezeId: f1.id, date: addDays(TODAY, 5) });
  check("davom: moliya huquqisiz — 403", r.status === 403, `${r.status}`);
  r = await api(adminB, 'POST', bill, { action: 'resumeFreeze', freezeId: f1.id, date: addDays(TODAY, 5) });
  check('davom: boshqa markaz — 404', r.status === 404, `${r.status}`);
  check("davom: rad etilganda muzlatish o'zgarmadi", (await prisma.groupFreeze.findUnique({ where: { id: f1.id } })).toDate === addDays(TODAY, 9));

  r = await api(admin, 'POST', bill, { action: 'resumeFreeze', freezeId: f1.id, date: addDays(TODAY, 5) });
  const cut = await prisma.groupFreeze.findUnique({ where: { id: f1.id } });
  check("davom: muzlatish davom ettirish kunidan oldingi kunda tugadi", r.status === 200 && r.json.cancelled === false && r.json.toDate === addDays(TODAY, 4) && cut.toDate === addDays(TODAY, 4) && cut.cancelledAt === null, `${r.status} ${json(r.json)} ${json(cut)}`);
  r = await api(admin, 'POST', bill, { action: 'resumeFreeze', freezeId: f1.id, date: addDays(TODAY, 5) });
  check("davom: muzlatish allaqachon tugagan (409)", r.status === 409, `${r.status} ${json(r.json)}`);
  const bal1 = await balanceOf();

  // Boshlanish sanasida davom ettirish = muzlatishni to'liq bekor qilish; balans muzlatishdan oldingi holatga qaytadi
  r = await api(admin, 'POST', bill, { action: 'freeze', groupId: gA2.id, fromDate: addDays(TODAY, 12), toDate: addDays(TODAY, 15) });
  const f2 = r.json.freeze;
  check("davom: ikkinchi muzlatish yaratildi", r.status === 201 && !!f2?.id, `${r.status} ${json(r.json)}`);
  r = await api(admin, 'POST', bill, { action: 'resumeFreeze', freezeId: f2?.id, date: addDays(TODAY, 12) });
  const f2row = await prisma.groupFreeze.findUnique({ where: { id: f2.id } });
  check("davom: boshlanish kunidan davom ettirilsa muzlatish bekor qilinadi", r.status === 200 && r.json.cancelled === true && !!f2row.cancelledAt, `${r.status} ${json(r.json)}`);
  check("davom: bekor qilingandan keyin balans oldingi holatga teng (hisob-kitob idempotent)", (await balanceOf()) === bal1, `${await balanceOf()} != ${bal1}`);
  r = await api(admin, 'POST', bill, { action: 'resumeFreeze', freezeId: f2.id, date: addDays(TODAY, 12) });
  check('davom: bekor qilingan muzlatishni davom ettirib bo\'lmaydi (404)', r.status === 404, `${r.status} ${json(r.json)}`);
  const audits = await prisma.auditLog.count({ where: { centerId, entityType: 'GroupFreeze', entityId: { in: [f1.id, f2.id] }, action: { in: ['UPDATE', 'CANCEL'] } } });
  check("davom: amallar jurnalga yozildi", audits >= 2, `${audits}`);
  void s1;
}

async function cleanup(S) {
  try {
    const ids = [S.a.center.id, S.b.center.id];
    // Guruh -> o'qituvchi aloqasi RESTRICT: avval guruhlarni o'chiramiz, keyin markazlarni (qolganlari cascade)
    await prisma.group.deleteMany({ where: { centerId: { in: ids } } });
    await prisma.center.deleteMany({ where: { id: { in: ids } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}

let S;
try {
  console.log(`Baza: ${dbName} | Server: ${BASE} | Bugun: ${TODAY}`);
  S = await seed();
  await listTests(S);
  await profileTests(S);
  await customFieldTests(S);
  await guardianTests(S);
  await noteTests(S);
  await photoTests(S);
  await documentTests(S);
  await tabTests(S);
  await flowTests(S);
  await statusExtraTests(S);
  await loginCardTests(S);
  await usersExtensionTests(S);
  await audienceTests(S);
  await profileActionTests(S);
  await sweepTests(S);
} catch (e) {
  check('skript xatosiz tugadi', false, e.stack || String(e));
} finally {
  if (S) await cleanup(S);
  await prisma.$disconnect();
}

const failed = results.filter((x) => !x.ok);
console.log(`\nNatija: ${results.length - failed.length}/${results.length} o'tdi${failed.length ? `, ${failed.length} ta xato` : ''}`);
process.exit(failed.length ? 1 : 0);
