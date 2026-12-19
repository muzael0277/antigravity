/**
 * Integratsiya tekshiruvi (HTTP): kengaytirilgan to'lovlar — bo'lingan to'lov, takror yuborishdan himoya,
 * qisman/to'liq qaytarish va qaytarish cheklari, to'lovni bekor qilish, to'lov maqsadi, markazlararo izolyatsiya,
 * parallel so'rovlar, hisobot va Excel eksporti.
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi. Baza nomi `exxo_upgrade`, `*_test` yoki `*_itest`
 * bo'lmasa, to'xtaydi (production bazaga hech qachon yozmaydi). Ulanish satri hech qachon chop etilmaydi.
 * Yaratilgan markazlar oxirida o'chiriladi.
 *
 * Ishga tushirish (test baza bilan, `npm test` ga kirmaydi):
 *   DATABASE_URL=<test baza> JWT_SECRET=<kamida 16 belgi> npx next build
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> npx next start -p 3999
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> NO_PROXY=127.0.0.1 node scripts/integration/phase2-payments.mjs
 */
import { PrismaClient } from '@prisma/client';
import { SignJWT } from 'jose';
import ExcelJS from 'exceljs';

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
  const tail = ok || !detail ? '' : `  -> ${String(detail).slice(0, 500)}`;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${tail}`);
}

async function cookieFor(user) {
  const token = await new SignJWT({ userId: user.id, role: user.role, centerId: user.centerId, sv: 0 })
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
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const tashkentToday = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const M = tashkentToday().slice(0, 7);
const key = (tag) => `it-${rand}-${tag}`;
const json = (v) => JSON.stringify(v);

// Telefonlar bazada global unikal: har bir ishga tushirishda boshqa raqam
let phoneSeq = 0;
const phone = () => `+998${String((Date.now() * 10 + phoneSeq++) % 1_000_000_000).padStart(9, '0')}`;

async function seed() {
  const mk = async (tag) => {
    const center = await prisma.center.create({
      data: { name: `ITEST ${tag} ${rand}`, slug: `itest2-${tag}-${rand}`, billingStartedAt: new Date('2026-12-01T00:00:00Z') },
    });
    const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
    const user = (role, n, extra = {}) =>
      prisma.user.create({
        data: {
          centerId: center.id,
          branchId: branch.id,
          fullName: extra.fullName ?? `${role} ${tag} ${n}`,
          email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest.local`,
          role,
          ...extra,
        },
      });
    return { center, branch, user };
  };
  const a = await mk('a');
  const b = await mk('b');
  const admin = await a.user('ADMIN', 1);
  const teacher = await a.user('TEACHER', 1);
  const accountant = await a.user('ACCOUNTANT', 1);
  const s1 = await a.user('STUDENT', 1, { fullName: `Aziz Karimov ${rand}`, phone: phone(), studentCode: 'ZT0001' });
  const s2 = await a.user('STUDENT', 2, { fullName: `Bekzod Aliyev ${rand}`, phone: phone(), studentCode: 'ZT0002' });
  const s3 = await a.user('STUDENT', 3, { fullName: `Davron Sobirov ${rand}`, phone: phone(), studentCode: 'ZT0003', isActive: false });
  const adminB = await b.user('ADMIN', 1);
  const teacherB = await b.user('TEACHER', 1);
  const sB = await b.user('STUDENT', 1, { fullName: `Aziz Karimov ${rand}`, phone: phone(), studentCode: 'ZT0001' });
  const courseA = await prisma.course.create({
    data: { centerId: a.center.id, branchId: a.branch.id, name: `IELTS ${rand}`, monthlyFee: 260000, durationMonths: 3 },
  });
  const courseB = await prisma.course.create({
    data: { centerId: b.center.id, branchId: b.branch.id, name: `IELTS-B ${rand}`, monthlyFee: 200000, durationMonths: 3 },
  });
  const mkGroup = (center, branch, course, t, name) =>
    prisma.group.create({
      data: {
        centerId: center.id,
        branchId: branch.id,
        courseId: course.id,
        teacherId: t.id,
        name,
        daysOfWeek: 'Du-Chor-Ju',
        startTime: '09:00',
        endTime: '11:00',
      },
    });
  const gA1 = await mkGroup(a.center, a.branch, courseA, teacher, `GA1-${rand}`);
  const gA2 = await mkGroup(a.center, a.branch, courseA, teacher, `GA2-${rand}`);
  const gB1 = await mkGroup(b.center, b.branch, courseB, teacherB, `GB1-${rand}`);
  await prisma.groupStudent.create({ data: { centerId: a.center.id, groupId: gA1.id, studentId: s1.id } });
  // s1 uchun joriy oy hisobi: 260 000 (boshlang'ich balans −260 000)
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
  return { a, b, admin, teacher, accountant, s1, s2, s3, adminB, sB, courseA, gA1, gA2, gB1 };
}

const balanceOf = async (admin, studentId) => (await api(admin, 'GET', `/api/students/${studentId}/billing`)).json.balance?.balance;
const countPayments = (S, extra = {}) => prisma.payment.count({ where: { centerId: S.a.center.id, ...extra } });

async function searchTests(S) {
  const { admin, adminB, teacher, s1, s2, s3, sB } = S;
  let r = await api(admin, 'GET', `/api/finance/students?q=${encodeURIComponent(`Karimov ${rand}`)}`);
  check("qidiruv: ism bo'yicha o'quvchi topiladi", r.status === 200 && r.json.students?.length === 1 && r.json.students[0].id === s1.id, json(r.json));
  const hit = r.json.students?.[0];
  check("qidiruv: balans (−260 000), kod va guruhlar qaytadi", hit?.balance === -260000 && hit?.studentCode === 'ZT0001' && hit?.groups?.length === 1 && hit?.isActive === true, json(hit));

  r = await api(admin, 'GET', `/api/finance/students?q=${encodeURIComponent(s1.phone.slice(-6))}`);
  check("qidiruv: telefon bo'yicha", r.status === 200 && r.json.students?.some((x) => x.id === s1.id), json(r.json));
  r = await api(admin, 'GET', '/api/finance/students?q=zt0001');
  check("qidiruv: o'quvchi ID'si bo'yicha (kichik harf bilan ham)", r.status === 200 && r.json.students?.length === 1 && r.json.students[0].id === s1.id, json(r.json));
  r = await api(admin, 'GET', '/api/finance/students');
  const ids = (r.json.students || []).map((x) => x.id);
  check("bo'sh qidiruv: faqat shu markaz o'quvchilari, nofaol oxirida", r.status === 200 && ids.includes(s1.id) && ids.includes(s2.id) && !ids.includes(sB.id) && ids.at(-1) === s3.id, json(ids));
  check("nofaol o'quvchi belgisi bilan qaytadi", r.json.students?.find((x) => x.id === s3.id)?.isActive === false);

  r = await api(adminB, 'GET', `/api/finance/students?q=${encodeURIComponent(`Karimov ${rand}`)}`);
  check("izolyatsiya: boshqa markaz faqat o'z o'quvchisini ko'radi", r.status === 200 && r.json.students?.length === 1 && r.json.students[0].id === sB.id, json(r.json));
  r = await api(adminB, 'GET', '/api/finance/students?q=ZT0002');
  check("izolyatsiya: boshqa markazda A markaz o'quvchisi topilmaydi", r.status === 200 && r.json.students?.length === 0, json(r.json));
  r = await api(teacher, 'GET', '/api/finance/students?q=a');
  check("qidiruv: o'qituvchiga ruxsat yo'q (403)", r.status === 403, `${r.status}`);
  r = await api(null, 'GET', '/api/finance/students?q=a');
  check('qidiruv: kirmagan foydalanuvchi (401)', r.status === 401, `${r.status}`);
}

async function createTests(S) {
  const { admin, accountant, teacher, adminB, s1, s2, sB, gA1, gA2, gB1 } = S;
  const post = (user, body) => api(user, 'POST', '/api/finance', { type: 'payment', forMonth: M, ...body });

  check("boshlang'ich balans −260 000", (await balanceOf(admin, s1.id)) === -260000, `${await balanceOf(admin, s1.id)}`);

  // 1) oddiy to'lov + chek
  let r = await post(admin, { studentId: s1.id, lines: [{ amount: 100000, method: 'CASH' }], idempotencyKey: key('k1') });
  check("to'lov 100 000: 201", r.status === 201 && r.json.replay === false, json(r.json).slice(0, 300));
  S.p1 = r.json.payment;
  S.p1Receipt = r.json.receipt;
  check("to'lov: chek raqami bilan qaytadi", Number.isInteger(r.json.receipt?.number) && r.json.receipt?.data?.kind === 'PAYMENT', json(r.json.receipt).slice(0, 200));
  check("to'lov: maqsad O'QISH (TUITION), usul CASH", S.p1?.purpose === 'TUITION' && S.p1?.method === 'CASH', json(S.p1));
  check("to'lovdan keyin balans −160 000", (await balanceOf(admin, s1.id)) === -160000);

  // 2) takror yuborish (kalit) — qayta o'ynatiladi
  r = await post(admin, { studentId: s1.id, lines: [{ amount: 100000, method: 'CASH' }], idempotencyKey: key('k1') });
  check("takror yuborish: 200 va replay=true, yangi to'lov yo'q", r.status === 200 && r.json.replay === true && r.json.payment?.id === S.p1.id && (await countPayments(S, { studentId: s1.id })) === 1, `${r.status} ${json(r.json).slice(0, 200)}`);
  check("takror yuborish: balans o'zgarmadi", (await balanceOf(admin, s1.id)) === -160000);

  // 3) bir vaqtdagi bir xil kalit: faqat bitta to'lov
  const parallel = await Promise.all(
    Array.from({ length: 6 }, () => post(admin, { studentId: s1.id, lines: [{ amount: 50000, method: 'CLICK' }], idempotencyKey: key('k2') })),
  );
  const created = parallel.filter((x) => x.status === 201).length;
  const okAll = parallel.every((x) => x.status === 200 || x.status === 201);
  const sameId = new Set(parallel.map((x) => x.json.payment?.id)).size === 1;
  check("parallel 6 ta bir xil kalit: hammasi 200/201 (409 yo'q)", okAll, parallel.map((x) => x.status).join());
  check('parallel bir xil kalit: aynan bitta 201, qolganlari replay', created === 1 && sameId, `${created} / ${sameId}`);
  check("parallel bir xil kalit: bazada bitta to'lov va bitta kalit", (await countPayments(S, { studentId: s1.id, amount: 50000 })) === 1 && (await prisma.paymentRequestKey.count({ where: { centerId: S.a.center.id, key: key('k2') } })) === 1);
  check("parallel bir xil kalit: hammasiga bitta chek raqami", new Set(parallel.map((x) => x.json.receipt?.number)).size === 1 && parallel[0].json.receipt?.number > 0, parallel.map((x) => x.json.receipt?.number).join());

  // 4) takror to'lov ogohlantirishi (yaqinda bir xil summa): tasdiqsiz 409, tasdiq bilan saqlanadi
  const before = await countPayments(S, { studentId: s1.id });
  r = await post(admin, { studentId: s1.id, lines: [{ amount: 100000, method: 'CASH' }], idempotencyKey: key('k3') });
  check("takror to'lov (10 daqiqa ichida bir xil summa): 409 duplicateWarning", r.status === 409 && r.json.duplicateWarning === true && /100\s000/.test(r.json.error || ''), json(r.json));
  check("takror to'lov ogohlantirishi: bazaga yozilmadi", (await countPayments(S, { studentId: s1.id })) === before);
  r = await post(admin, { studentId: s1.id, lines: [{ amount: 100000, method: 'CASH' }], idempotencyKey: key('k3'), confirmDuplicate: true });
  check("takror to'lov: tasdiq bilan 201 (xuddi shu kalit)", r.status === 201, json(r.json));
  r = await post(admin, { studentId: s1.id, lines: [{ amount: 100000, method: 'CASH' }], idempotencyKey: key('k3') });
  check("tasdiqlangan to'lovni qayta yuborish: replay (409 emas)", r.status === 200 && r.json.replay === true, `${r.status} ${json(r.json).slice(0, 200)}`);
  check("takror to'lov: jami 3 ta to'lov (100k, 50k, 100k)", (await countPayments(S, { studentId: s1.id })) === before + 1);
  check("balans −10 000 (250 000 − 260 000)", (await balanceOf(admin, s1.id)) === -10000, `${await balanceOf(admin, s1.id)}`);
  r = await post(admin, { studentId: s1.id, lines: [{ amount: 100001, method: 'CASH' }] });
  check("boshqa summa: ogohlantirishsiz 201", r.status === 201, json(r.json));
  S.p1b = r.json.payment;

  // 5) bo'lingan to'lov: 3 usul/maqsad + chegirma
  const b0 = await balanceOf(admin, s1.id);
  r = await post(admin, {
    studentId: s1.id,
    lines: [
      { amount: 60000, method: 'CASH' },
      { amount: 40000, method: 'UZUM' },
      { amount: 30000, method: 'OTHER', methodLabel: 'Humo kartasi', purpose: 'BOOKS' },
    ],
    discount: 10000,
    discountReason: 'Aksiya',
    idempotencyKey: key('k4'),
  });
  check("bo'lingan to'lov (3 qator + chegirma): 201", r.status === 201 && r.json.payments?.length === 3, json(r.json).slice(0, 300));
  const rows = r.json.payments || [];
  S.split = rows;
  S.splitReceipt = r.json.receipt;
  check("bo'lingan to'lov: bitta batchId, qator tartibi 0,1,2", rows.length === 3 && !!rows[0].batchId && rows.every((x) => x.batchId === rows[0].batchId) && rows.map((x) => x.batchSeq).join() === '0,1,2', json(rows.map((x) => [x.batchId, x.batchSeq])));
  check("bo'lingan to'lov: chegirma faqat birinchi o'qish qatorida, sabab bilan", rows[0]?.discount === 10000 && rows[0]?.discountReason === 'Aksiya' && rows[1]?.discount === 0 && rows[2]?.discount === 0, json(rows.map((x) => [x.discount, x.discountReason])));
  check("bo'lingan to'lov: usul va maqsad qatorlar bo'yicha (UZUM, OTHER+nom, BOOKS)", rows[1]?.method === 'UZUM' && rows[2]?.method === 'OTHER' && rows[2]?.methodLabel === 'Humo kartasi' && rows[2]?.purpose === 'BOOKS', json(rows.map((x) => [x.method, x.methodLabel, x.purpose])));
  check("bo'lingan to'lov: bitta umumiy chek (3 qator, jami 130 000)", S.splitReceipt?.data?.lines?.length === 3 && S.splitReceipt?.data?.amount === 130000, json(S.splitReceipt?.data).slice(0, 300));
  check("bo'lingan to'lov: faqat o'qish qismi + chegirma balansga (+110 000), kitob kirmaydi", (await balanceOf(admin, s1.id)) === b0 + 110000, `${b0} -> ${await balanceOf(admin, s1.id)}`);
  check("bo'lingan to'lov: bazada 3 qator, bitta chek", (await prisma.payment.count({ where: { batchId: rows[0]?.batchId } })) === 3 && (await prisma.receipt.count({ where: { payment: { batchId: rows[0]?.batchId } } })) === 1);

  // 6) tekshiruv xatolari: hech narsa saqlanmaydi
  const n0 = await countPayments(S);
  const bad = async (name, user, body, status = 400) => {
    const x = await post(user, body);
    check(name, x.status === status, `${x.status} ${json(x.json).slice(0, 200)}`);
    return x;
  };
  await bad("chegirma sababsiz: 400", admin, { studentId: s1.id, lines: [{ amount: 30000 }], discount: 5000 });
  await bad("chegirma faqat kitob qatorida: 400", admin, { studentId: s1.id, lines: [{ amount: 30000, purpose: 'BOOKS' }], discount: 5000, discountReason: 'Sabab' });
  await bad("7 ta qator: 400", admin, { studentId: s1.id, lines: Array.from({ length: 7 }, () => ({ amount: 1000 })) });
  await bad("summa 0: 400", admin, { studentId: s1.id, lines: [{ amount: 0 }] });
  await bad("manfiy summa: 400", admin, { studentId: s1.id, lines: [{ amount: -5000 }] });
  await bad("matn summa: 400", admin, { studentId: s1.id, lines: [{ amount: 'abc' }] });
  await bad("'Boshqa' usul nomsiz: 400", admin, { studentId: s1.id, lines: [{ amount: 1000, method: 'OTHER' }] });
  await bad("noma'lum usul: 400 (jimgina naqdga aylanmaydi)", admin, { studentId: s1.id, lines: [{ amount: 1000, method: 'BITCOIN' }] });
  await bad("noma'lum maqsad: 400", admin, { studentId: s1.id, lines: [{ amount: 1000, purpose: 'GIFT' }] });
  await bad("qatorlar massiv emas: 400", admin, { studentId: s1.id, lines: 'x' });
  await bad("bo'sh qatorlar: 400", admin, { studentId: s1.id, lines: [] });
  await bad("o'quvchi ko'rsatilmagan: 400", admin, { lines: [{ amount: 1000 }] });
  check("rad etilgan so'rovlar bazaga hech narsa yozmadi", (await countPayments(S)) === n0, `${await countPayments(S)}/${n0}`);

  // 7) markazlararo izolyatsiya
  await bad("boshqa markaz admini A o'quvchisiga to'lov qo'sha olmaydi (400)", adminB, { studentId: s1.id, lines: [{ amount: 12345 }] });
  await bad("o'qituvchi (o'quvchi emas) ID'siga to'lov: 400", admin, { studentId: teacher.id, lines: [{ amount: 12345 }] });
  await bad("boshqa markaz guruhiga belgilash: 400", admin, { studentId: s1.id, lines: [{ amount: 12345, groupId: gB1.id }] });
  await bad("o'quvchi a'zo bo'lmagan guruhga belgilash: 400", admin, { studentId: s1.id, lines: [{ amount: 12345, groupId: gA2.id }] });
  check("izolyatsiya: rad etilganlar bazaga yozilmadi", (await countPayments(S)) === n0);
  r = await post(admin, { studentId: s1.id, lines: [{ amount: 20000, method: 'CASH', groupId: gA1.id }] });
  check("o'z guruhiga belgilash: 201 va groupId saqlanadi", r.status === 201 && r.json.payment?.groupId === gA1.id && r.json.payment?.group?.name === gA1.name, json(r.json).slice(0, 300));

  // 8) eski (lines'siz) so'rov shakli ishlaydi
  r = await post(admin, { studentId: s1.id, amount: 25000, method: 'CLICK' });
  check("orqaga moslik: lines'siz eski shakl (amount, method): 201", r.status === 201 && r.json.payment?.amount === 25000 && r.json.payment?.method === 'CLICK', json(r.json).slice(0, 300));

  // 9) o'qish bo'lmagan maqsad: balansga kirmaydi, lekin kirim
  const b1 = await balanceOf(admin, s1.id);
  r = await post(admin, { studentId: s1.id, lines: [{ amount: 40000, purpose: 'REGISTRATION' }] });
  S.reg = r.json.payment;
  check("ro'yxatdan o'tish to'lovi (REGISTRATION): 201", r.status === 201 && r.json.payment?.purpose === 'REGISTRATION', json(r.json).slice(0, 300));
  check("REGISTRATION o'qish balansiga kirmaydi", (await balanceOf(admin, s1.id)) === b1, `${b1} -> ${await balanceOf(admin, s1.id)}`);

  // 10) saqlanadigan ikkinchi bo'lingan to'lov (hisobotda ko'rinadi): naqd + maxsus usul (imtihon)
  r = await post(admin, { studentId: s2.id, lines: [{ amount: 26000, method: 'CASH' }, { amount: 15000, method: 'OTHER', methodLabel: 'Humo kartasi', purpose: 'EXAM' }] });
  check("ikkinchi bo'lingan to'lov (naqd + 'Humo kartasi', imtihon): 201", r.status === 201 && r.json.payments?.length === 2, json(r.json).slice(0, 300));
  S.split2 = r.json.payments;

  // 11) ruxsatlar va izolyatsiya
  r = await post(teacher, { studentId: s1.id, lines: [{ amount: 7777 }] });
  check("o'qituvchi to'lov qo'sha olmaydi (403)", r.status === 403, `${r.status}`);
  r = await post(null, { studentId: s1.id, lines: [{ amount: 7777 }] });
  check("kirmagan foydalanuvchi to'lov qo'sha olmaydi (401)", r.status === 401, `${r.status}`);
  r = await post(accountant, { studentId: s2.id, lines: [{ amount: 35000 }] });
  check("buxgalter (moliya huquqi) to'lov qo'sha oladi: 201", r.status === 201, json(r.json).slice(0, 200));
  // Kalitlar markazga bog'liq: B markazi A markazining kalitini ishlatsa ham alohida to'lov yoziladi
  r = await post(adminB, { studentId: sB.id, lines: [{ amount: 100000 }], idempotencyKey: key('k1') });
  check("bir xil kalit boshqa markazda: yangi to'lov (kalitlar markaz bo'yicha alohida)", r.status === 201 && r.json.replay === false && r.json.payment?.id !== S.p1.id, `${r.status} ${json(r.json).slice(0, 200)}`);
}

async function refundTests(S) {
  const { admin, adminB, teacher, accountant, s1, s2, sB } = S;
  const url = (sid) => `/api/students/${sid}/billing`;
  const refund = (user, body, sid = s1.id) => api(user, 'POST', url(sid), { action: 'refundPayment', ...body });
  const P = S.p1;
  const origNumber = S.p1Receipt.number;

  // tekshiruvlar
  let r = await refund(admin, { paymentId: P.id, amount: 1000 });
  check("qaytarish: sababsiz 400", r.status === 400, json(r.json));
  r = await refund(admin, { paymentId: P.id, amount: 1000, reason: 'ab' });
  check("qaytarish: qisqa sabab (2 belgi) 400", r.status === 400, json(r.json));
  r = await refund(admin, { paymentId: P.id, amount: 1000, reason: 'Xato', method: 'BITCOIN' });
  check("qaytarish: noma'lum usul 400", r.status === 400, json(r.json));
  r = await refund(admin, { paymentId: P.id, amount: 1000, reason: 'Xato', method: 'OTHER' });
  check("qaytarish: 'Boshqa' usul nomsiz 400", r.status === 400, json(r.json));
  r = await refund(admin, { paymentId: P.id, amount: 0, reason: 'Xato' });
  check("qaytarish: summa 0 → 400 (to'liq emas, noto'g'ri summa)", r.status === 400, json(r.json));
  r = await refund(admin, { paymentId: P.id, amount: 'abc', reason: 'Xato' });
  check("qaytarish: matn summa 400", r.status === 400, json(r.json));
  r = await refund(admin, { paymentId: P.id, amount: 100001, reason: 'Xato' });
  check("qaytarish: to'lovdan ortiq summa 400", r.status === 400 && /100\s000/.test(r.json.error || ''), json(r.json));
  check("rad etilgan qaytarishlar yozuv qoldirmadi", (await prisma.paymentRefund.count({ where: { paymentId: P.id } })) === 0 && (await prisma.payment.findUnique({ where: { id: P.id } })).refundedAmount === 0);

  // qisman qaytarish
  const b0 = await balanceOf(admin, s1.id);
  r = await refund(admin, { paymentId: P.id, amount: 40000, reason: 'Xato summa', idempotencyKey: key('r1') });
  check("qisman qaytarish 40 000: 200", r.status === 200 && r.json.refund?.amount === 40000 && r.json.payment?.refundedAmount === 40000 && r.json.replay === false, json(r.json).slice(0, 300));
  S.refund1 = r.json.refund;
  check("qaytarish cheki: alohida chek, kind=REFUND, asl chek raqami bilan", r.json.receipt?.data?.kind === 'REFUND' && r.json.receipt?.data?.refund?.originalNumber === origNumber && r.json.receipt?.number > origNumber && r.json.receipt?.data?.amount === 40000, json(r.json.receipt).slice(0, 400));
  check("qisman qaytarish: balans −40 000", (await balanceOf(admin, s1.id)) === b0 - 40000, `${b0} -> ${await balanceOf(admin, s1.id)}`);
  const orig = await prisma.payment.findUnique({ where: { id: P.id } });
  check("asl to'lov o'zgarmadi (summa 100 000, bekor qilinmagan), qaytarish alohida yozuv", orig.amount === 100000 && orig.voidedAt === null && (await prisma.paymentRefund.count({ where: { paymentId: P.id } })) === 1);

  // qayta yuborish
  r = await refund(admin, { paymentId: P.id, amount: 40000, reason: 'Xato summa', idempotencyKey: key('r1') });
  check("qaytarishni takror yuborish: replay, ikkinchi yozuv yo'q", r.status === 200 && r.json.replay === true && r.json.refund?.id === S.refund1.id && (await prisma.paymentRefund.count({ where: { paymentId: P.id } })) === 1 && (await prisma.payment.findUnique({ where: { id: P.id } })).refundedAmount === 40000, json(r.json).slice(0, 200));

  // ortiqcha va to'liq qolgan qism
  r = await refund(admin, { paymentId: P.id, amount: 60001, reason: 'Xato' });
  check("qolgan summadan ortiq (60 001 > 60 000): 400", r.status === 400, json(r.json));
  r = await refund(admin, { paymentId: P.id, reason: 'Qolgani ham qaytarildi', method: 'UZUM' });
  check("summasiz = qolgan qismi to'liq (60 000), usul UZUM: 200", r.status === 200 && r.json.refund?.amount === 60000 && r.json.refund?.method === 'UZUM' && r.json.payment?.refundedAmount === 100000, json(r.json).slice(0, 300));
  S.refund2 = r.json.refund;
  check("ikkinchi qaytarish cheki: oldingidan katta raqam", r.json.receipt?.number > 0, json(r.json.receipt?.number));
  r = await refund(admin, { paymentId: P.id, amount: 1, reason: 'Yana' });
  check("to'liq qaytarilgan to'lovni yana qaytarib bo'lmaydi (409)", r.status === 409, json(r.json));
  check("to'liq qaytarishdan keyin balans: to'lov krediti 0 (−100 000)", (await balanceOf(admin, s1.id)) === b0 - 100000, `${b0} -> ${await balanceOf(admin, s1.id)}`);
  check("2 ta qaytarish yozuvi, yig'indi 100 000 (to'lov summasidan oshmaydi)", (await prisma.paymentRefund.count({ where: { paymentId: P.id } })) === 2);

  // qaytarilgan to'lov bekor qilinmaydi
  r = await api(admin, 'POST', '/api/finance', { type: 'voidPayment', id: P.id, reason: 'Xato kiritilgan' });
  check("qaytarish tarixi bor to'lovni bekor qilib bo'lmaydi (409)", r.status === 409, json(r.json));

  // boshqa o'quvchi / markaz
  r = await refund(admin, { paymentId: S.p1b.id, amount: 1000, reason: 'Xato' }, s2.id);
  check("boshqa o'quvchi nomi bilan qaytarib bo'lmaydi (404)", r.status === 404, json(r.json));
  r = await refund(adminB, { paymentId: S.p1b.id, amount: 1000, reason: 'Xato' }, s1.id);
  check("boshqa markaz admini A o'quvchisi orqali qaytara olmaydi (404)", r.status === 404, json(r.json));
  r = await refund(adminB, { paymentId: S.p1b.id, amount: 1000, reason: 'Xato' }, sB.id);
  check("boshqa markaz admini A to'lovini o'z o'quvchisi orqali qaytara olmaydi (404)", r.status === 404, json(r.json));
  r = await refund(teacher, { paymentId: S.p1b.id, amount: 1000, reason: 'Xato' });
  check("o'qituvchi qaytara olmaydi (403)", r.status === 403, `${r.status}`);
  r = await refund(null, { paymentId: S.p1b.id, amount: 1000, reason: 'Xato' });
  check("kirmagan foydalanuvchi qaytara olmaydi (401)", r.status === 401, `${r.status}`);
  check("ruxsatsiz urinishlar to'lovga tegmadi", (await prisma.payment.findUnique({ where: { id: S.p1b.id } })).refundedAmount === 0);
  r = await refund(accountant, { paymentId: S.p1b.id, amount: 1000, reason: 'Buxgalter tuzatdi' });
  check("buxgalter (moliya huquqi) qaytara oladi (200)", r.status === 200 && r.json.refund?.amount === 1000, json(r.json).slice(0, 200));

  // parallel qaytarishlar to'lov summasidan oshib keta olmaydi
  let pr = await api(admin, 'POST', '/api/finance', { type: 'payment', studentId: s1.id, forMonth: M, lines: [{ amount: 90000 }] });
  const P5 = pr.json.payment;
  const par = await Promise.all(
    Array.from({ length: 6 }, (_, i) => refund(admin, { paymentId: P5.id, amount: 30000, reason: `Parallel ${i + 1}`, idempotencyKey: key(`par${i}`) })),
  );
  const okRefunds = par.filter((x) => x.status === 200);
  const rejected = par.filter((x) => x.status !== 200);
  const p5 = await prisma.payment.findUnique({ where: { id: P5.id } });
  check("parallel 6 ta qaytarish (har biri 30 000, to'lov 90 000): aynan 3 tasi o'tadi", okRefunds.length === 3 && rejected.every((x) => x.status === 400 || x.status === 409), par.map((x) => x.status).join());
  check("parallel qaytarish: yig'indi to'lov summasidan oshmadi (90 000)", p5.refundedAmount === 90000 && (await prisma.paymentRefund.count({ where: { paymentId: P5.id } })) === 3, `${p5.refundedAmount}`);
  const nums = okRefunds.map((x) => x.json.receipt?.number);
  check("parallel qaytarish: 3 ta chek, raqamlar takrorlanmaydi", nums.every((n) => Number.isInteger(n)) && new Set(nums).size === 3, nums.join());

  // bir xil kalit bilan parallel qaytarish: bitta yozuv
  pr = await api(admin, 'POST', '/api/finance', { type: 'payment', studentId: s1.id, forMonth: M, lines: [{ amount: 80000 }] });
  const P7 = pr.json.payment;
  const same = await Promise.all(Array.from({ length: 5 }, () => refund(admin, { paymentId: P7.id, amount: 10000, reason: 'Bir xil kalit', idempotencyKey: key('same') })));
  check("parallel bir xil kalit bilan qaytarish: hammasi 200, bitta yozuv", same.every((x) => x.status === 200) && (await prisma.paymentRefund.count({ where: { paymentId: P7.id } })) === 1 && (await prisma.payment.findUnique({ where: { id: P7.id } })).refundedAmount === 10000, same.map((x) => x.status).join());
  S.P5 = P5;
  S.P7 = P7;
}

async function voidTests(S) {
  const { admin, adminB, teacher, accountant, s1 } = S;
  const voidReq = (user, id, reason) => api(user, 'POST', '/api/finance', { type: 'voidPayment', id, reason });
  const post = (body) => api(admin, 'POST', '/api/finance', { type: 'payment', forMonth: M, ...body });

  let r = await post({ studentId: s1.id, lines: [{ amount: 70000 }] });
  const P6 = r.json.payment;
  const b0 = await balanceOf(admin, s1.id);
  r = await voidReq(admin, P6.id, '');
  check("bekor qilish: sababsiz 400", r.status === 400, json(r.json));
  r = await voidReq(admin, P6.id, 'ab');
  check("bekor qilish: qisqa sabab 400", r.status === 400, json(r.json));
  r = await voidReq(adminB, P6.id, 'Boshqa markaz');
  check("boshqa markaz admini bekor qila olmaydi (404)", r.status === 404, json(r.json));
  r = await voidReq(teacher, P6.id, "O'qituvchi urinishi");
  check("o'qituvchi bekor qila olmaydi (403)", r.status === 403, `${r.status}`);
  r = await voidReq(null, P6.id, 'Kirmagan');
  check("kirmagan foydalanuvchi bekor qila olmaydi (401)", r.status === 401, `${r.status}`);
  check("ruxsatsiz urinishlar to'lovni bekor qilmadi", (await prisma.payment.findUnique({ where: { id: P6.id } })).voidedAt === null);
  r = await voidReq(admin, P6.id, 'Xato kiritilgan');
  check("bekor qilish (sabab bilan): 200", r.status === 200 && r.json.ok === true && r.json.count === 1, json(r.json));
  const v = await prisma.payment.findUnique({ where: { id: P6.id } });
  check("bekor qilingan to'lov bazada saqlanadi (voidedAt, sabab, kim), o'chirilmaydi", !!v && !!v.voidedAt && v.voidReason === 'Xato kiritilgan' && v.voidedById === admin.id && v.amount === 70000);
  check("bekor qilingan to'lov balansdan chiqadi (−70 000)", (await balanceOf(admin, s1.id)) === b0 - 70000, `${b0} -> ${await balanceOf(admin, s1.id)}`);
  r = await voidReq(admin, P6.id, 'Yana');
  check("ikkinchi marta bekor qilish: 409", r.status === 409, json(r.json));
  r = await api(admin, 'POST', `/api/students/${s1.id}/billing`, { action: 'refundPayment', paymentId: P6.id, amount: 1000, reason: 'Xato' });
  check("bekor qilingan to'lovni qaytarib bo'lmaydi (409)", r.status === 409, json(r.json));
  r = await api(admin, 'PATCH', '/api/finance', { type: 'payment', id: P6.id, notes: 'Izoh' });
  check("bekor qilingan to'lov tahrirlanmaydi (409)", r.status === 409, json(r.json));
  const listing = await api(admin, 'GET', `/api/finance?month=${M}`);
  const listed = listing.json.payments?.find((x) => x.id === P6.id);
  check("ro'yxatda bekor qilingan to'lov belgi bilan ko'rinadi", !!listed && !!listed.voidedAt && listed.voidReason === 'Xato kiritilgan', json(listed));
  S.P6 = P6;

  // bo'lingan to'lov butunlay bekor qilinadi (qaysi qator berilsa ham)
  const bs = await balanceOf(admin, s1.id);
  const batchRows = S.split;
  r = await voidReq(accountant, batchRows[2].id, "Noto'g'ri kiritilgan bo'lingan to'lov");
  check("bo'lingan to'lovni (3-qator orqali) bekor qilish: 200, 3 qator", r.status === 200 && r.json.count === 3, json(r.json));
  const after = await prisma.payment.findMany({ where: { batchId: batchRows[0].batchId } });
  check("bo'lingan to'lovning hamma qatori bekor qilindi, o'chirilmadi", after.length === 3 && after.every((x) => x.voidedAt && x.voidReason));
  check("bo'lingan to'lov bekor: balans −110 000", (await balanceOf(admin, s1.id)) === bs - 110000, `${bs} -> ${await balanceOf(admin, s1.id)}`);

  // o'chirish taqiqlangan, tahrir faqat izoh
  r = await api(admin, 'DELETE', `/api/finance?type=payment&id=${S.p1b.id}`);
  check("to'lovni o'chirish rad etiladi (400), yozuv saqlanadi", r.status === 400 && !!(await prisma.payment.findUnique({ where: { id: S.p1b.id } })), json(r.json));
  r = await api(admin, 'PATCH', '/api/finance', { type: 'payment', id: S.p1b.id, notes: 'Yangi izoh' });
  check("to'lov izohini tahrirlash: 200", r.status === 200 && r.json.payment?.notes === 'Yangi izoh', json(r.json).slice(0, 200));
  r = await api(admin, 'PATCH', '/api/finance', { type: 'payment', id: S.p1b.id, amount: 5 });
  check("to'lov summasini o'zgartirib bo'lmaydi (400)", r.status === 400 && (await prisma.payment.findUnique({ where: { id: S.p1b.id } })).amount === 100001, json(r.json));
  r = await api(admin, 'PATCH', '/api/finance', { type: 'payment', id: S.p1b.id, method: 'CARD' });
  check("to'lov usulini o'zgartirib bo'lmaydi (400)", r.status === 400, json(r.json));
  r = await api(adminB, 'PATCH', '/api/finance', { type: 'payment', id: S.p1b.id, notes: 'Hujum' });
  check("boshqa markaz to'lovni tahrirlay olmaydi (404)", r.status === 404, json(r.json));
  r = await api(adminB, 'DELETE', `/api/finance?type=payment&id=${S.p1b.id}`);
  check("boshqa markaz uchun ham o'chirish yo'q (400)", r.status === 400 && !!(await prisma.payment.findUnique({ where: { id: S.p1b.id } })), json(r.json));
  r = await api(teacher, 'DELETE', `/api/finance?type=payment&id=${S.p1b.id}`);
  check("o'qituvchi o'chira olmaydi (403)", r.status === 403, `${r.status}`);
}

async function listAndReceiptTests(S) {
  const { admin, adminB, teacher, s1, sB } = S;
  let r = await api(admin, 'GET', `/api/finance?month=${M}`);
  const expected = await prisma.payment.aggregate({
    where: { centerId: S.a.center.id, forMonth: M, voidedAt: null },
    _sum: { amount: true, refundedAmount: true },
  });
  const totalIncome = (expected._sum.amount ?? 0) - (expected._sum.refundedAmount ?? 0);
  check("GET /api/finance: kirim = bekor qilinmagan to'lovlar − qaytarilgan (hamma maqsad)", r.status === 200 && r.json.summary?.totalIncome === totalIncome && totalIncome > 0, `${r.json.summary?.totalIncome} / ${totalIncome}`);
  check("GET /api/finance: eski kalitlar saqlangan, 'students' qaytmaydi", ['totalIncome', 'totalExpense', 'netProfit', 'debtorsCount', 'totalDebt'].every((k) => k in (r.json.summary || {})) && !('students' in r.json) && Array.isArray(r.json.payments), Object.keys(r.json).join());
  const withRefunds = r.json.payments?.find((x) => x.id === S.p1.id);
  check("GET /api/finance: to'lov qaytarishlari (chek raqami bilan) ro'yxatda", withRefunds?.refunds?.length === 2 && withRefunds.refunds.every((x) => x.receipts?.length === 1), json(withRefunds?.refunds).slice(0, 300));
  r = await api(adminB, 'GET', `/api/finance?month=${M}`);
  check("GET /api/finance: boshqa markazda A to'lovlari ko'rinmaydi", r.status === 200 && r.json.payments?.every((x) => x.student?.id === sB.id), json(r.json.payments?.map((x) => x.student?.fullName)));
  r = await api(teacher, 'GET', `/api/finance?month=${M}`);
  check("GET /api/finance: o'qituvchiga ruxsat yo'q (403)", r.status === 403, `${r.status}`);

  // cheklar ro'yxati
  r = await api(admin, 'GET', '/api/receipts');
  const list = r.json.receipts || [];
  const refundRows = list.filter((x) => x.kind === 'REFUND');
  const splitRow = list.find((x) => x.id === S.splitReceipt.id);
  check("cheklar: to'lov va qaytarish cheklari birga, kind bilan", r.status === 200 && refundRows.length >= 5 && list.some((x) => x.kind === 'PAYMENT'), `${list.length}`);
  check("cheklar: bo'lingan to'lov usullari ('Naqd + Uzum + Humo kartasi') va bekor belgisi", /Naqd/.test(splitRow?.methods || '') && /Uzum/.test(splitRow?.methods || '') && /Humo kartasi/.test(splitRow?.methods || '') && splitRow?.voided === true, json(splitRow));
  check("cheklar: qaytarish cheki summasi qaytarilgan summa bilan teng", refundRows.some((x) => x.amount === 40000) && refundRows.some((x) => x.amount === 60000), json(refundRows.map((x) => x.amount)));
  const numbers = list.map((x) => x.number);
  check("cheklar: raqamlar markaz ichida takrorlanmaydi", new Set(numbers).size === numbers.length);
  r = await api(admin, 'GET', `/api/receipts?q=${S.p1Receipt.number}`);
  check("cheklar: raqam bo'yicha qidiruv", r.status === 200 && r.json.receipts?.some((x) => x.number === S.p1Receipt.number), json(r.json).slice(0, 200));
  r = await api(admin, 'GET', `/api/receipts?q=${encodeURIComponent('Karimov')}`);
  check("cheklar: ism bo'yicha qidiruv", r.status === 200 && r.json.receipts?.length >= 3, `${r.json.receipts?.length}`);
  r = await api(adminB, 'GET', '/api/receipts');
  check("cheklar: boshqa markaz A cheklarini ko'rmaydi", r.status === 200 && r.json.receipts?.length === 1 && r.json.receipts[0].amount === 100000, json(r.json.receipts?.map((x) => x.number)));

  // chekni qayta chop etish (ensure): to'lov va qaytarish bo'yicha
  r = await api(admin, 'POST', '/api/receipts', { paymentId: S.p1.id });
  check("POST /api/receipts (to'lov): mavjud chek qaytadi", r.status === 200 && r.json.receipt?.number === S.p1Receipt.number, json(r.json).slice(0, 200));
  r = await api(admin, 'POST', '/api/receipts', { refundId: S.refund1.id });
  check("POST /api/receipts (qaytarish): mavjud qaytarish cheki", r.status === 200 && r.json.receipt?.data?.kind === 'REFUND', json(r.json).slice(0, 200));
  r = await api(adminB, 'POST', '/api/receipts', { refundId: S.refund1.id });
  check("boshqa markaz A qaytarish chekini ololmaydi (404)", r.status === 404, json(r.json));
  r = await api(adminB, 'POST', '/api/receipts', { paymentId: S.p1.id });
  check("boshqa markaz A to'lov chekini ololmaydi (404)", r.status === 404, json(r.json));
  r = await api(teacher, 'POST', '/api/receipts', { paymentId: S.p1.id });
  check("o'qituvchi chek ola olmaydi (403)", r.status === 403, `${r.status}`);

  // o'quvchi profilidagi tarix: bekor qilingan to'lovlar ham ko'rinadi, qaytarishlar bilan
  r = await api(admin, 'GET', `/api/students/${s1.id}/billing`);
  const prof = r.json.payments?.find((x) => x.id === S.p1.id);
  check("o'quvchi profili: to'lov qaytarishlari tarixi va countsToBalance", prof?.refunds?.length === 2 && prof?.countsToBalance === true, json(prof?.refunds).slice(0, 300));
  const voidedRow = r.json.payments?.find((x) => x.id === S.P6.id);
  check("o'quvchi profili: bekor qilingan to'lov ko'rinadi, balansga kirmaydi", !!voidedRow?.voidedAt && voidedRow?.countsToBalance === false, json(voidedRow));
  const regRow = r.json.payments?.find((x) => x.id === S.reg.id);
  check("o'quvchi profili: REGISTRATION balansga kirmaydi (countsToBalance=false)", regRow?.purpose === 'REGISTRATION' && regRow?.countsToBalance === false, json(regRow));

  // qidiruvdagi balans profil bilan bir xil
  const profBalance = r.json.balance.balance;
  const found = await api(admin, 'GET', `/api/finance/students?q=${encodeURIComponent(`Karimov ${rand}`)}`);
  check("qidiruv natijasidagi balans o'quvchi profili bilan bir xil", found.json.students?.[0]?.balance === profBalance, `${found.json.students?.[0]?.balance} / ${profBalance}`);
}

async function reportTests(S) {
  const { admin, adminB } = S;
  const c = S.a.center.id;
  let r = await api(admin, 'GET', `/api/finance/report?month=${M}`);
  check("hisobot: admin 200", r.status === 200, json(r.json).slice(0, 300));
  const { cashFlow: cf, accrual: ac, bridge, checks } = r.json;

  const live = await prisma.payment.findMany({ where: { centerId: c, voidedAt: null }, include: { refunds: true } });
  const cashIn = live.reduce((s, p) => s + p.amount, 0);
  const refundsOut = live.reduce((s, p) => s + p.refunds.reduce((x, y) => x + y.amount, 0), 0);
  const voidedCount = await prisma.payment.count({ where: { centerId: c, voidedAt: { not: null } } });
  check("hisobot: pul kirimi = bekor qilinmagan to'lovlar yig'indisi (hamma maqsad)", cf?.cashIn === cashIn && cashIn > 0, `${cf?.cashIn} / ${cashIn}`);
  check("hisobot: qaytarilgan pul = qaytarish yozuvlari yig'indisi", cf?.refundsOut === refundsOut && refundsOut > 0, `${cf?.refundsOut} / ${refundsOut}`);
  check("hisobot: bekor qilingan to'lovlar (bitta + bo'lingan 3 qator) kirimga kirmaydi", voidedCount === 4 && cf?.paymentCount === live.length, `${voidedCount} / ${cf?.paymentCount} / ${live.length}`);
  check("hisobot: maxsus usul nomi ('Humo kartasi') alohida kalit, UZUM bekor qilingani uchun yo'q", cf?.cashInByMethod?.['Humo kartasi'] === 15000 && cf?.cashInByMethod?.UZUM === undefined && cf?.cashInByMethod?.CASH > 0, json(cf?.cashInByMethod));
  const nonTuition = live.filter((p) => p.purpose !== 'TUITION');
  const otherIncome = nonTuition.reduce((s, p) => s + p.amount - p.refunds.reduce((x, y) => x + y.amount, 0), 0);
  check("hisobot: o'qish bo'lmagan kirimlar (REGISTRATION 40 000 + EXAM 15 000) alohida qatorda", ac?.otherIncome === otherIncome && otherIncome === 55000, `${ac?.otherIncome} / ${otherIncome}`);
  check("hisobot: ko'prik tenglashadi", bridge?.balanced === true, json(bridge));
  const byId = Object.fromEntries((checks || []).map((x) => [x.id, x]));
  check("tekshiruv: ko'prik OK", byId['bridge-balanced']?.status === 'OK', json(byId['bridge-balanced']));
  check("tekshiruv: to'lovdan ortiq qaytarish yo'q (OK)", byId['payments-over-refunded']?.status === 'OK', json(byId['payments-over-refunded']));
  check("tekshiruv: qaytarish cheklari 'to'lovi o'chirilgan chek' deb sanalmaydi (OK)", byId['orphan-receipts']?.status === 'OK', json(byId['orphan-receipts']));
  check("tekshiruv: bo'lingan to'lov qatorlari takror to'lov deb sanalmaydi", (byId['duplicate-payments']?.count ?? 0) <= 1, json(byId['duplicate-payments']));
  check("hisobot umumiy holati FAIL emas", r.json.status !== 'FAIL', r.json.status);
  r = await api(adminB, 'GET', `/api/finance/report?month=${M}`);
  check("hisobot: boshqa markaz A ma'lumotini ko'rmaydi", r.status === 200 && r.json.cashFlow?.cashIn === 100000 && r.json.cashFlow?.refundsOut === 0, json(r.json.cashFlow));
}

async function excelTests(S) {
  const { admin, teacher } = S;
  const get = async (user) => {
    const headers = user ? { cookie: await cookieFor(user) } : {};
    return fetch(`${BASE}/api/excel/export?type=finance&month=${M}`, { headers });
  };
  let res = await get(admin);
  check("Excel eksport (moliya): 200 va xlsx", res.status === 200 && /spreadsheetml/.test(res.headers.get('content-type') || ''), `${res.status}`);
  if (res.status === 200) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await res.arrayBuffer()));
    const sheet = wb.getWorksheet("To'lovlar");
    const header = sheet.getRow(1).values.slice(1).map(String);
    const live = await prisma.payment.count({ where: { centerId: S.a.center.id, forMonth: M, voidedAt: null } });
    check("Excel: eski ustunlar tartibi saqlangan, yangi ustunlar oxirida", header.slice(0, 9).join() === 'Ism,Familiya,Telefon,Summa,Chegirma,Qaytarilgan,Usul,Oy,Sana' && header.slice(9).join() === 'Usul nomi,Maqsad', header.join());
    check("Excel: faqat bekor qilinmagan to'lovlar", sheet.rowCount - 1 === live, `${sheet.rowCount - 1} / ${live}`);
    const labelCol = header.indexOf('Usul nomi') + 1;
    const labels = new Set();
    sheet.eachRow((row, i) => {
      if (i > 1) labels.add(String(row.getCell(labelCol).value));
    });
    check("Excel: maxsus usul nomi ('Humo kartasi') ko'rinadi", labels.has('Humo kartasi') && labels.has('Naqd'), [...labels].join());
  }
  res = await get(teacher);
  check("Excel eksport: o'qituvchiga ruxsat yo'q (403)", res.status === 403, `${res.status}`);
  res = await get(null);
  check("Excel eksport: kirmagan foydalanuvchi (401)", res.status === 401, `${res.status}`);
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
  console.log(`Baza: ${dbName} | Server: ${BASE} | Oy: ${M}`);
  S = await seed();
  await searchTests(S);
  await createTests(S);
  await refundTests(S);
  await voidTests(S);
  await listAndReceiptTests(S);
  await reportTests(S);
  await excelTests(S);
} catch (e) {
  check('skript xatosiz tugadi', false, e.stack || String(e));
} finally {
  if (S) await cleanup(S);
  await prisma.$disconnect();
}

const failed = results.filter((x) => !x.ok);
console.log(`\nNatija: ${results.length - failed.length}/${results.length} o'tdi${failed.length ? `, ${failed.length} ta xato` : ''}`);
process.exit(failed.length ? 1 : 0);
