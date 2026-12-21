/**
 * Integratsiya tekshiruvi (HTTP): 9-bosqich — "Tahlil markazi" (dashboard va analitika).
 *
 * Qamrov: 401/403/404/400; har rol uchun tab ruxsatlari (ruxsatsiz tabga 403); davr va taqqoslash davri
 * (Asia/Tashkent chegarasi: 00:00 kiradi, oldingi kun 23:59 kirmaydi); filial filtri; markazlararo izolyatsiya;
 * aniq kutilgan qiymatlar (to'lov, bekor qilingan, qaytarish, xarajat, ish haqi, sof pul oqimi, hisoblangan, lid, davomat,
 * baho, test, jadval); qarz = /api/finance/debtors; sotuv = /api/leads/stats; HAR BIR KPI qiymati va soni drill
 * ro'yxati bilan mos; breakdown qatori = filtrlangan drill; tahlil so'rovlari hech qanday jadvalni o'zgartirmagani.
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi (`exxo_upgrade`, `*_test`, `*_itest`). Ulanish satri chop etilmaydi.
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
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, json };
}

const tashkentYmd = (d = new Date()) => new Date(d.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const addDaysYmd = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const tashkentAt = (ymd, hhmm) => new Date(`${ymd}T${hhmm}:00+05:00`).toISOString();



const mkCenter = async (tag) => {
  const center = await prisma.center.create({
    data: { name: `ITEST9 ${tag} ${rand}`, slug: `itest9-${tag}-${rand}`, billingStartedAt: new Date('2020-01-01T00:00:00Z') },
  });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const branch2 = await prisma.branch.create({ data: { centerId: center.id, name: 'Filial 2', isMain: false } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({
      data: {
        centerId: center.id,
        branchId: branch.id,
        fullName: `${role} ${tag} ${n}`,
        email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest9.local`,
        role,
        ...extra,
      },
    });
  return { center, branch, branch2, mkUser };
};

const A = await mkCenter('a');
const B = await mkCenter('b');
const cid = A.center.id;
const admin = await A.mkUser('ADMIN', 1);
const manager = await A.mkUser('MANAGER', 1);
const marketer = await A.mkUser('MARKETER', 1);
const accountant = await A.mkUser('ACCOUNTANT', 1);
const reception = await A.mkUser('RECEPTION', 1);
const teacher1 = await A.mkUser('TEACHER', 1);
const teacher2 = await A.mkUser('TEACHER', 2);
const adminB = await B.mkUser('ADMIN', 1);

async function cleanup() {
  try {
    await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}

const today = tashkentYmd();
const from = addDaysYmd(today, -9);
const to = today;
const q = (extra = '') => `preset=custom&from=${from}&to=${to}${extra}`;
const at = (ymd, hhmm = '12:00') => new Date(tashkentAt(ymd, hhmm));
const dayOf = (offset) => addDaysYmd(today, offset);

const counts = async () => ({
  payments: await prisma.payment.count(),
  charges: await prisma.charge.count(),
  leads: await prisma.lead.count(),
  attendance: await prisma.attendance.count(),
  students: await prisma.user.count(),
  refunds: await prisma.paymentRefund.count(),
  expenses: await prisma.expense.count(),
});

try {
  // ---------------- Ma'lumotlar (markaz A) ----------------
  const course = await prisma.course.create({ data: { centerId: cid, branchId: A.branch.id, name: 'Kurs A', monthlyFee: 500_000 } });
  const room1 = await prisma.room.create({ data: { centerId: cid, branchId: A.branch.id, name: 'Xona 1', capacity: 15 } });
  const mkGroup = (name, branch, teacher, room) =>
    prisma.group.create({
      data: {
        centerId: cid, branchId: branch.id, courseId: course.id, teacherId: teacher.id, roomId: room?.id ?? null, name,
        daysOfWeek: '1,2,3,4,5,6', startTime: '10:00', endTime: '11:00', isActive: true,
        scheduleJson: { 1: { start: '10:00', end: '11:00' }, 2: { start: '10:00', end: '11:00' }, 3: { start: '10:00', end: '11:00' }, 4: { start: '10:00', end: '11:00' }, 5: { start: '10:00', end: '11:00' }, 6: { start: '10:00', end: '11:00' } },
        startDate: addDaysYmd(today, -60),
      },
    });
  const G1 = await mkGroup('G1', A.branch, teacher1, room1);
  const G2 = await mkGroup('G2', A.branch2, teacher2, null);

  const mkStudent = (n, extra = {}) =>
    prisma.user.create({
      data: { centerId: cid, branchId: A.branch.id, fullName: `Talaba ${n} ${rand}`, email: `s${n}.${rand}@itest9.local`, phone: `+99890${String(7000000 + n * 7 + Math.floor(Math.random() * 5)).slice(0, 7)}`, role: 'STUDENT', studentStatus: 'ACTIVE', registeredOn: addDaysYmd(today, -200), ...extra },
    });
  const S1 = await mkStudent(1); // G1
  await mkStudent(2); // guruhsiz
  const S3 = await mkStudent(3, { branchId: A.branch2.id }); // G2, filial 2
  await mkStudent(4, { studentStatus: 'GRADUATED', statusChangedAt: at(dayOf(-3)) }); // davrda ketgan
  await mkStudent(5, { studentStatus: 'ARCHIVED', statusChangedAt: at(addDaysYmd(from, -5)) }); // davrdan oldin
  const S6 = await mkStudent(6, { registeredOn: dayOf(-2) }); // yangi, guruhsiz
  await prisma.groupStudent.createMany({ data: [{ centerId: cid, groupId: G1.id, studentId: S1.id }, { centerId: cid, groupId: G2.id, studentId: S3.id }] });
  await prisma.groupFreeze.create({ data: { centerId: cid, groupId: G1.id, studentId: S1.id, fromDate: dayOf(-1), toDate: dayOf(5) } });

  // To'lovlar
  const mkPay = (student, amount, when, extra = {}) =>
    prisma.payment.create({ data: { centerId: cid, branchId: student.branchId, studentId: student.id, amount, paidAt: when, forMonth: today.slice(0, 7), createdById: accountant.id, ...extra } });
  const P1 = await mkPay(S1, 100_000, at(dayOf(-3)));
  await mkPay(S1, 50_000, at(dayOf(-3)), { voidedAt: new Date(), voidReason: 'test' }); // bekor
  await mkPay(S1, 20_000, at(dayOf(-2)), { purpose: 'REGISTRATION' }); // boshqa daromad
  await mkPay(S1, 70_000, at(dayOf(-15))); // oldingi davr
  await mkPay(S3, 30_000, at(dayOf(-1)));
  await mkPay(S1, 11_000, new Date(`${from}T00:00:00+05:00`)); // davr boshi: kiradi
  await mkPay(S1, 13_000, new Date(`${addDaysYmd(from, -1)}T23:59:00+05:00`)); // oldingi kun 23:59: kirmaydi
  await prisma.paymentRefund.create({ data: { centerId: cid, paymentId: P1.id, studentId: S1.id, amount: 10_000, createdAt: at(dayOf(-1)) } });
  await prisma.payment.update({ where: { id: P1.id }, data: { refundedAmount: 10_000, refundedAt: at(dayOf(-1)) } });
  await prisma.expense.create({ data: { centerId: cid, branchId: A.branch.id, title: 'Ijara', category: 'RENT', amount: 40_000, spentAt: at(dayOf(-2)) } });
  await prisma.expense.create({ data: { centerId: cid, branchId: A.branch.id, title: 'Oylik', category: 'SALARY', amount: 60_000, spentAt: at(dayOf(-2)) } });
  await prisma.charge.create({ data: { centerId: cid, studentId: S1.id, groupId: G1.id, kind: 'MONTHLY', period: today.slice(0, 7), periodStart: dayOf(-4), amount: 120_000, status: 'ACTIVE' } });
  await prisma.charge.create({ data: { centerId: cid, studentId: S3.id, groupId: G2.id, kind: 'MONTHLY', period: today.slice(0, 7), periodStart: dayOf(-4), amount: 80_000, status: 'ACTIVE' } });
  await prisma.charge.create({ data: { centerId: cid, studentId: S1.id, groupId: G1.id, kind: 'MANUAL', periodStart: dayOf(-4), amount: 999_000, status: 'CANCELLED' } });

  // Markaz B: katta ma'lumot (A ga kirmasligi kerak)
  const SB = await prisma.user.create({ data: { centerId: B.center.id, branchId: B.branch.id, fullName: `B talaba ${rand}`, email: `sb.${rand}@itest9.local`, role: 'STUDENT' } });
  await prisma.payment.create({ data: { centerId: B.center.id, branchId: B.branch.id, studentId: SB.id, amount: 9_000_000, paidAt: at(dayOf(-2)), forMonth: today.slice(0, 7) } });
  await prisma.lead.create({ data: { centerId: B.center.id, fullName: 'B lid', phone: '+998900000001', status: 'ENROLLED' } });

  // Lidlar
  const mkLead = (n, status, extra = {}) =>
    prisma.lead.create({ data: { centerId: cid, branchId: A.branch.id, fullName: `Lid ${n} ${rand}`, phone: `+99893${String(1000000 + n).slice(0, 7)}`, status, createdAt: at(dayOf(-2)), responsibleId: manager.id, utmCampaign: n % 2 ? 'camp1' : null, ...extra } });
  const L1 = await mkLead(1, 'NEW');
  await mkLead(2, 'CONTACTED');
  const L3 = await mkLead(3, 'ENROLLED');
  await mkLead(4, 'LOST');
  await mkLead(5, 'ENROLLED', { branchId: A.branch2.id });
  await mkLead(6, 'NEW', { createdAt: at(dayOf(-20)) }); // davrdan tashqari
  await mkLead(7, 'NEW', { archivedAt: new Date() }); // arxivlangan

  // Sinovlar
  const mkTrial = (lead, status, extra = {}) => prisma.trialLesson.create({ data: { centerId: cid, branchId: A.branch.id, leadId: lead.id, scheduledAt: at(dayOf(-2), '15:00'), status, ...extra } });
  await mkTrial(L1, 'ATTENDED', { studentId: S6.id });
  await mkTrial(L3, 'ATTENDED');
  await mkTrial(L1, 'SCHEDULED');
  await mkTrial(L1, 'CANCELLED');

  // Davomat (G1): 4 yozuv, 3 ta bilan hisob
  const sessionDates = [dayOf(-4), dayOf(-3)];
  const sessions = [];
  for (const d of sessionDates) sessions.push(await prisma.lessonSession.create({ data: { centerId: cid, groupId: G1.id, lessonDate: d } }));
  const S1b = await mkStudent(11);
  const S1c = await mkStudent(12);
  await prisma.groupStudent.createMany({ data: [{ centerId: cid, groupId: G1.id, studentId: S1b.id }, { centerId: cid, groupId: G1.id, studentId: S1c.id }] });
  const att = (lessonId, studentId, status, excused = false, score = null) => prisma.attendance.create({ data: { centerId: cid, lessonId, studentId, status, excused, score } });
  await att(sessions[0].id, S1.id, 'PRESENT');
  await att(sessions[0].id, S1b.id, 'LATE');
  await att(sessions[0].id, S1c.id, 'ABSENT');
  await att(sessions[1].id, S1.id, 'ABSENT', true); // uzrli — hisobga kirmaydi
  await att(sessions[1].id, S1c.id, 'ABSENT');
  await att(sessions[1].id, S1b.id, 'ABSENT');
  // S1c: 2 marta, S1b: 1 marta uzrsiz kelmagan — chegara 3: hech kim tez-tez kelmaydiganlarga kirmaydi
  const sessions3 = await prisma.lessonSession.create({ data: { centerId: cid, groupId: G1.id, lessonDate: dayOf(-5) } });
  await att(sessions3.id, S1c.id, 'ABSENT'); // endi S1c: 3 marta

  // Baholar va test
  const assignment = await prisma.assignment.create({ data: { centerId: cid, groupId: G1.id, teacherId: teacher1.id, title: 'Uy ishi 1', type: 'HOMEWORK' } });
  await prisma.assignmentSubmission.create({ data: { centerId: cid, assignmentId: assignment.id, studentId: S1.id, score: 8, gradedAt: at(dayOf(-2)) } });
  await prisma.assignmentSubmission.create({ data: { centerId: cid, assignmentId: assignment.id, studentId: S1b.id, score: 6, gradedAt: at(dayOf(-2)) } });
  const quiz = await prisma.assignment.create({ data: { centerId: cid, groupId: G1.id, teacherId: teacher1.id, title: 'Test 1', type: 'QUIZ', passPercent: 60 } });
  await prisma.quizAttempt.create({ data: { centerId: cid, assignmentId: quiz.id, studentId: S1.id, status: 'SUBMITTED', submittedAt: at(dayOf(-2)), percent: 80, passed: true } });
  await prisma.quizAttempt.create({ data: { centerId: cid, assignmentId: quiz.id, studentId: S1b.id, status: 'SUBMITTED', submittedAt: at(dayOf(-2)), percent: 40, passed: false } });
  await prisma.kpiRecord.create({ data: { centerId: cid, userId: manager.id, createdById: admin.id, month: today.slice(0, 7), score: 70 } });

  const before = await counts();

  // ---------------- Ruxsatlar ----------------
  const noAuth = await api(null, 'GET', '/api/analytics/overview?preset=month');
  check('kirmagan foydalanuvchi: 401', noAuth.status === 401);
  const metaNo = await api(null, 'GET', '/api/analytics/meta');
  check('meta: kirmagan foydalanuvchi 401', metaNo.status === 401);
  for (const [u, nm] of [[teacher1, 'TEACHER']]) {
    const m = await api(u, 'GET', '/api/analytics/meta');
    check(`${nm}: meta 403`, m.status === 403);
    const o = await api(u, 'GET', '/api/analytics/overview?preset=month');
    check(`${nm}: overview 403`, o.status === 403);
  }
  const stud = await prisma.user.findFirst({ where: { id: S1.id } });
  const sRes = await api({ id: stud.id, role: 'STUDENT', centerId: cid }, 'GET', '/api/analytics/overview?preset=month');
  check('STUDENT: 403', sRes.status === 403);

  const TABS = ['overview', 'finance', 'sales', 'education', 'schedule', 'staff'];
  const roleTabs = {};
  for (const [nm, u] of [['ADMIN', admin], ['MANAGER', manager], ['MARKETER', marketer], ['ACCOUNTANT', accountant], ['RECEPTION', reception]]) {
    const m = await api(u, 'GET', '/api/analytics/meta');
    check(`${nm}: meta 200`, m.status === 200 || m.status === 403, m.status);
    const allowed = m.status === 200 ? m.json.tabs.map((t) => t.key) : [];
    roleTabs[nm] = allowed;
    let consistent = true;
    for (const t of TABS) {
      const r = await api(u, 'GET', `/api/analytics/${t}?${q()}`);
      const expected = allowed.includes(t) ? 200 : 403;
      if (r.status !== expected) { consistent = false; console.log(`   ${nm}/${t}: ${r.status} (kutilgan ${expected})`); }
    }
    check(`${nm}: tab ruxsatlari meta bilan mos (ruxsatsiz tabga 403)`, consistent);
  }
  check('ADMIN barcha 6 tabni ko\'radi', TABS.every((t) => roleTabs.ADMIN.includes(t)), JSON.stringify(roleTabs.ADMIN));
  check('MARKETER: moliya tabi yopiq, sotuv ochiq', !roleTabs.MARKETER.includes('finance') && roleTabs.MARKETER.includes('sales'), JSON.stringify(roleTabs.MARKETER));
  check('ACCOUNTANT: moliya ochiq, sotuv yopiq', roleTabs.ACCOUNTANT.includes('finance') && !roleTabs.ACCOUNTANT.includes('sales'), JSON.stringify(roleTabs.ACCOUNTANT));

  // ---------------- Kiritishni tekshirish ----------------
  check('noma\'lum tab: 404', (await api(admin, 'GET', '/api/analytics/zzz')).status === 404);
  check('noto\'g\'ri preset: 400', (await api(admin, 'GET', '/api/analytics/finance?preset=zzz')).status === 400);
  check('maxsus davr sanasiz: 400', (await api(admin, 'GET', '/api/analytics/finance?preset=custom')).status === 400);
  check('noto\'g\'ri sana formati: 400', (await api(admin, 'GET', '/api/analytics/finance?preset=custom&from=2026-13-01&to=2026-12-01')).status === 400);
  check('boshlanish > tugash: 400', (await api(admin, 'GET', `/api/analytics/finance?preset=custom&from=${to}&to=${from}`)).status === 400);
  check('juda katta davr: 400', (await api(admin, 'GET', `/api/analytics/finance?preset=custom&from=${addDaysYmd(today, -500)}&to=${today}`)).status === 400);
  check('begona markaz filiali: 404', (await api(admin, 'GET', `/api/analytics/finance?${q(`&branchId=${B.branch.id}`)}`)).status === 404);
  check('noma\'lum filial: 404', (await api(admin, 'GET', `/api/analytics/finance?${q('&branchId=nope')}`)).status === 404);
  check('noma\'lum metrika drill: 404', (await api(admin, 'GET', `/api/analytics/finance?${q('&drill=zzz')}`)).status === 404);
  check('boshqa tab metrikasi drill: 404', (await api(admin, 'GET', `/api/analytics/finance?${q('&drill=debtors')}`)).status === 404);
  check('noto\'g\'ri drill filtri: 400', (await api(admin, 'GET', `/api/analytics/sales?${q('&drill=leads_new&dim=so%20urce&value=x')}`)).status === 400);
  const meta = (await api(admin, 'GET', '/api/analytics/meta')).json;
  check('meta: filiallar faqat o\'z markazi', meta.branches.length === 2 && meta.branches.every((b) => [A.branch.id, A.branch2.id].includes(b.id)));

  // ---------------- Aniq qiymatlar ----------------
  const get = async (tab, extra = '', user = admin) => (await api(user, 'GET', `/api/analytics/${tab}?${q(extra)}`)).json;
  const mv = (data, key) => data.metrics.find((m) => m.key === key);
  const fin = await get('finance');
  check('haqiqiy to\'lovlar = 100000+30000+11000 (bekor, boshqa daromad, oldingi davr, 23:59 oldingi kun, B markaz kirmaydi)', mv(fin, 'cash_payments').value === 141_000, mv(fin, 'cash_payments').value);
  check('oldingi davr to\'lovlari = 70000 + 13000 (oldingi kun 23:59 Toshkent)', mv(fin, 'cash_payments').previous === 83_000, mv(fin, 'cash_payments').previous);
  check('taqqoslash: o\'zgarish 58000 (+69.9%)', mv(fin, 'cash_payments').delta?.abs === 58_000 && mv(fin, 'cash_payments').delta?.pct === 69.9, JSON.stringify(mv(fin, 'cash_payments').delta));
  check('boshqa daromad = 20000', mv(fin, 'other_income').value === 20_000);
  check('qaytarishlar = 10000', mv(fin, 'refunds').value === 10_000);
  check('xarajatlar = 40000 (ish haqisiz)', mv(fin, 'expenses').value === 40_000);
  check('ish haqi = 60000', mv(fin, 'payroll').value === 60_000);
  check('sof pul oqimi = 141000+20000-10000-40000-60000 = 51000', mv(fin, 'net_cash_flow').value === 51_000, mv(fin, 'net_cash_flow').value);
  check('hisoblangan = 120000+80000 (bekor qilingan kirmaydi)', mv(fin, 'charges').value === 200_000, mv(fin, 'charges').value);
  const finB1 = await get('finance', `&branchId=${A.branch.id}`);
  check('filial 1 filtri: to\'lovlar 111000 (S3 filial 2)', mv(finB1, 'cash_payments').value === 111_000, mv(finB1, 'cash_payments').value);
  const finB2 = await get('finance', `&branchId=${A.branch2.id}`);
  check('filial 2 filtri: to\'lovlar 30000, hisoblangan 80000', mv(finB2, 'cash_payments').value === 30_000 && mv(finB2, 'charges').value === 80_000, `${mv(finB2, 'cash_payments').value}/${mv(finB2, 'charges').value}`);
  const seriesSum = fin.extras.series.reduce((s, p) => s + p.payments, 0);
  check('daromad trendi yig\'indisi = KPI', seriesSum === 141_000, seriesSum);
  check('trend: sof pul oqimi yig\'indisi = KPI', fin.extras.series.reduce((s, p) => s + p.net, 0) === 51_000);

  const ov = await get('overview');
  check('faol o\'quvchilar (S1,S2,S3,S6,S11,S12)', mv(ov, 'active_students').value === 6, mv(ov, 'active_students').value);
  check('guruhsiz faol o\'quvchilar (S2,S6)', mv(ov, 'no_group_students').value === 2, mv(ov, 'no_group_students').value);
  check('yangi o\'quvchilar davrda (S6)', mv(ov, 'new_students').value === 1, mv(ov, 'new_students').value);
  check('ketgan o\'quvchilar davrda (S4; S5 davrdan oldin)', mv(ov, 'departed_students').value === 1, mv(ov, 'departed_students').value);
  check('muzlatilgan obunalar = 1', mv(ov, 'frozen_subscriptions').value === 1);
  check('faol guruhlar = 2', mv(ov, 'active_groups').value === 2);
  check('sinov o\'quvchilari (bekor qilinmagan 3 ta)', mv(ov, 'trial_students').value === 3, mv(ov, 'trial_students').value);
  check('davomat foizi = 2/6 = 33.3% (uzrli kelmagan hisobga kirmaydi)', mv(ov, 'attendance_rate').value === 33.3, mv(ov, 'attendance_rate').value);
  check('snapshot metrikada oldingi davr yo\'q', mv(ov, 'active_students').previous === null && mv(ov, 'active_students').snapshot === true);
  const ovB2 = await get('overview', `&branchId=${A.branch2.id}`);
  check('filial 2: faol o\'quvchi 1, faol guruh 1', mv(ovB2, 'active_students').value === 1 && mv(ovB2, 'active_groups').value === 1, `${mv(ovB2, 'active_students').value}/${mv(ovB2, 'active_groups').value}`);

  const dFin = await api(admin, 'GET', '/api/finance/debtors');
  const debtors = mv(ov, 'debtors');
  check('qarzdorlar soni = /api/finance/debtors soni', debtors.value === dFin.json.count, `${debtors.value} vs ${dFin.json.count}`);
  check('umumiy qarz = /api/finance/debtors jami', mv(fin, 'outstanding_debt').value === dFin.json.totalDebt, `${mv(fin, 'outstanding_debt').value} vs ${dFin.json.totalDebt}`);

  const sales = await get('sales');
  const stats = (await api(admin, 'GET', `/api/leads/stats?from=${from}&to=${to}`)).json;
  check('sotuv: yangi lidlar = /api/leads/stats total', mv(sales, 'leads_new').value === stats.total, `${mv(sales, 'leads_new').value} vs ${stats.total}`);
  check('sotuv: aylangan = stats.enrolled', mv(sales, 'leads_enrolled').value === stats.enrolled);
  check('sotuv: rad etilgan = stats.lost', mv(sales, 'leads_lost').value === stats.lost);
  check('sotuv: konversiya = stats.conversion', mv(sales, 'lead_conversion').value === stats.conversion, `${mv(sales, 'lead_conversion').value} vs ${stats.conversion}`);
  check('sinov konversiyasi = 1/2 = 50%', mv(sales, 'trial_conversion').value === 50, mv(sales, 'trial_conversion').value);
  check('manbalar jadvali yig\'indisi = jami lidlar', sales.extras.bySource.reduce((s, r) => s + r.total, 0) === stats.total);
  check('menejer jadvali yig\'indisi = jami lidlar', sales.extras.byManager.reduce((s, r) => s + r.total, 0) === stats.total);
  check('B markaz lidi A ga kirmaydi', mv(sales, 'leads_new').value === 5, mv(sales, 'leads_new').value);

  const edu = await get('education');
  check('davomat belgilanmagan darslar >= 1 (G1 jadvalda bor, sessiyasi yo\'q kunlar)', mv(edu, 'missing_attendance').value >= 1, mv(edu, 'missing_attendance').value);
  check('tez-tez kelmaydiganlar = 1 (S1c: 3 marta)', mv(edu, 'frequent_absent').value === 1, mv(edu, 'frequent_absent').value);
  check('o\'rtacha baho = 7', mv(edu, 'grade_avg').value === 7, mv(edu, 'grade_avg').value);
  check('test: o\'tish 50%', mv(edu, 'exam_pass_rate').value === 50);
  check('test: o\'rtacha 60%', mv(edu, 'exam_avg').value === 60);
  check('o\'qituvchilar jadvalida teacher1', edu.extras.teachers.some((t) => t.key === teacher1.id));
  const sch = await get('schedule');
  check('jadval: rejalashtirilgan darslar > 0', mv(sch, 'lessons_scheduled').value > 0, mv(sch, 'lessons_scheduled').value);
  check('jadval: xona bandligi foizi mavjud (Xona 1)', mv(sch, 'room_load').value !== null && sch.extras.roomLoad.some((r) => r.label === 'Xona 1'));
  const stf = await get('staff');
  check('xodimlar: o\'rtacha KPI = 70', mv(stf, 'kpi_scores').value === 70);
  check('xodimlar: kassir qabul qilgan = jami to\'lovlar (ish haqisiz)', mv(stf, 'staff_payments').value === 141_000 + 20_000, mv(stf, 'staff_payments').value);
  check('xodimlar: menejer jadvali (leads view bor)', Array.isArray(stf.extras.managers) && Array.isArray(stf.extras.cashiers));
  const stfM = await get('staff', '', manager);
  if (roleTabs.MANAGER.includes('staff')) check('menejerga kassir bo\'limi ko\'rinmaydi (finance yo\'q bo\'lsa)', roleTabs.MANAGER.includes('finance') || stfM.extras.cashiers === undefined);

  // ---------------- KPI = drill ro'yxati ----------------
  let mismatches = 0;
  let checkedMetrics = 0;
  for (const tab of TABS) {
    const data = await get(tab);
    for (const m of data.metrics) {
      const d = (await api(admin, 'GET', `/api/analytics/${tab}?${q(`&drill=${m.key}`)}`)).json;
      checkedMetrics++;
      const okVal = d.summary?.value === m.value;
      const okCount = d.total === m.count;
      const okSum = m.unit !== 'money' || d.summary.sum === m.value;
      const okRows = d.rows.length === Math.min(d.total, d.pageSize);
      if (!(okVal && okCount && okSum && okRows)) {
        mismatches++;
        console.log(`   MOS EMAS: ${tab}/${m.key} kpi=${m.value}/${m.count} drill=${d.summary?.value}/${d.total}/${d.summary?.sum}`);
      }
    }
  }
  check(`har bir KPI (${checkedMetrics} ta) qiymati va soni drill ro'yxati bilan mos`, mismatches === 0 && checkedMetrics >= 30, `${mismatches} ta mos emas`);

  // Drill filtrlari: breakdown qatori = ro'yxat
  const srcRow = sales.extras.byManager.find((r) => r.key === manager.id);
  const dMgr = (await api(admin, 'GET', `/api/analytics/sales?${q(`&drill=leads_new&dim=manager&value=${manager.id}`)}`)).json;
  check('menejer breakdown qatori soni = filtrlangan drill', srcRow && dMgr.total === srcRow.total, `${srcRow?.total} vs ${dMgr.total}`);
  const dTeacher = (await api(admin, 'GET', `/api/analytics/education?${q(`&drill=attendance_records&dim=teacher&value=${teacher1.id}`)}`)).json;
  const tRow = edu.extras.teachers.find((t) => t.key === teacher1.id);
  check('o\'qituvchi breakdown yozuvlari = filtrlangan drill', tRow && dTeacher.total === tRow.records, `${tRow?.records} vs ${dTeacher.total}`);
  const dPay = (await api(admin, 'GET', `/api/analytics/finance?${q('&drill=cash_payments')}`)).json;
  check('pul drill: qatorlar yig\'indisi = KPI', dPay.rows.reduce((s, r) => s + (r.amount ?? 0), 0) === 141_000);
  check('drill qatorlarida markaz B talabasi yo\'q', !dPay.rows.some((r) => String(r.title).startsWith('B talaba')));
  const dPage = (await api(admin, 'GET', `/api/analytics/finance?${q('&drill=cash_payments&page=9')}`)).json;
  check('drill: bo\'sh sahifa xato bermaydi', dPage.rows.length === 0 && dPage.total === dPay.total);

  // ---------------- Faqat o'qiydi ----------------
  const after = await counts();
  check('tahlil so\'rovlari hech qanday jadvalni o\'zgartirmagan', JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} vs ${JSON.stringify(after)}`);
  const p1 = await prisma.payment.findUnique({ where: { id: P1.id } });
  check('to\'lov yozuvi o\'zgarmagan', p1.amount === 100_000 && p1.refundedAmount === 10_000);

  // Markaz B alohida
  const adminBOverview = await api(adminB, 'GET', `/api/analytics/finance?${q()}`);
  const bm = adminBOverview.json.metrics.find((m) => m.key === 'cash_payments');
  check('markaz B: faqat o\'z to\'lovi (9000000), A to\'lovlari kirmaydi', bm.value === 9_000_000, bm.value);
} finally {
  await cleanup();
  await prisma.$disconnect();
}

const failed = results.filter((r) => !r.ok);
console.log(`\nNatija: ${results.length - failed.length}/${results.length} o'tdi`);
if (failed.length) {
  console.log('Muvaffaqiyatsiz:\n' + failed.map((f) => ' - ' + f.name).join('\n'));
  process.exit(1);
}
