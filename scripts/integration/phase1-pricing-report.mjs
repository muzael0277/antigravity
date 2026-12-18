/**
 * Integratsiya tekshiruvi (HTTP): narx himoyasi (guruh, kurs, o'quvchining shaxsiy narxi),
 * narx tarixi va moliyaviy hisobot.
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi. Baza nomi `exxo_upgrade`, `*_test` yoki `*_itest`
 * bo'lmasa, to'xtaydi (production bazaga hech qachon yozmaydi). Ulanish satri hech qachon chop etilmaydi.
 * Yaratilgan markazlar oxirida o'chiriladi.
 *
 * Ishga tushirish (test baza bilan, `npm test` ga kirmaydi):
 *   DATABASE_URL=<test baza> JWT_SECRET=<kamida 16 belgi> npx next build
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> npx next start -p 3999
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> NO_PROXY=127.0.0.1 node scripts/integration/phase1-pricing-report.mjs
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
  const tail = ok || !detail ? '' : `  -> ${String(detail).slice(0, 400)}`;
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

async function seed() {
  const mk = async (tag) => {
    const center = await prisma.center.create({
      data: { name: `ITEST ${tag} ${rand}`, slug: `itest-${tag}-${rand}`, billingStartedAt: new Date('2026-12-01T00:00:00Z') },
    });
    const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
    const user = (role, n) =>
      prisma.user.create({
        data: {
          centerId: center.id,
          branchId: branch.id,
          fullName: `${role} ${tag} ${n}`,
          email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest.local`,
          role,
        },
      });
    return { center, branch, user };
  };
  const a = await mk('a');
  const b = await mk('b');
  const admin = await a.user('ADMIN', 1);
  const teacher = await a.user('TEACHER', 1);
  const accountant = await a.user('ACCOUNTANT', 1);
  const s1 = await a.user('STUDENT', 1);
  const s2 = await a.user('STUDENT', 2);
  const adminB = await b.user('ADMIN', 1);
  const courseA = await prisma.course.create({
    data: { centerId: a.center.id, branchId: a.branch.id, name: `IELTS ${rand}`, monthlyFee: 260000, durationMonths: 3 },
  });
  return { a, b, admin, teacher, accountant, s1, s2, adminB, courseA };
}

async function groupPricingTests(S) {
  const { admin, adminB, teacher, a, courseA } = S;
  const base = {
    courseId: courseA.id,
    teacherId: teacher.id,
    branchId: a.branch.id,
    daysOfWeek: 'Du-Chor-Ju',
    startTime: '14:00',
    endTime: '16:00',
  };

  // 1) 260 (ming xatosi) tasdiqsiz saqlanmaydi
  let r = await api(admin, 'POST', '/api/groups', { ...base, name: `G1-${rand}`, price: 260 });
  check("guruh 260 so'm: tasdiqsiz 409 needsConfirm", r.status === 409 && r.json.needsConfirm === true, JSON.stringify(r.json));
  check("guruh 260 so'm: xabarda taxminiy qiymat 260 000", /260\s000/.test(r.json.error || ''), r.json.error);
  const none = await prisma.group.count({ where: { centerId: a.center.id, name: `G1-${rand}` } });
  check("guruh 260 so'm: tasdiqsiz bazaga yozilmagan", none === 0);

  // 2) tasdiq bilan saqlanadi + tarix yoziladi
  r = await api(admin, 'POST', '/api/groups', { ...base, name: `G1-${rand}`, price: 260, confirmPriceWarning: true });
  check("guruh 260 so'm: tasdiq bilan 201", r.status === 201, JSON.stringify(r.json));
  const g1 = r.json.group;
  let hist = await prisma.priceChange.findMany({ where: { entityType: 'GROUP', entityId: g1.id } });
  check("yaratishda narx tarixi yozildi (bo'sh → 260)", hist.length === 1 && hist[0].field === 'price' && hist[0].oldValue === null && hist[0].newValue === '260', JSON.stringify(hist));
  check(
    'tarix: kim, sabab, kuchga kirgan sana',
    hist[0]?.changedByName === admin.fullName && hist[0]?.reason === 'Guruh yaratildi' && hist[0]?.effectiveFrom === tashkentToday(),
    JSON.stringify(hist[0]),
  );

  // 3) narxni to'g'rilash: sabab bilan, tasdiq so'ralmaydi
  r = await api(admin, 'PATCH', `/api/groups/${g1.id}`, { price: 260000, priceChangeReason: "Narx to'g'rilandi" });
  check('guruh narxi 260 → 260 000: tasdiqsiz 200', r.status === 200, JSON.stringify(r.json));
  hist = await prisma.priceChange.findMany({ where: { entityType: 'GROUP', entityId: g1.id }, orderBy: { createdAt: 'asc' } });
  check(
    'tarixga 260 → 260000 va sabab yozildi',
    hist.length === 2 && hist[1].oldValue === '260' && hist[1].newValue === '260000' && hist[1].reason === "Narx to'g'rilandi",
    JSON.stringify(hist),
  );

  // 4) narx o'zgarmasa tarix va tasdiq yo'q
  r = await api(admin, 'PATCH', `/api/groups/${g1.id}`, { name: `G1b-${rand}`, price: 260000, pricingType: null });
  check("narx o'zgarmagan tahrir: 200", r.status === 200, JSON.stringify(r.json));
  hist = await prisma.priceChange.findMany({ where: { entityType: 'GROUP', entityId: g1.id } });
  check("narx o'zgarmagan tahrir: tarixga yangi qator yozilmadi", hist.length === 2, `${hist.length}`);

  // 5) 0 so'm va 10 barobar: tasdiq talab; oddiy chegirma — yo'q
  r = await api(admin, 'PATCH', `/api/groups/${g1.id}`, { price: 0 });
  check('guruh narxi 0: 409', r.status === 409 && r.json.needsConfirm === true, JSON.stringify(r.json));
  r = await api(admin, 'PATCH', `/api/groups/${g1.id}`, { price: 2600000 });
  check('guruh narxi kursdan 10 barobar yuqori: 409', r.status === 409 && r.json.needsConfirm === true, JSON.stringify(r.json));
  const stillOk = await prisma.group.findUnique({ where: { id: g1.id }, select: { price: true } });
  check('rad etilgan narxlar saqlanmagan (260 000 qoldi)', stillOk?.price === 260000, `${stillOk?.price}`);
  r = await api(admin, 'PATCH', `/api/groups/${g1.id}`, { price: 100000 });
  check("guruh narxi kursdan 62% past (oddiy chegirma): tasdiqsiz 200", r.status === 200, JSON.stringify(r.json));
  r = await api(admin, 'PATCH', `/api/groups/${g1.id}`, { price: null, priceChangeReason: 'Kurs narxiga qaytarildi' });
  check('guruh narxini olib tashlash (kursdan meros): 200', r.status === 200, JSON.stringify(r.json));
  hist = await prisma.priceChange.findMany({ where: { entityType: 'GROUP', entityId: g1.id }, orderBy: { createdAt: 'asc' } });
  const last = hist[hist.length - 1];
  check("meros narxga qaytish tarixda: 100000 → bo'sh", last?.oldValue === '100000' && last?.newValue === null, JSON.stringify(last));

  // 6) boshqa guruh: 260 qoldiriladi (hisobotdagi shubhali narx tekshiruvi uchun)
  r = await api(admin, 'POST', '/api/groups', { ...base, name: `G2-${rand}`, daysOfWeek: 'Se-Pay-Sha', price: 260, confirmPriceWarning: true });
  check('ikkinchi guruh (shubhali narx qoldiriladi): 201', r.status === 201, JSON.stringify(r.json));

  // 7) GET /api/groups: kurs narx maydonlari
  r = await api(admin, 'GET', '/api/groups');
  const c = r.json.courses?.find((x) => x.id === courseA.id);
  check('GET /api/groups: kurs narx maydonlari qaytadi', r.status === 200 && c?.monthlyFee === 260000 && c?.pricingType === 'MONTHLY', JSON.stringify(c));

  // 8) markazlararo izolyatsiya
  r = await api(adminB, 'PATCH', `/api/groups/${g1.id}`, { price: 50000 });
  check("boshqa markaz admini guruhni o'zgartira olmaydi (404)", r.status === 404, `${r.status}`);

  // 9) tarix endpointi
  r = await api(admin, 'GET', `/api/price-history?entityType=GROUP&entityId=${g1.id}`);
  check("narx tarixi: admin ko'radi", r.status === 200 && r.json.changes?.length === hist.length, JSON.stringify(r.json).slice(0, 200));
  check('narx tarixi: yangisi birinchi', r.json.changes?.[0]?.newValue === null, JSON.stringify(r.json.changes?.[0]));
  r = await api(adminB, 'GET', `/api/price-history?entityType=GROUP&entityId=${g1.id}`);
  check("narx tarixi: boshqa markazga bo'sh", r.status === 200 && r.json.changes?.length === 0, JSON.stringify(r.json));
  r = await api(teacher, 'GET', `/api/price-history?entityType=GROUP&entityId=${g1.id}`);
  check("narx tarixi: o'qituvchiga ruxsat yo'q (403)", r.status === 403, `${r.status}`);
  r = await api(null, 'GET', `/api/price-history?entityType=GROUP&entityId=${g1.id}`);
  check('narx tarixi: kirmagan foydalanuvchi (401)', r.status === 401, `${r.status}`);
  r = await api(admin, 'GET', '/api/price-history?entityType=NOPE&entityId=x');
  check("narx tarixi: noto'g'ri tur (400)", r.status === 400, `${r.status}`);
}

async function coursePricingTests(S) {
  const { admin, adminB, a } = S;
  const name = `Kurs260-${rand}`;

  let r = await api(admin, 'POST', '/api/courses', { name, monthlyFee: 260, durationMonths: 3, branchId: a.branch.id });
  check("kurs 260 so'm: tasdiqsiz 409", r.status === 409 && r.json.needsConfirm === true, JSON.stringify(r.json));
  const none = await prisma.course.count({ where: { centerId: a.center.id, name } });
  check("kurs 260 so'm: tasdiqsiz bazaga yozilmagan", none === 0);
  r = await api(admin, 'POST', '/api/courses', { name, monthlyFee: 260, durationMonths: 3, branchId: a.branch.id, confirmPriceWarning: true });
  check("kurs 260 so'm: tasdiq bilan 201", r.status === 201, JSON.stringify(r.json));
  const course = r.json.course;
  const rows = (where = {}) =>
    prisma.priceChange.findMany({ where: { entityType: 'COURSE', entityId: course.id, ...where }, orderBy: { createdAt: 'asc' } });
  let hist = await rows();
  check(
    'kurs yaratishda tarix: faqat tegishli maydonlar (monthlyFee, pricingType)',
    hist.map((h) => h.field).sort().join() === 'monthlyFee,pricingType' && hist.every((h) => h.reason === 'Kurs yaratildi'),
    hist.map((h) => `${h.field}:${h.reason}`).join(),
  );

  const patch = (extra) => api(admin, 'PATCH', '/api/courses', { id: course.id, name, durationMonths: 3, pricingType: 'MONTHLY', ...extra });
  const feeNow = async () => (await prisma.course.findUnique({ where: { id: course.id }, select: { monthlyFee: true } }))?.monthlyFee;

  // 260 → 260 000: ming xatosini tuzatish tasdiq so'ramaydi (eski narx o'zi xato)
  r = await patch({ monthlyFee: 260000, priceChangeReason: "Ming xatosi to'g'rilandi" });
  check("kurs narxi 260 → 260 000 (xatoni tuzatish): tasdiqsiz 200", r.status === 200, JSON.stringify(r.json));
  hist = await rows({ field: 'monthlyFee' });
  check(
    'kurs tarixi: 260 → 260000 + sabab',
    hist.length === 2 && hist[1].oldValue === '260' && hist[1].newValue === '260000' && hist[1].reason === "Ming xatosi to'g'rilandi",
    JSON.stringify(hist),
  );

  // 260 000 → 2 600 000: 10 barobar farq tasdiq talab qiladi, tasdiqsiz o'zgarmaydi
  r = await patch({ monthlyFee: 2600000 });
  check('kurs narxi 10 barobar oshsa: 409', r.status === 409 && r.json.needsConfirm === true, JSON.stringify(r.json));
  check("kurs narxi 409 dan keyin o'zgarmagan (260 000)", (await feeNow()) === 260000, `${await feeNow()}`);
  r = await patch({ monthlyFee: 2600000, confirmPriceWarning: true, priceChangeReason: 'Intensiv kurs' });
  check('kurs narxi 10 barobar: tasdiq bilan 200', r.status === 200 && (await feeNow()) === 2600000, JSON.stringify(r.json));
  r = await patch({ monthlyFee: 260000, confirmPriceWarning: true, priceChangeReason: 'Oldingi narxga qaytarildi' });
  check('kurs narxi oldingisiga qaytarildi (tasdiq bilan): 200', r.status === 200 && (await feeNow()) === 260000, JSON.stringify(r.json));

  // narx o'zgarmasa so'rov ham, tarix ham yo'q
  const before = (await rows()).length;
  r = await patch({ monthlyFee: 260000, description: 'yangi tavsif' });
  check("kurs: narx o'zgarmasa tasdiq ham, tarix ham yo'q", r.status === 200 && (await rows()).length === before, `${r.status} ${(await rows()).length}/${before}`);

  // narx turini almashtirish: faqat tegishli maydonlar tarixga tushadi
  r = await patch({ pricingType: 'PER_LESSON', lessonPrice: 30000, monthlyFee: 0 });
  check('kurs narx turi PER_LESSON: 200', r.status === 200, JSON.stringify(r.json));
  const newFields = (await rows()).slice(before).map((h) => h.field).sort().join();
  check('kurs tur almashganda tarix: lessonPrice, pricingType', newFields === 'lessonPrice,pricingType', newFields);

  // izolyatsiya
  r = await api(adminB, 'PATCH', '/api/courses', { id: course.id, name: `Hijack-${rand}`, monthlyFee: 300000, durationMonths: 3 });
  check("boshqa markaz admini kursni o'zgartira olmaydi (404)", r.status === 404, `${r.status} ${JSON.stringify(r.json)}`);
  const untouched = await prisma.course.findUnique({ where: { id: course.id }, select: { name: true, monthlyFee: true } });
  check("boshqa markaz so'rovi kursni o'zgartirmagan", untouched?.name === name && untouched?.monthlyFee === 0, JSON.stringify(untouched));
  r = await api(adminB, 'GET', `/api/price-history?entityType=COURSE&entityId=${course.id}`);
  check("kurs narx tarixi boshqa markazga bo'sh", r.status === 200 && r.json.changes?.length === 0, JSON.stringify(r.json));
}

async function financeReportTests(S) {
  const { a, s1, s2, admin, accountant, teacher, adminB } = S;
  const c = a.center.id;
  const pay = (data) => prisma.payment.create({ data: { centerId: c, branchId: a.branch.id, method: 'CASH', forMonth: '2026-12', ...data } });
  await pay({ studentId: s1.id, amount: 300000, discount: 20000, paidAt: new Date('2026-12-05T08:00:00Z') });
  await pay({ studentId: s2.id, amount: 100000, method: 'CLICK', paidAt: new Date('2026-12-06T08:00:00Z') });
  // Noyabrda to'langan, dekabrda qisman qaytarilgan; hisob boshlanishidan oldingi to'lov
  await pay({ studentId: s1.id, amount: 500000, forMonth: '2026-11', paidAt: new Date('2026-11-20T08:00:00Z'), refundedAmount: 200000, refundedAt: new Date('2026-12-03T08:00:00Z') });
  // Bir kunda bir xil o'quvchi, summa va usul: takror to'lov shubhasi
  await pay({ studentId: s2.id, amount: 50000, paidAt: new Date('2026-12-07T07:00:00Z') });
  await pay({ studentId: s2.id, amount: 50000, paidAt: new Date('2026-12-07T09:00:00Z') });
  // To'lovdan ko'p qaytarilgan (noto'g'ri yozuv)
  await pay({ studentId: s1.id, amount: 10000, paidAt: new Date('2026-12-08T08:00:00Z'), refundedAmount: 15000, refundedAt: new Date('2026-12-08T09:00:00Z') });

  const ch = (data) => prisma.charge.create({ data: { centerId: c, studentId: s1.id, source: 'CRON', ...data } });
  const monthly = await ch({ kind: 'MONTHLY', period: '2026-12', periodStart: '2026-12-01', amount: 260000, unitPrice: 260000, priceSource: 'COURSE' });
  await prisma.chargeRefund.create({ data: { centerId: c, chargeId: monthly.id, studentId: s1.id, amount: 60000, reason: 'FREEZE' } });
  await ch({ kind: 'OPENING', source: 'IMPORT', period: '2026-12-01', periodStart: '2026-12-01', amount: 150000 });
  await ch({ kind: 'MONTHLY', period: '2026-12', periodStart: '2026-12-01', amount: 99999, status: 'CANCELLED', uniqueKey: `cancelled-${rand}` });

  const ex = (data) => prisma.expense.create({ data: { centerId: c, ...data } });
  await ex({ title: 'Ijara', category: 'RENT', amount: 400000, spentAt: new Date('2026-12-04T08:00:00Z') });
  await ex({ title: 'Noyabr oyligi', category: 'SALARY', amount: 700000, spentAt: new Date('2026-12-10T08:00:00Z'), salaryMonth: '2026-11' });
  await ex({ title: 'Dekabr oyligi', category: 'SALARY', amount: 500000, spentAt: new Date('2027-01-05T08:00:00Z'), salaryMonth: '2026-12' });
  // To'lovi o'chirilgan chek (paymentId bo'sh)
  await prisma.receipt.create({ data: { centerId: c, number: 1, data: {} } });

  let r = await api(admin, 'GET', '/api/finance/report?month=2026-12');
  check('hisobot: admin 200', r.status === 200, JSON.stringify(r.json).slice(0, 300));
  const { cashFlow: cf, accrual: ac, bridge, checks } = r.json;
  check("pul oqimi: kirim 510 000 (chegirma va oldingi oy to'lovi kirmaydi)", cf?.cashIn === 510000, `${cf?.cashIn}`);
  check('pul oqimi: qaytarilgan 215 000', cf?.refundsOut === 215000, `${cf?.refundsOut}`);
  check("pul oqimi: chiqim 1 100 000 (oylik to'langan kuni bo'yicha)", cf?.expensesOut === 1100000, `${cf?.expensesOut}`);
  check('pul oqimi: sof −805 000', cf?.net === -805000, `${cf?.net}`);
  check("hisob-kitob: hisoblangan 260 000 (eski qarz va bekor qilingan kirmaydi)", ac?.charged === 260000, `${ac?.charged}`);
  check('hisob-kitob: qaytarilgan 60 000, chegirma 20 000, daromad 180 000', ac?.chargeRefunds === 60000 && ac?.discounts === 20000 && ac?.netRevenue === 180000, JSON.stringify(ac));
  check("hisob-kitob: xarajat 900 000 (oylik ish haqi oyi bo'yicha), foyda −720 000", ac?.expenses === 900000 && ac?.profit === -720000, JSON.stringify(ac));
  check("eski qarz daromadga kirmaydi, alohida ko'rsatiladi", ac?.openingDebtsRecorded === 150000, `${ac?.openingDebtsRecorded}`);
  check(
    "ko'prik: farq 85 000 = −115 000 − (−200 000), tenglashadi",
    bridge?.difference === 85000 && bridge?.receivablesChange === -115000 && bridge?.expenseTiming === -200000 && bridge?.balanced === true,
    JSON.stringify(bridge),
  );

  const byId = Object.fromEntries((checks || []).map((x) => [x.id, x]));
  check("tekshiruv: to'lovdan ortiq qaytarilgan (FAIL, 1 ta)", byId['payments-over-refunded']?.status === 'FAIL' && byId['payments-over-refunded']?.count === 1, JSON.stringify(byId['payments-over-refunded']));
  check("tekshiruv: takror to'lov shubhasi (WARN, 1 ta, 50 000)", byId['duplicate-payments']?.status === 'WARN' && byId['duplicate-payments']?.count === 1 && byId['duplicate-payments']?.amount === 50000, JSON.stringify(byId['duplicate-payments']));
  check("tekshiruv: hisob boshlanishidan oldingi to'lov (WARN, 500 000)", byId['payments-before-billing']?.status === 'WARN' && byId['payments-before-billing']?.amount === 500000, JSON.stringify(byId['payments-before-billing']));
  check("tekshiruv: to'lovi o'chirilgan chek (WARN, 1 ta)", byId['orphan-receipts']?.status === 'WARN' && byId['orphan-receipts']?.count === 1, JSON.stringify(byId['orphan-receipts']));
  check(
    'tekshiruv: shubhali narx (guruh 260) ro\'yxatda',
    byId['price-anomalies']?.status === 'WARN' && r.json.priceIssues?.some((p) => p.entityType === 'GROUP' && p.needsConfirm),
    JSON.stringify([byId['price-anomalies'], r.json.priceIssues]),
  );
  check("tekshiruv: ko'prik tenglashadi (OK)", byId['bridge-balanced']?.status === 'OK', JSON.stringify(byId['bridge-balanced']));
  check("umumiy holat FAIL (to'lovdan ortiq qaytarish tufayli)", r.json.status === 'FAIL', r.json.status);

  r = await api(accountant, 'GET', '/api/finance/report?month=2026-12');
  check("hisobot: buxgalter (moliyani ko'rish) 200", r.status === 200, `${r.status}`);
  r = await api(teacher, 'GET', '/api/finance/report?month=2026-12');
  check("hisobot: o'qituvchiga ruxsat yo'q (403)", r.status === 403, `${r.status}`);
  r = await api(null, 'GET', '/api/finance/report?month=2026-12');
  check('hisobot: kirmagan foydalanuvchi (401)', r.status === 401, `${r.status}`);
  r = await api(adminB, 'GET', '/api/finance/report?month=2026-12');
  check("hisobot: boshqa markaz ma'lumoti ko'rinmaydi (hammasi 0)", r.status === 200 && r.json.cashFlow?.cashIn === 0 && r.json.accrual?.charged === 0 && r.json.cashFlow?.expensesOut === 0, JSON.stringify(r.json.cashFlow));
  r = await api(admin, 'GET', '/api/finance/report?month=notamonth');
  check("hisobot: noto'g'ri oy joriy oyga tushadi (200)", r.status === 200 && /^\d{4}-\d{2}$/.test(r.json.month), JSON.stringify(r.json.month));

  // Eski moliya endpointi o'zgarmagan: summary kalitlari saqlangan
  r = await api(admin, 'GET', '/api/finance?month=2026-12');
  check(
    'GET /api/finance: eski summary kalitlari saqlangan (orqaga moslik)',
    r.status === 200 && ['totalIncome', 'totalExpense', 'netProfit', 'debtorsCount', 'totalDebt'].every((k) => k in (r.json.summary || {})),
    JSON.stringify(r.json.summary),
  );
}

/**
 * O'quvchining shaxsiy narxi / chegirmasi (POST /api/students/{id}/billing, action=setPrice):
 * shubhali qiymat tasdiqsiz saqlanmaydi, taqqoslash bazasi guruhning chegirmasiz narxi.
 * Finans hisobot testlaridan KEYIN ishlaydi (ular aniq summalarni tekshiradi).
 */
async function personalPricingTests(S) {
  const { admin, adminB, teacher, a, s1, s2, courseA } = S;
  const mkGroup = (name, extra = {}) =>
    prisma.group.create({
      data: {
        centerId: a.center.id,
        branchId: a.branch.id,
        courseId: courseA.id,
        teacherId: teacher.id,
        name,
        daysOfWeek: 'Du-Chor-Ju',
        startTime: '09:00',
        endTime: '11:00',
        ...extra,
      },
    });
  const gCourse = await mkGroup(`GP1-${rand}`); // narx kursdan meros: 260 000
  // Eski ma'lumotni taqlid qilamiz (guruh narxi to'g'ridan-to'g'ri bazada): 30 000
  const gOwn = await mkGroup(`GP2-${rand}`, { pricingType: 'MONTHLY', price: 30000 });
  for (const g of [gCourse, gOwn]) {
    await prisma.groupStudent.create({ data: { centerId: a.center.id, groupId: g.id, studentId: s1.id } });
  }
  const post = (user, studentId, body) =>
    api(user, 'POST', `/api/students/${studentId}/billing`, { action: 'setPrice', validFrom: tashkentToday(), ...body });
  const rows = (groupId) =>
    prisma.studentPrice.findMany({ where: { centerId: a.center.id, studentId: s1.id, groupId }, orderBy: { createdAt: 'asc' } });

  // Interfeys uchun taqqoslash bazasi: GET javobidagi basePrice server tekshiruvi bilan bir xil
  let r = await api(admin, 'GET', `/api/students/${s1.id}/billing`);
  const baseOf = (res, gid) => res.json.enrollments?.find((e) => e.group.id === gid)?.pricing;
  check(
    "o'quvchi hisobi: basePrice kursdan (260 000) va guruh narxidan (30 000)",
    r.status === 200 && baseOf(r, gCourse.id)?.basePrice === 260000 && baseOf(r, gOwn.id)?.basePrice === 30000,
    JSON.stringify(r.json.enrollments?.map((e) => e.pricing)),
  );

  // Qat'iy shaxsiy narx: 260 ← 260 000 xatosi
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'PRICE', value: 260 });
  check("shaxsiy narx 260 so'm: tasdiqsiz 409 needsConfirm", r.status === 409 && r.json.needsConfirm === true, JSON.stringify(r.json));
  check(
    "shaxsiy narx 260: xabarda 'Shaxsiy narx' va taxminiy 260 000",
    /^Shaxsiy narx: /.test(r.json.error || '') && /260\s000/.test(r.json.error || ''),
    r.json.error,
  );
  check("shaxsiy narx 260: priceWarnings maydoni personalPrice", r.json.priceWarnings?.[0]?.field === 'personalPrice', JSON.stringify(r.json.priceWarnings));
  check("shaxsiy narx 260: tasdiqsiz bazaga yozilmagan", (await rows(gCourse.id)).length === 0);

  // Chegirma: 100%, 90% dan ko'p va summa butun narxdan ortiq
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'PERCENT', value: 100 });
  check("100% chegirma: tasdiqsiz 409 (o'quvchi bepul bo'lib qoladi)", r.status === 409 && r.json.needsConfirm === true, JSON.stringify(r.json));
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'PERCENT', value: 95 });
  check("95% chegirma: tasdiqsiz 409", r.status === 409 && r.json.needsConfirm === true, JSON.stringify(r.json));
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'AMOUNT', value: 300000 });
  check("narxdan katta summa chegirmasi: tasdiqsiz 409", r.status === 409 && r.json.needsConfirm === true, JSON.stringify(r.json));
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'PRICE', value: 0 });
  check("shaxsiy narx 0: tasdiqsiz 409 (bepul)", r.status === 409 && r.json.needsConfirm === true, JSON.stringify(r.json));
  check("rad etilgan qiymatlardan hech biri saqlanmagan", (await rows(gCourse.id)).length === 0);

  // Oddiy chegirma va narx tasdiqsiz o'tadi
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'PERCENT', value: 20 });
  check("20% chegirma: tasdiqsiz 201", r.status === 201, JSON.stringify(r.json));
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'AMOUNT', value: 50000 });
  check("50 000 so'm chegirma: tasdiqsiz 201", r.status === 201, JSON.stringify(r.json));
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'PRICE', value: 200000 });
  check("shaxsiy narx 200 000 (260 000 dan 23% past): tasdiqsiz 201", r.status === 201, JSON.stringify(r.json));
  check("3 ta oddiy qiymat saqlandi", (await rows(gCourse.id)).length === 3);

  // Tasdiq bilan "baribir saqlash": faqat aniq bayroq bilan
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'PRICE', value: 260, confirmPriceWarning: 'true' });
  check("tasdiq bayrog'i faqat boolean true: matn 'true' qabul qilinmaydi (409)", r.status === 409, JSON.stringify(r.json));
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'PRICE', value: 260, confirmPriceWarning: true, note: 'Tasdiqlandi' });
  check("shaxsiy narx 260: tasdiq bilan 201", r.status === 201, JSON.stringify(r.json));
  const confirmed = (await rows(gCourse.id)).find((x) => x.price === 260);
  check("tasdiqlangan narx aynan 260 saqlangan (o'zgartirilmagan)", confirmed?.note === 'Tasdiqlandi' && confirmed?.discountPercent === null, JSON.stringify(confirmed));

  // Taqqoslash bazasi: guruhning o'z narxi (30 000), kurs narxi (260 000) emas
  r = await post(admin, s1.id, { groupId: gOwn.id, mode: 'PRICE', value: 400000 });
  check(
    "guruh narxi 30 000 bo'lsa, 400 000 shaxsiy narx 409 (taqqoslash guruh narxi bilan, kurs bilan emas)",
    r.status === 409 && /30\s000/.test(r.json.error || ''),
    JSON.stringify(r.json),
  );
  r = await post(admin, s1.id, { groupId: gOwn.id, mode: 'PRICE', value: 25000 });
  check("guruh narxi 30 000: 25 000 shaxsiy narx tasdiqsiz 201", r.status === 201, JSON.stringify(r.json));

  // Hisob-kitobda qo'llanadi, lekin guruh/kurs narxi (basePrice) o'zgarmaydi
  r = await api(admin, 'GET', `/api/students/${s1.id}/billing`);
  const pc = baseOf(r, gCourse.id);
  check("shaxsiy narx saqlangach manba PERSONAL, basePrice o'zgarmagan", pc?.source === 'PERSONAL' && pc?.basePrice === 260000, JSON.stringify(pc));

  // Mavjud qoidalar buzilmagan
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'PERCENT', value: 150 });
  check("foiz 100 dan oshsa 400 (eski tekshiruv saqlangan)", r.status === 400, JSON.stringify(r.json));
  r = await post(admin, s1.id, { groupId: gCourse.id, mode: 'NOPE', value: 10 });
  check("noto'g'ri tur: 400", r.status === 400, JSON.stringify(r.json));
  r = await post(admin, s2.id, { groupId: gCourse.id, mode: 'PRICE', value: 260, confirmPriceWarning: true });
  check("guruhda bo'lmagan o'quvchiga narx qo'yib bo'lmaydi (400)", r.status === 400, JSON.stringify(r.json));

  // Ruxsat va markazlararo izolyatsiya
  r = await post(adminB, s1.id, { groupId: gCourse.id, mode: 'PRICE', value: 100000 });
  check("boshqa markaz admini o'quvchiga narx qo'ya olmaydi (404)", r.status === 404, `${r.status}`);
  r = await post(teacher, s1.id, { groupId: gCourse.id, mode: 'PRICE', value: 100000 });
  check("o'qituvchiga ruxsat yo'q (403)", r.status === 403, `${r.status}`);
  r = await post(null, s1.id, { groupId: gCourse.id, mode: 'PRICE', value: 100000 });
  check('kirmagan foydalanuvchi (401)', r.status === 401, `${r.status}`);
  const total = (await rows(gCourse.id)).length + (await rows(gOwn.id)).length;
  check("rad etilgan so'rovlar qo'shimcha qator yozmagan (jami 5)", total === 5, `${total}`);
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
  console.log(`Baza: ${dbName} | Server: ${BASE}`);
  S = await seed();
  await groupPricingTests(S);
  await coursePricingTests(S);
  await financeReportTests(S);
  await personalPricingTests(S);
} catch (e) {
  check('skript xatosiz tugadi', false, e.stack || String(e));
} finally {
  if (S) await cleanup(S);
  await prisma.$disconnect();
}

const failed = results.filter((x) => !x.ok);
console.log(`\nNatija: ${results.length - failed.length}/${results.length} o'tdi${failed.length ? `, ${failed.length} ta xato` : ''}`);
process.exit(failed.length ? 1 : 0);
