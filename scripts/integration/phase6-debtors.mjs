/**
 * Integratsiya tekshiruvi (HTTP): 6-bosqich — qarzdorlar CRM.
 * Bog'lanish holatlari (eskilari ham), mas'ul menejer, oxirgi/keyingi bog'lanish, va'da, to'liq tarix (faqat qo'shiladi),
 * qarz yoshi (eng eski hisobdan boshlab yopish + imtiyoz kunlari), 1–7/8–15/16–30/31–60/60+ oraliqlari, eski qarz tafsiloti,
 * qisman to'lov tarixi, ommaviy eslatma (hisob-kitob → tasdiqlash, takror/cooldown himoyasi), huquqlar va markazlararo izolyatsiya.
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi (`exxo_upgrade`, `*_test`, `*_itest`). Ulanish satri chop etilmaydi.
 * Yaratilgan markazlar oxirida o'chiriladi. SMS sinov rejimida (haqiqiy SMS ketmaydi).
 *
 * Ishga tushirish (`npm test` ga kirmaydi):
 *   DATABASE_URL=<test baza> JWT_SECRET=<kamida 16 belgi> npx next build
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> npx next start -p 3999
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> NO_PROXY=127.0.0.1 node scripts/integration/phase6-debtors.mjs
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

async function api(user, method, path, body) {
  const headers = {};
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
const TODAY = tashkentToday();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let phoneSeq = 0;
const phone = () => `+99893${String((Date.now() % 10_000_000) + phoneSeq++).padStart(7, '0')}`;

async function seed() {
  const mk = async (tag) => {
    const center = await prisma.center.create({ data: { name: `ITEST6 ${tag} ${rand}`, slug: `itest6-${tag}-${rand}` } });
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
  const manager = await a.user('MANAGER', 1);
  const teacher = await a.user('TEACHER', 1);
  const adminB = await b.user('ADMIN', 1);
  const managerB = await b.user('MANAGER', 1);
  const stu = (n, withPhone = true) =>
    a.user('STUDENT', n, { fullName: `Talaba${n} ${rand}`, phone: withPhone ? phone() : null, studentCode: `P6A${n}` });
  const s = [];
  for (let i = 1; i <= 8; i++) s.push(await stu(i, i !== 6));
  const sb = await b.user('STUDENT', 1, { fullName: `TalabaB ${rand}`, phone: phone(), studentCode: 'P6B1' });
  return { a, b, admin, manager, teacher, adminB, managerB, s, sb };
}

async function cleanup(S) {
  try {
    const ids = [S.a.center.id, S.b.center.id];
    await prisma.center.deleteMany({ where: { id: { in: ids } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}

const S = await seed();
const { admin, manager, teacher, adminB, managerB, sb } = S;
const [s1, s2, s3, s4, s5, s6, s7, s8] = S.s;
const cid = S.a.center.id;

const charge = (student, daysAgo, amount, extra = {}) =>
  prisma.charge.create({
    data: {
      centerId: cid,
      studentId: student.id,
      kind: 'MONTHLY',
      source: 'MANUAL',
      period: addDays(TODAY, -daysAgo).slice(0, 7),
      periodStart: addDays(TODAY, -daysAgo),
      amount,
      ...extra,
    },
  });
const pay = (student, amount, extra = {}) =>
  prisma.payment.create({
    data: { centerId: cid, branchId: S.a.branch.id, studentId: student.id, amount, forMonth: TODAY.slice(0, 7), ...extra },
  });
const rowOf = (res, student) => (res.json.rows ?? []).find((r) => r.id === student.id);
const list = (user, qs = '') => api(user, 'GET', `/api/finance/debtors${qs}`);
const counts = async () => ({
  charges: await prisma.charge.count({ where: { centerId: cid } }),
  payments: await prisma.payment.count({ where: { centerId: cid } }),
});

try {
  // ---------------------------------------------------------------- 0. ma'lumot
  await charge(s1, 10, 300000); // 8–15 kun
  await charge(s2, 70, 200000); // eski: to'langan
  await charge(s2, 5, 300000); // yangi: to'lanmagan (1–7 kun)
  await pay(s2, 200000, { paidAt: new Date(Date.now() - 3 * 86400000) });
  await charge(s3, 40, 500000, { kind: 'OPENING', periodStart: addDays(TODAY, -40), period: addDays(TODAY, -40), comment: 'Eski qarz' }); // 31–60 kun
  await pay(s3, 150000, { paidAt: new Date(Date.now() - 2 * 86400000) });
  await charge(s4, 100, 100000); // 60+ kun
  await charge(s5, -3, 100000); // kelajak davr: muddati kelmagan
  await charge(s6, 20, 100000); // telefon yo'q
  await charge(s7, 20, 100000);
  await pay(s7, 100000); // qarzi yo'q
  await charge(s8, 20, 100000); // 16–30 kun
  await prisma.charge.create({
    data: { centerId: S.b.center.id, studentId: sb.id, kind: 'MONTHLY', source: 'MANUAL', period: TODAY.slice(0, 7), periodStart: addDays(TODAY, -9), amount: 77000 },
  });

  // ---------------------------------------------------------------- 1. kirish huquqlari
  const probe = [
    ['GET', '/api/finance/debtors'],
    ['PATCH', '/api/finance/debtors', { studentId: s1.id, contactStatus: 'CALLED' }],
    ['GET', `/api/finance/debtors/${s1.id}`],
    ['POST', `/api/finance/debtors/${s1.id}`, { contactStatus: 'CALLED' }],
    ['POST', '/api/finance/debtors/remind', { studentIds: [s1.id], dryRun: true }],
  ];
  let allUnauth = true;
  let allTeacher = true;
  for (const [m, p, b] of probe) {
    if ((await api(null, m, p, b)).status !== 401) allUnauth = false;
    if ((await api(teacher, m, p, b)).status !== 403) allTeacher = false;
  }
  check('kirmagan foydalanuvchi: hamma endpoint 401', allUnauth);
  check("o'qituvchi: hamma endpoint 403", allTeacher);

  // ---------------------------------------------------------------- 2. ro'yxat va qarz yoshi
  const base = await counts();
  const L = await list(admin);
  check("ro'yxat 200 va eski maydonlar saqlangan (rows, count, totalDebt, groups, teachers)",
    L.status === 200 && Array.isArray(L.json.rows) && typeof L.json.count === 'number' && typeof L.json.totalDebt === 'number' && Array.isArray(L.json.groups) && Array.isArray(L.json.teachers),
    JSON.stringify(L.json).slice(0, 300));
  check("qarzdorlar soni 7 (qarzsiz o'quvchi kirmaydi)", L.json.count === 7 && !rowOf(L, s7), `count=${L.json.count}`);
  check('s1: 10 kun, 8–15 oraliq', rowOf(L, s1)?.ageDays === 10 && rowOf(L, s1)?.agingBucket === 'D8_15', String(rowOf(L, s1)?.agingBucket));
  check("s2: eng eski hisob yopilgan, qoldiq 5 kunlik (1–7), qarz 300000", rowOf(L, s2)?.ageDays === 5 && rowOf(L, s2)?.agingBucket === 'D1_7' && rowOf(L, s2)?.debt === 300000, JSON.stringify(rowOf(L, s2)));
  check("s3: eski qarz 40 kun (31–60), qoldiq 350000", rowOf(L, s3)?.ageDays === 40 && rowOf(L, s3)?.agingBucket === 'D31_60' && rowOf(L, s3)?.debt === 350000 && rowOf(L, s3)?.openingDebt === 350000, JSON.stringify(rowOf(L, s3)));
  check('s4: 100 kun — 60 kundan ortiq', rowOf(L, s4)?.ageDays === 100 && rowOf(L, s4)?.agingBucket === 'D60P');
  check('s5: kelajak davr — muddati kelmagan (0 kun)', rowOf(L, s5)?.ageDays === 0 && rowOf(L, s5)?.agingBucket === 'CURRENT');
  check('s8: 20 kun — 16–30 oraliq', rowOf(L, s8)?.agingBucket === 'D16_30');
  const ages = L.json.rows.map((r) => r.ageDays);
  check("tartib: eng eski qarz yuqorida", ages.every((v, i) => i === 0 || ages[i - 1] >= v), JSON.stringify(ages));
  const agMap = Object.fromEntries((L.json.aging ?? []).map((a) => [a.key, a]));
  check('qarz yoshi hisoboti: 6 oraliq', (L.json.aging ?? []).length === 6 && ['CURRENT', 'D1_7', 'D8_15', 'D16_30', 'D31_60', 'D60P'].every((k) => agMap[k]));
  check("oraliq yig'indilari: 1–7=300000, 8–15=300000, 16–30=200000 (s6+s8), 31–60=350000, 60+=100000, kelmagan=100000",
    agMap.D1_7.amount === 300000 && agMap.D8_15.amount === 300000 && agMap.D16_30.amount === 200000 && agMap.D31_60.amount === 350000 && agMap.D60P.amount === 100000 && agMap.CURRENT.amount === 100000,
    JSON.stringify(L.json.aging));
  check("oraliqlar yig'indisi = jami qarz", (L.json.aging ?? []).reduce((s, a) => s + a.amount, 0) === L.json.totalDebt, `${L.json.totalDebt}`);
  check("o'quvchilar soni oraliqlarda to'g'ri (16–30: 2 ta)", agMap.D16_30.students === 2);

  // ---------------------------------------------------------------- 3. filtrlar
  const fb = await list(admin, '?bucket=D60P');
  check('filtr bucket=D60P → faqat s4', fb.json.count === 1 && rowOf(fb, s4));
  check("bucket filtri hisobotni toraytirmaydi (hamma oraliq ko'rinadi)", (fb.json.aging ?? []).find((a) => a.key === 'D8_15')?.amount === 300000);
  check("noma'lum oraliq — 400", (await list(admin, '?bucket=XYZ')).status === 400);
  check("noma'lum holat — 400", (await list(admin, '?status=BAD')).status === 400);
  check("noma'lum followUp — 400", (await list(admin, '?followUp=x')).status === 400);
  check('qidiruv (ID) ishlaydi', (await list(admin, '?q=P6A4')).json.count === 1);

  // ---------------------------------------------------------------- 4. eski usul (PATCH) bilan mos
  const leg = await api(admin, 'PATCH', '/api/finance/debtors', { studentId: s1.id, contactStatus: 'CALLED', note: 'Qo\'ng\'iroq qilindi' });
  check("eski PATCH (holat+izoh) ishlaydi — 200", leg.status === 200 && leg.json.note?.contactStatus === 'CALLED', JSON.stringify(leg.json));
  const legRefused = await api(admin, 'PATCH', '/api/finance/debtors', { studentId: s4.id, contactStatus: 'REFUSED' });
  check("eski 'REFUSED' holati hamon qabul qilinadi", legRefused.status === 200);
  check("eski PATCH tarixga yozadi", (await prisma.debtorContact.count({ where: { centerId: cid, studentId: s1.id } })) === 1);
  check("PATCH: o'quvchisiz — 400", (await api(admin, 'PATCH', '/api/finance/debtors', { contactStatus: 'CALLED' })).status === 400);
  check("PATCH: begona markaz o'quvchisi — 404", (await api(admin, 'PATCH', '/api/finance/debtors', { studentId: sb.id, contactStatus: 'CALLED' })).status === 404);
  check("PATCH: noto'g'ri holat — 400", (await api(admin, 'PATCH', '/api/finance/debtors', { studentId: s1.id, contactStatus: 'WAT' })).status === 400);

  // ---------------------------------------------------------------- 5. bog'lanishni yozish
  const post = (student, body, user = admin) => api(user, 'POST', `/api/finance/debtors/${student.id}`, body);
  check("va'da holati sanasiz — 400", (await post(s2, { contactStatus: 'PROMISED' })).status === 400);
  check("keyingi bog'lanish o'tmishda — 400", (await post(s2, { contactStatus: 'CALLED', nextContactAt: addDays(TODAY, -1) })).status === 400);
  check("noto'g'ri kanal — 400", (await post(s2, { contactStatus: 'CALLED', channel: 'FAX' })).status === 400);
  check("'REMINDER' kanalini qo'lda yozib bo'lmaydi — 400", (await post(s2, { contactStatus: 'CALLED', channel: 'REMINDER' })).status === 400);
  check("bo'sh so'rov — 400", (await post(s2, {})).status === 400);
  check("noto'g'ri summa — 400", (await post(s2, { contactStatus: 'PROMISED', promisedDate: addDays(TODAY, 3), promisedAmount: -5 })).status === 400);
  check("begona markaz xodimi mas'ul bo'la olmaydi — 400", (await post(s2, { contactStatus: 'CALLED', responsibleId: managerB.id })).status === 400);
  check("o'qituvchi mas'ul bo'la olmaydi — 400", (await post(s2, { contactStatus: 'CALLED', responsibleId: teacher.id })).status === 400);
  check("begona markaz o'quvchisiga yozish — 404", (await post(sb, { contactStatus: 'CALLED' })).status === 404);
  const histBefore = await prisma.debtorContact.count({ where: { centerId: cid, studentId: s2.id } });
  check("rad etilgan so'rovlar tarixga yozmadi", histBefore === 0, `${histBefore}`);

  const promiseDate = addDays(TODAY, 4);
  const nextDate = addDays(TODAY, 2);
  const p1 = await post(s2, { contactStatus: 'PROMISED', channel: 'CALL', note: "4 kunda to'laydi", promisedDate: promiseDate, promisedAmount: 300000, nextContactAt: nextDate, responsibleId: manager.id });
  check("bog'lanishni yozish — 201", p1.status === 201, JSON.stringify(p1.json));
  const L2 = await list(admin);
  const r2 = rowOf(L2, s2);
  check("ro'yxatda holat, mas'ul, va'da, keyingi sana ko'rinadi",
    r2.contactStatus === 'PROMISED' && r2.responsibleName?.includes('MANAGER') && r2.promisedDate === promiseDate && r2.nextContactAt === nextDate && r2.promisedAmount === 300000 && r2.lastContactAt,
    JSON.stringify(r2));
  check("oxirgi bog'lanish vaqti qo'yildi", r2.lastContactAt && Date.now() - new Date(r2.lastContactAt).getTime() < 60000);
  check("hali muddat kelmagan: bog'lanish vaqti/ buzilgan va'da yo'q", r2.followUpDue === false && r2.brokenPromise === false);
  check("holat filtri (PROMISED) → s2", (await list(admin, '?status=PROMISED')).json.count === 1);
  check("mas'ul filtri → s2; 'NONE' → qolganlar", (await list(admin, `?responsibleId=${manager.id}`)).json.count === 1 && (await list(admin, '?responsibleId=NONE')).json.count === 6);

  // yangi yozuv eskisini o'zgartirmaydi: tarix faqat qo'shiladi
  await sleep(15);
  const p2 = await post(s2, { contactStatus: 'POSTPONED', channel: 'SMS', note: 'Kechiktirdi' });
  check("ikkinchi yozuv 201", p2.status === 201);
  const hist = await prisma.debtorContact.findMany({ where: { centerId: cid, studentId: s2.id }, orderBy: { createdAt: 'asc' } });
  check("tarix faqat qo'shiladi: 2 ta alohida qator, birinchisi o'zgarmagan", hist.length === 2 && hist[0].status === 'PROMISED' && hist[0].note === "4 kunda to'laydi" && hist[1].status === 'POSTPONED', JSON.stringify(hist.map((h) => h.status)));
  check("qarz miqdori yozuvga saqlangan (300000)", hist[0].debtAtTime === 300000 && hist[1].debtAtTime === 300000);
  const noteAfter = await prisma.debtorNote.findUnique({ where: { centerId_studentId: { centerId: cid, studentId: s2.id } } });
  check("sana yuborilmasa avvalgi va'da/keyingi sana saqlanadi, mas'ul o'zgarmaydi", noteAfter.promisedDate === promiseDate && noteAfter.nextContactAt === nextDate && noteAfter.responsibleId === manager.id && noteAfter.contactStatus === 'POSTPONED');
  const res = await post(s2, { contactStatus: 'RESOLVED', note: "To'ladi" });
  const noteRes = await prisma.debtorNote.findUnique({ where: { centerId_studentId: { centerId: cid, studentId: s2.id } } });
  check("'Hal qilindi' va'da va keyingi sanani tozalaydi", res.status === 201 && noteRes.promisedDate === null && noteRes.nextContactAt === null && noteRes.contactStatus === 'RESOLVED');
  const clearResp = await post(s2, { note: "Mas'ulni olib tashlash", responsibleId: null });
  check("mas'ulni olib tashlash (null) ishlaydi", clearResp.status === 201 && (await prisma.debtorNote.findUnique({ where: { centerId_studentId: { centerId: cid, studentId: s2.id } } })).responsibleId === null);
  const mgrPost = await post(s8, { contactStatus: 'NO_ANSWER', channel: 'CALL' }, manager);
  check("menejer bog'lanish yoza oladi", mgrPost.status === 201);

  // ---------------------------------------------------------------- 6. va'da buzilishi va keyingi bog'lanish
  await prisma.debtorNote.upsert({
    where: { centerId_studentId: { centerId: cid, studentId: s1.id } },
    update: { contactStatus: 'PROMISED', promisedDate: addDays(TODAY, -2) },
    create: { centerId: cid, studentId: s1.id, contactStatus: 'PROMISED', promisedDate: addDays(TODAY, -2) },
  });
  await prisma.debtorNote.upsert({
    where: { centerId_studentId: { centerId: cid, studentId: s3.id } },
    update: { contactStatus: 'CALLED', nextContactAt: TODAY },
    create: { centerId: cid, studentId: s3.id, contactStatus: 'CALLED', nextContactAt: TODAY },
  });
  const brk = await list(admin, '?followUp=broken');
  check("buzilgan va'da: s1 (muddat o'tgan, hali qarz)", brk.json.count === 1 && rowOf(brk, s1)?.brokenPromise === true && brk.json.brokenPromises === 1, JSON.stringify(brk.json.count));
  const due = await list(admin, '?followUp=due');
  check("bog'lanish vaqti kelgan: s3 (keyingi sana = bugun)", rowOf(due, s3)?.followUpDue === true && due.json.followUpDue >= 1);
  await prisma.debtorNote.update({ where: { centerId_studentId: { centerId: cid, studentId: s1.id } }, data: { contactStatus: 'CALLED', promisedDate: null } });
  await prisma.debtorNote.update({ where: { centerId_studentId: { centerId: cid, studentId: s3.id } }, data: { contactStatus: 'NONE', nextContactAt: null } });

  // ---------------------------------------------------------------- 7. qarzdor kartochkasi (tafsilot)
  const D3 = await api(admin, 'GET', `/api/finance/debtors/${s3.id}`);
  check("kartochka 200", D3.status === 200 && D3.json.debt === 350000, JSON.stringify(D3.json).slice(0, 200));
  check("eski qarz tafsiloti: 500000, to'langan 150000, qoldiq 350000", D3.json.opening?.length === 1 && D3.json.opening[0].amount === 500000 && D3.json.opening[0].paid === 150000 && D3.json.opening[0].unpaid === 350000 && D3.json.openingTotal === 500000 && D3.json.openingUnpaid === 350000, JSON.stringify(D3.json.opening));
  check("qisman to'lov tarixi (150000)", D3.json.payments?.length === 1 && D3.json.payments[0].amount === 150000);
  check("to'lanmagan hisob: 40 kun, 31–60 oraliq", D3.json.unpaid?.[0]?.overdueDays === 40 && D3.json.unpaid[0].bucket === 'D31_60' && D3.json.unpaid[0].unpaid === 350000);
  const D2 = await api(admin, 'GET', `/api/finance/debtors/${s2.id}`);
  check("s2 kartochka: faqat yangi hisob to'lanmagan, eski yopilgan", D2.json.unpaid?.length === 1 && D2.json.unpaid[0].unpaid === 300000 && D2.json.unpaid[0].overdueDays === 5, JSON.stringify(D2.json.unpaid));
  check("kartochkada to'liq bog'lanish tarixi (yangisi birinchi, ijrochi nomi bilan)", D2.json.contacts?.length === 4 && D2.json.contacts[0].createdAt >= D2.json.contacts[3].createdAt && D2.json.contacts.some((c) => c.actorName?.includes('ADMIN')), `${D2.json.contacts?.length}`);
  check("kartochka: begona markaz o'quvchisi — 404", (await api(admin, 'GET', `/api/finance/debtors/${sb.id}`)).status === 404);
  check("kartochka: mavjud bo'lmagan id — 404", (await api(admin, 'GET', '/api/finance/debtors/nope')).status === 404);
  check("B markaz admini A o'quvchisini ko'ra olmaydi — 404", (await api(adminB, 'GET', `/api/finance/debtors/${s1.id}`)).status === 404);

  // ---------------------------------------------------------------- 8. qisman to'lov belgisi (bog'lanishdan keyin)
  await post(s3, { contactStatus: 'PROMISED', promisedDate: addDays(TODAY, 5), note: "Qismini to'laydi" });
  await sleep(30);
  await pay(s3, 100000);
  const L3 = await list(admin);
  const r3 = rowOf(L3, s3);
  check("bog'lanishdan keyingi to'lov: qisman to'langan belgisi (100000), qarz 250000", r3.partialPaid === true && r3.paidSinceContact === 100000 && r3.debt === 250000, JSON.stringify({ p: r3.partialPaid, s: r3.paidSinceContact, d: r3.debt }));
  const D3b = await api(admin, 'GET', `/api/finance/debtors/${s3.id}`);
  check("kartochkada to'lov 'bog'lanishdan keyin' deb belgilangan", D3b.json.payments.some((p) => p.amount === 100000 && p.afterContact === true) && D3b.json.payments.some((p) => p.amount === 150000 && p.afterContact === false));
  check("holat avtomatik o'zgarmaydi (PROMISED qoladi)", r3.contactStatus === 'PROMISED');

  // ---------------------------------------------------------------- 9. imtiyoz kunlari (billingPolicy.graceDays)
  await prisma.center.update({ where: { id: cid }, data: { billingPolicy: { graceDays: 5 } } });
  const Lg = await list(admin);
  check("imtiyoz 5 kun: s1 yoshi 10 → 5 (1–7 oraliq)", rowOf(Lg, s1)?.ageDays === 5 && rowOf(Lg, s1)?.agingBucket === 'D1_7', String(rowOf(Lg, s1)?.agingBucket));
  check("imtiyoz: s2 (5 kun) muddati kelmagan", rowOf(Lg, s2)?.ageDays === 0 && rowOf(Lg, s2)?.agingBucket === 'CURRENT');
  await prisma.center.update({ where: { id: cid }, data: { billingPolicy: { graceDays: 0 } } });

  // ---------------------------------------------------------------- 10. ommaviy eslatma
  const remind = (body, user = admin) => api(user, 'POST', '/api/finance/debtors/remind', body);
  const ids = [s1.id, s2.id, s3.id, s6.id, s7.id];
  const logsBefore = await prisma.messageLog.count({ where: { centerId: cid, event: 'DEBT' } });
  check("eslatma: tanlovsiz — 400", (await remind({ studentIds: [] })).status === 400);
  check("eslatma: kanalsiz — 400", (await remind({ studentIds: ids, sms: false, telegram: false })).status === 400);
  check("eslatma: qabul qiluvchisiz — 400", (await remind({ studentIds: ids, toStudents: false, toParents: false })).status === 400);
  check("eslatma: cooldown 31 — 400", (await remind({ studentIds: ids, cooldownDays: 31 })).status === 400);
  check("eslatma: 501 ta — 400", (await remind({ studentIds: Array.from({ length: 501 }, (_, i) => `x${i}`) })).status === 400);
  check("eslatma: juda uzun matn — 400", (await remind({ studentIds: ids, text: 'a'.repeat(1500) })).status === 400);
  const dry = await remind({ studentIds: ids, dryRun: true });
  check("hisob-kitob: 4 qarzdor (s7 qarzsiz), 1 ta aloqa yo'q (s6), 3 ta xabar",
    dry.status === 200 && dry.json.dryRun === true && dry.json.debtors === 4 && dry.json.skippedNoDebt === 1 && dry.json.skippedNoContact === 1 && dry.json.messages === 3 && dry.json.sms === 3,
    JSON.stringify(dry.json));
  check("hisob-kitob hech narsa yozmaydi", (await prisma.messageLog.count({ where: { centerId: cid, event: 'DEBT' } })) === logsBefore);
  check("tasdiqsiz yuborish — 400", (await remind({ studentIds: ids })).status === 400);
  const wrong = await remind({ studentIds: ids, confirm: true, expectedCount: 99 });
  check("kutilgan son mos kelmasa — 409 va hech narsa yuborilmaydi", wrong.status === 409 && (await prisma.messageLog.count({ where: { centerId: cid, event: 'DEBT' } })) === logsBefore, JSON.stringify(wrong.json));
  const sent = await remind({ studentIds: ids, confirm: true, expectedCount: 3 });
  check("tasdiqlangan yuborish — 201, 3 ta xabar, 3 ta qarzdor", sent.status === 201 && sent.json.messages === 3 && sent.json.reminded === 3, JSON.stringify(sent.json));
  const logs = await prisma.messageLog.findMany({ where: { centerId: cid, event: 'DEBT' } });
  check("MessageLog: 3 ta DEBT yozuvi, hammasida takror kaliti, BULK", logs.length === logsBefore + 3 && logs.every((l) => l.dedupeKey && l.kind === 'BULK' && l.batchId), JSON.stringify(logs.map((l) => l.status)));
  await sleep(800);
  const logs2 = await prisma.messageLog.findMany({ where: { centerId: cid, event: 'DEBT' } });
  check("yuborish mavjud infratuzilma orqali bajarildi (sinov rejimi / yuborildi)", logs2.every((l) => ['DRY_RUN', 'SENT', 'SENDING', 'PENDING'].includes(l.status)), JSON.stringify(logs2.map((l) => l.status)));
  const rem = await prisma.debtorContact.findMany({ where: { centerId: cid, channel: 'REMINDER' } });
  check("bog'lanish tarixiga 3 ta 'eslatma' yozuvi tushdi", rem.length === 3 && rem.every((r) => r.status === null && r.debtAtTime > 0));
  const stateAfter = await prisma.debtorNote.findUnique({ where: { centerId_studentId: { centerId: cid, studentId: s1.id } } });
  check("eslatma holatni o'zgartirmaydi, lekin oxirgi bog'lanishni yangilaydi", stateAfter.contactStatus === 'CALLED' && Date.now() - stateAfter.lastContactAt.getTime() < 60000);
  const L4 = await list(admin);
  check("ro'yxatda 'oxirgi eslatma' ko'rinadi", !!rowOf(L4, s1)?.lastReminderAt && !rowOf(L4, s4)?.lastReminderAt);

  // takror himoyasi
  const dry2 = await remind({ studentIds: ids, dryRun: true });
  check("qayta hisob: 3 ta 'yaqinda yuborilgan' (3 kunlik cooldown), yangi xabar yo'q", dry2.json.skippedCooldown === 3 && dry2.json.messages === 0, JSON.stringify(dry2.json));
  const again = await remind({ studentIds: ids, confirm: true, expectedCount: 0 });
  check("qayta yuborish bloklanadi (400) va dublikat yaratilmaydi", again.status === 400 && (await prisma.messageLog.count({ where: { centerId: cid, event: 'DEBT' } })) === logsBefore + 3);
  const dry0 = await remind({ studentIds: ids, dryRun: true, cooldownDays: 0 });
  check("cooldown 0 bo'lsa ham shu kungi takror kaliti himoya qiladi (3 ta takror, 0 xabar)", dry0.json.duplicates === 3 && dry0.json.messages === 0, JSON.stringify(dry0.json));
  const force0 = await remind({ studentIds: ids, confirm: true, expectedCount: 0, cooldownDays: 0 });
  check("cooldown 0 bilan ham dublikat yaratilmaydi", force0.status === 400 && (await prisma.messageLog.count({ where: { centerId: cid, event: 'DEBT' } })) === logsBefore + 3);
  const fresh = await remind({ studentIds: [s4.id, s8.id, s1.id], dryRun: true });
  check("yangi qarzdorlar (s4, s8) uchun eslatma ochiq, s1 o'tkazib yuboriladi", fresh.json.messages === 2 && fresh.json.skippedCooldown === 1, JSON.stringify(fresh.json));
  const own = await remind({ studentIds: [s4.id, s8.id], confirm: true, expectedCount: 2, text: 'Hurmatli {student}, qarzingiz {debt} so\'m.' });
  check("maxsus matn bilan yuborish — 201", own.status === 201 && own.json.messages === 2, JSON.stringify(own.json));
  const custom = await prisma.messageLog.findFirst({ where: { centerId: cid, event: 'DEBT', studentId: s4.id } });
  check("matnda o'zgaruvchilar to'ldirilgan (ism va qarz)", !!custom && custom.text.includes('Talaba4') && /100\s?000/.test(custom.text), custom?.text);
  check("eslatma Telegram'ga: bog'lanish yo'q — xabar 0", (await remind({ studentIds: [s5.id], sms: false, telegram: true, dryRun: true })).json.messages === 0);

  // markazlararo izolyatsiya
  const cross = await remind({ studentIds: [sb.id], dryRun: true });
  check("begona markaz o'quvchisiga eslatma hisoblanmaydi (0 xabar)", cross.status === 200 && cross.json.messages === 0 && cross.json.debtors === 0, JSON.stringify(cross.json));
  const crossReal = await remind({ studentIds: [sb.id], confirm: true, expectedCount: 0 });
  check("begona o'quvchiga hech narsa yuborilmaydi", crossReal.status === 400 && (await prisma.messageLog.count({ where: { studentId: sb.id } })) === 0);
  const LB = await list(adminB);
  check("B markaz ro'yxatida faqat o'z qarzdori", LB.json.count === 1 && LB.json.rows[0].id === sb.id && LB.json.totalDebt === 77000 && LB.json.rows[0].ageDays === 9, JSON.stringify(LB.json.rows?.map((r) => r.id)));
  check("B markaz A markaz xodimini mas'ul qila olmaydi", (await api(adminB, 'POST', `/api/finance/debtors/${sb.id}`, { contactStatus: 'CALLED', responsibleId: manager.id })).status === 400);
  check("B admini A o'quvchisini o'zgartira olmaydi — 404", (await api(adminB, 'POST', `/api/finance/debtors/${s1.id}`, { contactStatus: 'CALLED' })).status === 404);

  // ---------------------------------------------------------------- 11. moliyaviy butunlik va audit
  const end = await counts();
  check("CRM amallari hisob va to'lovlarni o'zgartirmadi (faqat testning o'zi qo'shgani)", end.charges === base.charges && end.payments === base.payments + 1, JSON.stringify({ base, end }));
  await sleep(700);
  const audits = await prisma.auditLog.count({ where: { centerId: cid, section: 'debtors' } });
  check("jurnalga yozilgan (bog'lanish va eslatma)", audits >= 8, `${audits}`);
} catch (e) {
  check('skript xatosi', false, e.stack || e.message);
} finally {
  await cleanup(S);
  await prisma.$disconnect();
}

const ok = results.filter((r) => r.ok).length;
console.log(`\nNatija: ${ok}/${results.length} o'tdi`);
process.exit(ok === results.length ? 0 : 1);
