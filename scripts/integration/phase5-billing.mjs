/**
 * Integratsiya tekshiruvi (HTTP): 5-bosqich — kengaytirilgan hisoblash.
 * Hisoblash davrlari (chorak, har 30 kun, bir necha oy + hisoblash kuni), birinchi davr qoidalari, oldindan ko'rish
 * (hech narsa yozmaydi va keyingi haqiqiy ishga tushirish bilan bir xil), takror ishga tushirishdan himoya,
 * davr turini almashtirganda ikki marta hisoblamaslik, guruhdan chiqqandagi qaytarish, uzrli kelmaslik, hisoblash siyosati
 * API'si va fon ishlari monitoringi (ro'yxat, qayta urinish, huquqlar, markazlararo izolyatsiya).
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi (`exxo_upgrade`, `*_test`, `*_itest`); production bazaga hech qachon
 * yozmaydi. Ulanish satri chop etilmaydi. Yaratilgan markazlar oxirida o'chiriladi.
 *
 * Ishga tushirish (`npm test` ga kirmaydi):
 *   DATABASE_URL=<test baza> JWT_SECRET=<kamida 16 belgi> npx next build
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> CRON_SECRET=itest-cron npx next start -p 3999
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> NO_PROXY=127.0.0.1 node scripts/integration/phase5-billing.mjs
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

async function api(user, method, path, body, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  if (user) {
    const token = await new SignJWT({ userId: user.id, role: user.role, centerId: user.centerId, sv: user.sv ?? 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(secret);
    headers.cookie = `crm_token=${token}`;
  }
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const tashkentToday = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const addMonthsYmd = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
const TODAY = tashkentToday();
const dayStart = (ymd) => new Date(Date.parse(`${ymd}T00:00:00Z`) - 5 * 3600 * 1000);
const ALL_DAYS = 'Du-Se-Chor-Pay-Ju-Sha-Ya';

let phoneSeq = 0;
const phone = () => `+99893${String((Date.now() % 10_000_000) + phoneSeq++).padStart(7, '0')}`;

async function seed() {
  await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'login:ip:' } } });
  const mk = async (tag) => {
    const center = await prisma.center.create({
      data: { name: `ITEST5 ${tag} ${rand}`, slug: `itest5-${tag}-${rand}`, billingStartedAt: dayStart(addDays(TODAY, -100)) },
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
  const admin = await a.user('ADMIN', 1);
  const teacher = await a.user('TEACHER', 1);
  const adminB = await b.user('ADMIN', 1);
  const stu = (n) => a.user('STUDENT', n, { fullName: `Talaba ${n} ${rand}`, phone: phone(), studentCode: `P5A${n}` });
  const s = [];
  for (let i = 1; i <= 8; i++) s.push(await stu(i));
  return { a, b, admin, teacher, adminB, s };
}

async function cleanup(S) {
  try {
    const ids = [S.a.center.id, S.b.center.id];
    await prisma.group.deleteMany({ where: { centerId: { in: ids } } });
    await prisma.center.deleteMany({ where: { id: { in: ids } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}

const S = await seed();
const { admin, teacher, adminB } = S;
const cid = S.a.center.id;
const price = 300000;

async function course(data) {
  return prisma.course.create({
    data: { centerId: cid, branchId: S.a.branch.id, name: `Kurs ${data.tag} ${rand}`, monthlyFee: price, durationMonths: 3, ...data.cols },
  });
}
async function group(c, name, extra = {}) {
  return prisma.group.create({
    data: {
      centerId: cid,
      branchId: S.a.branch.id,
      courseId: c.id,
      teacherId: teacher.id,
      name: `${name} ${rand}`,
      daysOfWeek: ALL_DAYS,
      startTime: '09:00',
      endTime: '10:00',
      ...extra,
    },
  });
}
async function enroll(g, student, joinYmd) {
  return prisma.groupStudent.create({ data: { centerId: cid, groupId: g.id, studentId: student.id, joinedAt: dayStart(joinYmd) } });
}
const chargesOf = (studentId, groupId) =>
  prisma.charge.findMany({ where: { centerId: cid, studentId, groupId, kind: { in: ['PERIOD', 'MONTHLY'] } }, orderBy: { periodStart: 'asc' } });
const run = () => api(admin, 'POST', '/api/finance/charges');
const preview = () => api(admin, 'GET', '/api/finance/charges/preview');
const totalCharges = () => prisma.charge.count({ where: { centerId: cid } });

try {
  // ---------------------------------------------------------------- 1. API: davr maydonlari
  const bad1 = await api(admin, 'POST', '/api/courses', { name: `Bad1 ${rand}`, monthlyFee: price, billingCycle: 'WEEKLY' });
  check('kurs: noma\'lum davr turi — 400', bad1.status === 400, JSON.stringify(bad1.json));
  const bad2 = await api(admin, 'POST', '/api/courses', { name: `Bad2 ${rand}`, monthlyFee: price, billingCycle: 'MULTI_MONTH' });
  check('kurs: bir necha oy uchun oylar soni majburiy — 400', bad2.status === 400, JSON.stringify(bad2.json));
  const bad3 = await api(admin, 'POST', '/api/courses', { name: `Bad3 ${rand}`, monthlyFee: price, billingCycle: 'DAYS_30', billingDay: 5 });
  check("kurs: kunlik davrda hisoblash kuni — 400", bad3.status === 400, JSON.stringify(bad3.json));
  const bad4 = await api(admin, 'POST', '/api/courses', { name: `Bad4 ${rand}`, monthlyFee: price, billingCycle: 'CUSTOM_DAYS', cycleLength: 400 });
  check('kurs: maxsus oraliq 366 dan oshmasin — 400', bad4.status === 400, JSON.stringify(bad4.json));
  const okc = await api(admin, 'POST', '/api/courses', {
    name: `CycQ ${rand}`, monthlyFee: 900000, billingCycle: 'QUARTER', billingDay: 5, cycleLength: 77,
  });
  const okCourse = okc.json.course;
  check('kurs: chorak + hisoblash kuni saqlandi', okc.status === 201 && okCourse?.billingCycle === 'QUARTER' && okCourse?.billingDay === 5 && okCourse?.cycleLength === null, JSON.stringify(okc.json));
  const upd = await api(admin, 'PATCH', '/api/courses', {
    id: okCourse.id, name: `CycQ ${rand}`, monthlyFee: 900000,
  });
  const afterLegacy = await prisma.course.findUnique({ where: { id: okCourse.id } });
  check("eski formatdagi tahrir (davr yuborilmasa) sozlamani o'chirmaydi", upd.status === 200 && afterLegacy?.billingCycle === 'QUARTER' && afterLegacy?.billingDay === 5, JSON.stringify(upd.json));
  const upd2 = await api(admin, 'PATCH', '/api/courses', { id: okCourse.id, name: `CycQ ${rand}`, monthlyFee: 900000, billingCycle: '' });
  const afterReset = await prisma.course.findUnique({ where: { id: okCourse.id } });
  check("davrni bo'sh yuborish = kalendar oyga qaytarish", upd2.status === 200 && afterReset?.billingCycle === null && afterReset?.billingDay === null, JSON.stringify(upd2.json));
  const gc = await api(admin, 'POST', '/api/groups', {
    name: `ApiG ${rand}`, courseId: okCourse.id, teacherId: teacher.id, daysOfWeek: 'Du-Chor-Ju', startTime: '09:00', endTime: '10:00',
    billingCycle: 'MULTI_MONTH', cycleLength: 2,
  });
  check('guruh: bir necha oy (2) saqlandi', gc.status === 201 && gc.json.group?.billingCycle === 'MULTI_MONTH' && gc.json.group?.cycleLength === 2, JSON.stringify(gc.json));
  const gp = await api(admin, 'PATCH', `/api/groups/${gc.json.group?.id}`, { billingCycle: 'CUSTOM_DAYS', cycleLength: 21 });
  check('guruh: PATCH bilan davr almashtirildi', gp.status === 200 && gp.json.group?.billingCycle === 'CUSTOM_DAYS' && gp.json.group?.cycleLength === 21, JSON.stringify(gp.json));
  const gp2 = await api(admin, 'PATCH', `/api/groups/${gc.json.group?.id}`, { billingCycle: 'DAYS_30', billingDay: 3 });
  check('guruh: PATCH da noto\'g\'ri davr — 400', gp2.status === 400, JSON.stringify(gp2.json));
  const gp3 = await api(admin, 'PATCH', `/api/groups/${gc.json.group?.id}`, { name: `ApiG2 ${rand}` });
  const gAfter = await prisma.group.findUnique({ where: { id: gc.json.group?.id } });
  check("guruh: davrsiz PATCH sozlamani o'zgartirmaydi", gp3.status === 200 && gAfter?.billingCycle === 'CUSTOM_DAYS' && gAfter?.cycleLength === 21);

  // ---------------------------------------------------------------- 2. Siyosat API'si
  const pol0 = await api(admin, 'GET', '/api/settings/billing');
  check('siyosat: standart qiymatlar', pol0.status === 200 && pol0.json.policy?.firstPeriod === 'PRORATE' && pol0.json.policy?.holidayRule === 'BILL' && pol0.json.policy?.excusedBilled === false && pol0.json.policy?.graceDays === 0, JSON.stringify(pol0.json));
  const polBad = await api(admin, 'PATCH', '/api/settings/billing', { graceDays: 100 });
  check("siyosat: noto'g'ri imtiyozli kun — 400", polBad.status === 400, JSON.stringify(polBad.json));
  const polBad2 = await api(admin, 'PATCH', '/api/settings/billing', { firstPeriod: 'HALF' });
  check("siyosat: noto'g'ri birinchi davr qoidasi — 400", polBad2.status === 400);
  const polEmpty = await api(admin, 'PATCH', '/api/settings/billing', {});
  check("siyosat: bo'sh so'rov — 400", polEmpty.status === 400);
  const polTeacher = await api(teacher, 'PATCH', '/api/settings/billing', { graceDays: 2 });
  check("siyosat: o'qituvchi o'zgartira olmaydi — 403", polTeacher.status === 403);
  const polOk = await api(admin, 'PATCH', '/api/settings/billing', { graceDays: 3 });
  check('siyosat: imtiyozli kunlar saqlandi, boshqalari o\'zgarmadi', polOk.status === 200 && polOk.json.policy?.graceDays === 3 && polOk.json.policy?.firstPeriod === 'PRORATE', JSON.stringify(polOk.json));
  const polAbs = await api(admin, 'PATCH', '/api/settings/billing', { billAbsentLessons: true });
  const polAfter = await api(admin, 'GET', '/api/settings/billing');
  check('siyosat: kelmagan darslar sozlamasi alohida ishlaydi va siyosatni buzmaydi', polAbs.status === 200 && polAfter.json.policy?.graceDays === 3 && polAfter.json.billAbsentLessons === true);
  const polAudit = await prisma.auditLog.count({ where: { centerId: cid, entityType: 'Center', section: 'settings' } });
  await new Promise((r) => setTimeout(r, 500));
  const polAudit2 = await prisma.auditLog.count({ where: { centerId: cid, entityType: 'Center', section: 'settings' } });
  check('siyosat: o\'zgarish jurnalga yozildi', Math.max(polAudit, polAudit2) >= 1);

  // ---------------------------------------------------------------- 3. Chorak, har 30 kun
  const cQ = await course({ tag: 'Q', cols: { billingCycle: 'QUARTER' } });
  const gQ = await group(cQ, 'Chorak');
  const joinQ = addDays(TODAY, -30);
  const enQ = await enroll(gQ, S.s[0], joinQ);

  const cD = await course({ tag: 'D', cols: { billingCycle: 'DAYS_30' } });
  const gD = await group(cD, 'Har30');
  const joinD = addDays(TODAY, -45);
  const enD = await enroll(gD, S.s[1], joinD);

  const cC = await course({ tag: 'C', cols: {} });
  const gC = await group(cC, 'Maxsus', { billingCycle: 'CUSTOM_DAYS', cycleLength: 14 });
  const joinC = addDays(TODAY, -20);
  const enC = await enroll(gC, S.s[2], joinC);

  const before = await totalCharges();
  const pv = await preview();
  const afterPreview = await totalCharges();
  check("oldindan ko'rish hech narsa yozmaydi", pv.status === 200 && before === afterPreview, `${before} -> ${afterPreview}`);
  const pvRows = pv.json.rows ?? [];
  const forGroup = (g) => pvRows.filter((r) => r.groupId === g.id);
  check("ko'rish: chorak — 1 ta davr hisobi, to'liq narx", forGroup(gQ).length === 1 && forGroup(gQ)[0].amount === price && forGroup(gQ)[0].kind === 'PERIOD', JSON.stringify(forGroup(gQ)));
  check("ko'rish: har 30 kun — 2 ta davr", forGroup(gD).length === 2 && forGroup(gD).every((r) => r.amount === price), JSON.stringify(forGroup(gD)));
  check("ko'rish: maxsus 14 kun — 2 ta davr", forGroup(gC).length === 2, JSON.stringify(forGroup(gC)));
  check("ko'rish: jami va soni mos, imtiyozli kunlar bilan to'lov muddati", pv.json.count === pvRows.length && pv.json.total === pvRows.reduce((n, r) => n + r.amount, 0) && pv.json.graceDays === 3 && forGroup(gQ)[0].dueDate === addDays(joinQ, 3), JSON.stringify({ c: pv.json.count, t: pv.json.total, g: pv.json.graceDays, d: forGroup(gQ)[0]?.dueDate }));
  check("ko'rish: o'quvchi va guruh nomi qaytadi", forGroup(gQ)[0]?.studentName?.includes('Talaba 1') && forGroup(gQ)[0]?.groupName?.includes('Chorak'));

  const r1 = await run();
  check('hisoblash: yaratilgan soni oldindan ko\'rishdagiga teng', r1.status === 200 && r1.json.created === pv.json.count && r1.json.failed === 0, JSON.stringify(r1.json));
  const qCharges = await chargesOf(S.s[0].id, gQ.id);
  check("chorak: 1 ta PERIOD hisob, davr qo'shilgan kundan 3 oy", qCharges.length === 1 && qCharges[0].kind === 'PERIOD' && qCharges[0].periodStart === joinQ && qCharges[0].periodEnd === addDays(addMonthsYmd(joinQ, 3), -1) && qCharges[0].amount === price && qCharges[0].uniqueKey === `C:${enQ.id}:${joinQ}`, JSON.stringify(qCharges));
  const dCharges = await chargesOf(S.s[1].id, gD.id);
  const d1s = joinD;
  const d2s = addDays(joinD, 30);
  check('har 30 kun: davrlar uzluksiz (30 kun, keyin 30 kun)', dCharges.length === 2 && dCharges[0].periodStart === d1s && dCharges[0].periodEnd === addDays(d1s, 29) && dCharges[1].periodStart === d2s && dCharges[1].periodEnd === addDays(d2s, 29), JSON.stringify(dCharges.map((c) => [c.periodStart, c.periodEnd])));
  const cCharges = await chargesOf(S.s[2].id, gC.id);
  check('maxsus 14 kun: guruh sozlamasi kurs sozlamasini bosadi', cCharges.length === 2 && cCharges[0].periodEnd === addDays(joinC, 13), JSON.stringify(cCharges.map((c) => [c.periodStart, c.periodEnd])));
  check('davr hisobi: manba, narx manbasi, soni va muallif yozilgan', qCharges[0].source === 'BUTTON' && qCharges[0].priceSource === 'COURSE' && qCharges[0].unitPrice === price && qCharges[0].unitCount > 0 && qCharges[0].createdById === admin.id);

  const afterRun = await totalCharges();
  const r2 = await run();
  check('qayta ishga tushirish: yangi hisob yo\'q (idempotent)', r2.status === 200 && r2.json.created === 0 && (await totalCharges()) === afterRun, JSON.stringify(r2.json));
  const pv2 = await preview();
  check("ishga tushirilgandan keyin ko'rish bo'sh", pv2.status === 200 && pv2.json.count === 0, JSON.stringify(pv2.json.count));
  const par = await Promise.all([run(), run(), run()]);
  check('parallel 3 ta ishga tushirish: takroriy hisob yo\'q', par.every((r) => r.status === 200) && (await totalCharges()) === afterRun, JSON.stringify(par.map((r) => r.json)));
  const dupKeys = await prisma.$queryRaw`SELECT unique_key, COUNT(*)::int AS n FROM charges WHERE center_id = ${cid} AND unique_key IS NOT NULL GROUP BY unique_key HAVING COUNT(*) > 1`;
  check('takroriy uniqueKey yo\'q', dupKeys.length === 0);

  // balans: davr hisobi balansga qarz sifatida kiradi
  const led = await api(admin, 'GET', `/api/students/${S.s[0].id}/billing`);
  check('balans: chorak hisobi qarz sifatida', led.status === 200 && led.json.balance?.balance === -price, JSON.stringify(led.json.balance));

  // ---------------------------------------------------------------- 4. Hisoblash kuni + birinchi davr qoidalari
  const todayDay = Number(TODAY.slice(8, 10));
  const billingDay = (todayDay % 28) + 1;
  const joinB = addDays(TODAY, -1);
  const cB = await course({ tag: 'B', cols: { billingCycle: 'MULTI_MONTH', cycleLength: 1, billingDay } });
  const gB = await group(cB, 'HisobKuni');
  await enroll(gB, S.s[3], joinB);
  // hisoblash kunigacha (stub) va solishtirma oy uzunligi — mustaqil hisob
  let nb = `${joinB.slice(0, 7)}-${String(billingDay).padStart(2, '0')}`;
  if (nb < joinB) nb = addMonthsYmd(`${joinB.slice(0, 7)}-01`, 1).slice(0, 7) + `-${String(billingDay).padStart(2, '0')}`;
  const stubDays = daysBetween(joinB, nb);
  const refDays = daysBetween(nb, addMonthsYmd(nb, 1));
  const expectProrated = Math.round((price * stubDays) / refDays / 1000) * 1000;

  const pvB = await preview();
  const rowB = (pvB.json.rows ?? []).filter((r) => r.groupId === gB.id);
  check("hisoblash kuni: faqat birinchi qisqa muddat (stub) hisoblanadi", rowB.length === 1 && rowB[0].periodStart === joinB && rowB[0].periodEnd === addDays(nb, -1), JSON.stringify(rowB));
  check('birinchi davr PRORATE: kunlarga mutanosib va 1000 ga yaxlitlangan', rowB[0]?.amount === expectProrated && expectProrated < price && expectProrated % 1000 === 0, `${rowB[0]?.amount} vs ${expectProrated} (${stubDays}/${refDays})`);

  await api(admin, 'PATCH', '/api/settings/billing', { firstPeriod: 'FULL' });
  const pvFull = await preview();
  const rowFull = (pvFull.json.rows ?? []).filter((r) => r.groupId === gB.id);
  check("birinchi davr FULL: to'liq narx", rowFull.length === 1 && rowFull[0].amount === price, JSON.stringify(rowFull));
  await api(admin, 'PATCH', '/api/settings/billing', { firstPeriod: 'FREE' });
  const pvFree = await preview();
  check("birinchi davr FREE: qisqa muddat hisoblanmaydi", (pvFree.json.rows ?? []).filter((r) => r.groupId === gB.id).length === 0);

  // kalendar oy: oy o'rtasidan qo'shilgan o'quvchi (eski mantiq) + qoidalar
  const cM = await course({ tag: 'M', cols: {} });
  const gM = await group(cM, 'Kalendar');
  const joinM = TODAY.slice(8, 10) === '01' ? addDays(TODAY, 0) : addDays(TODAY, -1);
  const midMonth = joinM.slice(8, 10) !== '01';
  await enroll(gM, S.s[4], joinM);
  const pvMFree = (await preview()).json.rows.filter((r) => r.groupId === gM.id);
  check(midMonth ? 'kalendar oy + FREE: oy o\'rtasidan qo\'shilgan — hisob yo\'q' : 'kalendar oy: oy boshidan qo\'shilgan — to\'liq narx', midMonth ? pvMFree.length === 0 : pvMFree.length === 1 && pvMFree[0].amount === price, JSON.stringify(pvMFree));
  await api(admin, 'PATCH', '/api/settings/billing', { firstPeriod: 'FULL' });
  const pvMFull = (await preview()).json.rows.filter((r) => r.groupId === gM.id);
  check("kalendar oy + FULL: to'liq narx", pvMFull.length === 1 && pvMFull[0].amount === price && pvMFull[0].kind === 'MONTHLY', JSON.stringify(pvMFull));
  await api(admin, 'PATCH', '/api/settings/billing', { firstPeriod: 'PRORATE' });
  const pvMPro = (await preview()).json.rows.filter((r) => r.groupId === gM.id);
  check("kalendar oy + PRORATE (standart, eski mantiq): oy o'rtasidan mutanosib", pvMPro.length === 1 && (midMonth ? pvMPro[0].amount < price : pvMPro[0].amount === price), JSON.stringify(pvMPro));
  const runM = await run();
  const monthlyCharge = await prisma.charge.findFirst({ where: { centerId: cid, groupId: gM.id, studentId: S.s[4].id } });
  check('kalendar oy hisobi: kind MONTHLY, kalit M:', runM.status === 200 && monthlyCharge?.kind === 'MONTHLY' && monthlyCharge?.uniqueKey?.startsWith('M:'), JSON.stringify(monthlyCharge));
  const stubCharge = await prisma.charge.findFirst({ where: { centerId: cid, groupId: gB.id, studentId: S.s[3].id } });
  check("PRORATE bilan ishga tushirilgan hisoblash stub hisobini yozdi", stubCharge?.kind === 'PERIOD' && stubCharge?.amount === expectProrated, JSON.stringify(stubCharge));

  // ---------------------------------------------------------------- 5. Davr turini almashtirish: ikki marta hisoblanmaydi
  const monthlyBefore = await prisma.charge.count({ where: { centerId: cid, groupId: gM.id, studentId: S.s[4].id } });
  await prisma.course.update({ where: { id: cM.id }, data: { billingCycle: 'QUARTER' } });
  const runSwitch = await run();
  const periodAfter = await prisma.charge.count({ where: { centerId: cid, groupId: gM.id, studentId: S.s[4].id, kind: 'PERIOD' } });
  check("kalendar oydan chorakka o'tish: hisoblangan oy qayta hisoblanmaydi", runSwitch.status === 200 && periodAfter === 0 && (await prisma.charge.count({ where: { centerId: cid, groupId: gM.id, studentId: S.s[4].id } })) === monthlyBefore);
  await prisma.course.update({ where: { id: cM.id }, data: { billingCycle: null } });
  const cQ2 = await course({ tag: 'Q2', cols: { billingCycle: 'QUARTER' } });
  const gQ2 = await group(cQ2, 'Chorak2');
  await enroll(gQ2, S.s[5], addDays(TODAY, -10));
  await run();
  const q2Before = await prisma.charge.count({ where: { centerId: cid, groupId: gQ2.id } });
  await prisma.course.update({ where: { id: cQ2.id }, data: { billingCycle: null } });
  const runBack = await run();
  const q2After = await prisma.charge.count({ where: { centerId: cid, groupId: gQ2.id } });
  check("chorakdan kalendar oyga qaytish: davr bilan qoplangan oy qayta hisoblanmaydi", runBack.status === 200 && q2Before === 1 && q2After === 1, `${q2Before} -> ${q2After}`);

  // ---------------------------------------------------------------- 6. Guruhdan chiqish: davr hisobidan qaytarish
  const refundBefore = await prisma.chargeRefund.count({ where: { centerId: cid, chargeId: qCharges[0].id } });
  const leave = await api(admin, 'DELETE', `/api/groups/${gQ.id}/students?studentId=${S.s[0].id}&lastDay=${TODAY}`);
  const refunds = await prisma.chargeRefund.findMany({ where: { centerId: cid, chargeId: qCharges[0].id } });
  const refunded = refunds.reduce((n, r) => n + r.amount, 0);
  check("guruhdan chiqish: davr hisobining qolgan qismi qaytariladi", leave.status === 200 && refundBefore === 0 && refunded > 0 && refunded < price && refunds[0].reason === 'LEAVE', `${leave.status} ${JSON.stringify(refunds)}`);
  const led2 = await api(admin, 'GET', `/api/students/${S.s[0].id}/billing`);
  check('chiqishdan keyin balans = -(hisob - qaytarish)', led2.json.balance?.balance === -(price - refunded), JSON.stringify(led2.json.balance));
  const rerun = await run();
  const refunds2 = await prisma.chargeRefund.count({ where: { centerId: cid, chargeId: qCharges[0].id } });
  check('chiqqan o\'quvchiga yangi hisob yozilmaydi, qaytarish takrorlanmaydi', rerun.status === 200 && refunds2 === refunds.length);

  // Muzlatish: har 30 kun hisobi muzlatilgan kunlar uchun qaytariladi
  const frz = await api(admin, 'POST', `/api/students/${S.s[1].id}/billing`, { action: 'freeze', groupId: gD.id, fromDate: addDays(TODAY, -5), toDate: addDays(TODAY, -1) });
  const dRefunds = await prisma.chargeRefund.findMany({ where: { centerId: cid, studentId: S.s[1].id, reason: 'FREEZE' } });
  check("muzlatish: davr hisobidan muzlatilgan darslar qaytariladi", (frz.status === 200 || frz.status === 201) && dRefunds.length === 1 && dRefunds[0].amount > 0 && dRefunds[0].amount < price, `${frz.status} ${JSON.stringify(dRefunds)}`);

  // ---------------------------------------------------------------- 7. Uzrli kelmaslik (darsbay)
  const cL = await course({ tag: 'L', cols: { pricingType: 'PER_LESSON', lessonPrice: 50000 } });
  const gL = await group(cL, 'Darsbay');
  const joinL = addDays(TODAY, -6);
  await enroll(gL, S.s[6], joinL);
  await enroll(gL, S.s[7], joinL);
  const lessonDate = addDays(TODAY, -2);
  const att = await api(admin, 'POST', '/api/attendance', {
    groupId: gL.id, lessonDate,
    records: [
      { studentId: S.s[6].id, status: 'ABSENT', excused: true },
      { studentId: S.s[7].id, status: 'ABSENT' },
    ],
  });
  check('davomat: uzrli belgisi saqlandi', att.status === 200 && (await prisma.attendance.findFirst({ where: { centerId: cid, studentId: S.s[6].id } }))?.excused === true && (await prisma.attendance.findFirst({ where: { centerId: cid, studentId: S.s[7].id } }))?.excused === false, JSON.stringify(att.json));
  const att2 = await api(admin, 'POST', '/api/attendance', {
    groupId: gL.id, lessonDate: addDays(TODAY, -3),
    records: [{ studentId: S.s[6].id, status: 'PRESENT', excused: true }],
  });
  check('davomat: keldi holatida uzrli belgisi saqlanmaydi', att2.status === 200 && (await prisma.attendance.findFirst({ where: { centerId: cid, studentId: S.s[6].id, lesson: { lessonDate: addDays(TODAY, -3) } } }))?.excused === false);
  await run();
  const lessonCharges = (sid) => prisma.charge.findMany({ where: { centerId: cid, studentId: sid, groupId: gL.id, kind: 'LESSON', status: 'ACTIVE' } });
  const exc = await lessonCharges(S.s[6].id);
  const non = await lessonCharges(S.s[7].id);
  // s6: ABSENT+excused (hisoblanmaydi), PRESENT (hisoblanadi) -> 1; s7: ABSENT (kelmaganlar hisoblanadi, standart) -> 1
  check("uzrli kelmagan dars hisoblanmaydi, kelgan dars hisoblanadi", exc.length === 1 && exc[0].period === addDays(TODAY, -3), JSON.stringify(exc.map((c) => c.period)));
  check("uzrsiz kelmagan dars (markaz sozlamasi: hisoblanadi) hisoblanadi", non.length === 1 && non[0].period === lessonDate, JSON.stringify(non.map((c) => c.period)));
  await api(admin, 'PATCH', '/api/settings/billing', { excusedBilled: true });
  await run();
  const exc2 = await lessonCharges(S.s[6].id);
  check("excusedBilled=true: uzrli kelmagan dars ham hisoblanadi", exc2.length === 2, JSON.stringify(exc2.map((c) => c.period)));
  await api(admin, 'PATCH', '/api/settings/billing', { excusedBilled: false });

  // ---------------------------------------------------------------- 8. Bayram qoidasi
  const holDate = addDays(TODAY, 40);
  const hol = await api(admin, 'POST', '/api/holidays', { date: holDate, name: 'Test bayram' });
  check('bayram yaratildi (Phase 4 API)', hol.status === 201, JSON.stringify(hol.json));
  const cH = await course({ tag: 'H', cols: { billingCycle: 'MULTI_MONTH', cycleLength: 1, billingDay } });
  const gH = await group(cH, 'Bayram');
  await enroll(gH, S.s[3], joinB);
  const stubFull = (await preview()).json.rows.filter((r) => r.groupId === gH.id);
  check("bayram qoidasi (standart BILL) o'zgarmagan: stub xuddi oldingidek", stubFull.length === 1, JSON.stringify(stubFull));
  const pSkip = await api(admin, 'PATCH', '/api/settings/billing', { holidayRule: 'SKIP' });
  check('bayram qoidasi SKIP saqlandi', pSkip.status === 200 && pSkip.json.policy?.holidayRule === 'SKIP');
  const stubSkip = (await preview()).json.rows.filter((r) => r.groupId === gH.id);
  check("bayram qoidasi SKIP: hisoblash xatosiz ishlaydi (summa yaxlitlangan, narxdan oshmaydi)", stubSkip.length === 1 && stubSkip[0].amount <= price && stubSkip[0].amount % 1000 === 0, JSON.stringify(stubSkip));
  await api(admin, 'PATCH', '/api/settings/billing', { holidayRule: 'BILL' });

  // ---------------------------------------------------------------- 9. Fon ishlari monitoringi
  const jobs = await api(admin, 'GET', '/api/jobs');
  const list = jobs.json.jobs ?? [];
  const billingJobs = list.filter((j) => j.name === 'billing.charges');
  check("fon ishlari: ro'yxat, hisoblash ishlari yozilgan", jobs.status === 200 && billingJobs.length >= 4, JSON.stringify(list.slice(0, 2)));
  const j0 = billingJobs[0];
  check("fon ishi: nom, boshlanish, tugash, davomiylik, holat, hisoblagichlar to'liq", !!j0 && !!j0.label && !!j0.startedAt && !!j0.finishedAt && typeof j0.durationMs === 'number' && j0.durationMs >= 0 && j0.status === 'SUCCESS' && typeof j0.processed === 'number' && j0.failed === 0 && j0.trigger === 'MANUAL', JSON.stringify(j0));
  const firstRun = billingJobs.find((j) => j.detail && Number(j.detail.created) === pv.json.count);
  check("fon ishi: yaratilgan hisoblar soni tafsilotda (birinchi ishga tushirish = ko'rishdagi son)", !!firstRun && firstRun.processed > 0, JSON.stringify(billingJobs.map((j) => j.detail)));
  check('muvaffaqiyatli ishda qayta urinish taklif qilinmaydi', j0.canRetry === false);
  const retrySuccess = await api(admin, 'POST', `/api/jobs/${j0.id}/retry`);
  check('muvaffaqiyatli ishni qayta urish — 409', retrySuccess.status === 409, JSON.stringify(retrySuccess.json));

  const failedJob = await prisma.jobRun.create({
    data: {
      centerId: cid, name: 'billing.charges', trigger: 'CRON', status: 'FAILED', startedAt: new Date(Date.now() - 60000), finishedAt: new Date(Date.now() - 59000),
      durationMs: 1000, processed: 3, failed: 2, errorDetails: [{ ref: 'x', message: 'sinov xatosi' }],
    },
  });
  const listF = (await api(admin, 'GET', '/api/jobs?name=billing.charges')).json.jobs ?? [];
  const fj = listF.find((j) => j.id === failedJob.id);
  check("xato bo'lgan ish: holat, xato tafsiloti va qayta urinish imkoniyati ko'rinadi", fj?.status === 'FAILED' && fj.failed === 2 && fj.errorDetails?.[0]?.message === 'sinov xatosi' && fj.canRetry === true, JSON.stringify(fj));
  const pendingNow = (await preview()).json.count;
  const retry = await api(admin, 'POST', `/api/jobs/${failedJob.id}/retry`);
  check("qayta urinish: yangi ish yaratildi va bajarildi", retry.status === 200 && !!retry.json.jobId && retry.json.status === 'SUCCESS', JSON.stringify(retry.json));
  const retried = await prisma.jobRun.findUnique({ where: { id: retry.json.jobId } });
  check("qayta urinish: RETRY, retryOfId, aktor yozilgan", retried?.trigger === 'RETRY' && retried?.retryOfId === failedJob.id && retried?.actorId === admin.id);
  check("qayta urinish faqat qolgan (hali hisoblanmagan) hisoblarni yaratadi", Number(retried?.detail?.created ?? -1) === pendingNow, `${JSON.stringify(retried?.detail)} vs ${pendingNow}`);
  check("qayta urinishdan keyin ko'rish bo'sh (xavfsiz takrorlash)", (await preview()).json.count === 0);
  const origUntouched = await prisma.jobRun.findUnique({ where: { id: failedJob.id } });
  check("asl yozuv o'zgarmaydi (faqat qo'shiladi)", origUntouched?.status === 'FAILED' && origUntouched?.failed === 2);
  const runningJob = await prisma.jobRun.create({ data: { centerId: cid, name: 'billing.charges', trigger: 'CRON', status: 'RUNNING' } });
  const retryRunning = await api(admin, 'POST', `/api/jobs/${runningJob.id}/retry`);
  check('ishlayotgan ishni qayta urish — 409', retryRunning.status === 409);
  const contentJob = await prisma.jobRun.create({ data: { centerId: cid, name: 'content.publish', trigger: 'CRON', status: 'FAILED', failed: 1 } });
  const retryContent = await api(admin, 'POST', `/api/jobs/${contentJob.id}/retry`);
  check("qayta urinish qo'llanmaydigan ish — 400", retryContent.status === 400);
  const otherJob = await prisma.jobRun.create({ data: { centerId: S.b.center.id, name: 'billing.charges', trigger: 'CRON', status: 'FAILED', failed: 1 } });
  const retryOther = await api(admin, 'POST', `/api/jobs/${otherJob.id}/retry`);
  check("boshqa markaz ishini qayta urish — 404", retryOther.status === 404);
  const listB = (await api(adminB, 'GET', '/api/jobs')).json.jobs ?? [];
  check("markazlararo izolyatsiya: B markaz faqat o'z ishlarini ko'radi", listB.length === 1 && listB[0].id === otherJob.id, JSON.stringify(listB.map((j) => j.id)));
  const teacherJobs = await api(teacher, 'GET', '/api/jobs');
  check("o'qituvchi fon ishlarini ko'ra olmaydi — 403", teacherJobs.status === 403);
  const teacherRetry = await api(teacher, 'POST', `/api/jobs/${failedJob.id}/retry`);
  check("o'qituvchi qayta urolmaydi — 403", teacherRetry.status === 403);
  check('kirmagan foydalanuvchi — 401', (await api(null, 'GET', '/api/jobs')).status === 401 && (await api(null, 'POST', `/api/jobs/${failedJob.id}/retry`)).status === 401 && (await api(null, 'GET', '/api/finance/charges/preview')).status === 401);
  check("ko'rish (preview) faqat hisob yaratish huquqi bilan — o'qituvchiga 403", (await api(teacher, 'GET', '/api/finance/charges/preview')).status === 403);
  const badName = await api(admin, 'GET', '/api/jobs?name=hack');
  check("noma'lum ish nomi — 400", badName.status === 400);
  const cron401 = await api(null, 'GET', '/api/cron/charges');
  check('cron: CRON_SECRET siz — 401', cron401.status === 401);
  const runAudit = await prisma.auditLog.count({ where: { centerId: cid, entityType: 'ChargeRun' } });
  await new Promise((r) => setTimeout(r, 600));
  const runAudit2 = await prisma.auditLog.count({ where: { centerId: cid, entityType: 'ChargeRun' } });
  check("qo'lda hisoblash jurnalga yozilgan", Math.max(runAudit, runAudit2) >= 3);
} catch (e) {
  check('skript xatosi', false, e.stack || e.message);
} finally {
  await cleanup(S);
  await prisma.$disconnect();
}

const ok = results.filter((r) => r.ok).length;
console.log(`\nNatija: ${ok}/${results.length} o'tdi`);
process.exit(ok === results.length ? 0 : 1);
