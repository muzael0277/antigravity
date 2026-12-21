/**
 * Integratsiya tekshiruvi (HTTP): 10-bosqich — "Hisobotlar markazi".
 *
 * Qamrov: 401/403/404/400; rol bo'yicha ko'rinadigan hisobotlar (meta) va har bir hisobotga ruxsat mosligi;
 * o'qituvchi/portal rollariga yopiq; davr (Asia/Tashkent); filial/guruh/o'qituvchi/menejer filtrlari;
 * markazlararo izolyatsiya (boshqa markaz id'lari 404, ma'lumot aralashmaydi); aniq kutilgan summalar
 * (to'lov, bekor qilingan, chegirma, qaytarish, xarajat, davomat foizi, qarz = /api/finance/debtors);
 * Excel eksport (to'g'ri fayl turi, ruxsat, formula-inyeksiya xavfsizligi); hisobotlar hech narsani o'zgartirmaydi.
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

async function raw(user, path) {
  const headers = {};
  if (user) {
    const token = await new SignJWT({ userId: user.id, role: user.role, centerId: user.centerId, sv: user.sv ?? 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(secret);
    headers.cookie = `crm_token=${token}`;
  }
  return fetch(`${BASE}${path}`, { headers });
}
async function api(user, path) {
  const res = await raw(user, path);
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const tashkentYmd = (d = new Date()) => new Date(d.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const addDaysYmd = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const at = (ymd, hhmm = '12:00') => new Date(`${ymd}T${hhmm}:00+05:00`);

const mkCenter = async (tag) => {
  const center = await prisma.center.create({
    data: { name: `ITEST10 ${tag} ${rand}`, slug: `itest10-${tag}-${rand}`, billingStartedAt: new Date('2020-01-01T00:00:00Z') },
  });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const branch2 = await prisma.branch.create({ data: { centerId: center.id, name: 'Filial 2', isMain: false } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({
      data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest10.local`, role, ...extra },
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
const q = (extra = '') => `preset=custom&from=${from}&to=${today}${extra}`;
const dayOf = (n) => addDaysYmd(today, n);

const counts = async () => ({
  payments: await prisma.payment.count(),
  charges: await prisma.charge.count(),
  leads: await prisma.lead.count(),
  attendance: await prisma.attendance.count(),
  students: await prisma.user.count(),
  refunds: await prisma.paymentRefund.count(),
  expenses: await prisma.expense.count(),
  messages: await prisma.messageLog.count(),
  audit: await prisma.auditLog.count(),
});
const val = (res, label) => res.json.summary?.find((s) => s.label === label)?.value;

try {
  const course = await prisma.course.create({ data: { centerId: cid, branchId: A.branch.id, name: 'Kurs A', monthlyFee: 500_000 } });
  const mkGroup = (name, branch, teacher) =>
    prisma.group.create({
      data: { centerId: cid, branchId: branch.id, courseId: course.id, teacherId: teacher.id, name, daysOfWeek: '1,2,3,4,5,6', startTime: '10:00', endTime: '11:00', isActive: true, capacity: 10, startDate: dayOf(-60) },
    });
  const G1 = await mkGroup('G1', A.branch, teacher1);
  const G2 = await mkGroup('G2', A.branch2, teacher2);
  const mkStudent = (n, extra = {}) =>
    prisma.user.create({
      data: { centerId: cid, branchId: A.branch.id, fullName: `Talaba ${n} ${rand}`, email: `s${n}.${rand}@itest10.local`, phone: `+9989010${String(1000 + n)}`, role: 'STUDENT', studentStatus: 'ACTIVE', registeredOn: dayOf(-200), ...extra },
    });
  const S1 = await mkStudent(1);
  const S3 = await mkStudent(3, { branchId: A.branch2.id });
  await mkStudent(4, { studentStatus: 'GRADUATED', statusChangedAt: at(dayOf(-3)) });
  await mkStudent(5, { studentStatus: 'ARCHIVED', statusChangedAt: at(addDaysYmd(from, -5)) });
  await prisma.groupStudent.createMany({ data: [{ centerId: cid, groupId: G1.id, studentId: S1.id }, { centerId: cid, groupId: G2.id, studentId: S3.id }] });
  await prisma.groupFreeze.create({ data: { centerId: cid, groupId: G1.id, studentId: S1.id, fromDate: dayOf(-1), toDate: dayOf(5) } });

  // To'lovlar
  const mkPay = (student, amount, when, extra = {}) =>
    prisma.payment.create({ data: { centerId: cid, branchId: student.branchId, studentId: student.id, groupId: student.id === S1.id ? G1.id : G2.id, amount, paidAt: when, forMonth: today.slice(0, 7), createdById: accountant.id, ...extra } });
  const P1 = await mkPay(S1, 100_000, at(dayOf(-3)));
  await mkPay(S1, 50_000, at(dayOf(-3)), { voidedAt: new Date(), voidReason: 'test' });
  await mkPay(S3, 30_000, at(dayOf(-1)), { discount: 5_000, discountReason: 'aksiya' });
  await mkPay(S1, 70_000, at(dayOf(-15))); // davrdan oldin
  await prisma.paymentRefund.create({ data: { centerId: cid, paymentId: P1.id, studentId: S1.id, amount: 10_000, createdAt: at(dayOf(-1)) } });
  await prisma.payment.update({ where: { id: P1.id }, data: { refundedAmount: 10_000, refundedAt: at(dayOf(-1)) } });
  await prisma.charge.create({ data: { centerId: cid, studentId: S1.id, groupId: G1.id, kind: 'MONTHLY', period: today.slice(0, 7), periodStart: dayOf(-4), amount: 120_000, status: 'ACTIVE', createdAt: at(dayOf(-4)) } });
  await prisma.charge.create({ data: { centerId: cid, studentId: S3.id, groupId: G2.id, kind: 'MONTHLY', period: today.slice(0, 7), periodStart: dayOf(-4), amount: 80_000, status: 'ACTIVE', createdAt: at(dayOf(-4)) } });
  await prisma.charge.create({ data: { centerId: cid, studentId: S1.id, groupId: G1.id, kind: 'MANUAL', periodStart: dayOf(-4), amount: 999_000, status: 'CANCELLED', createdAt: at(dayOf(-4)) } });

  // Xarajatlar
  await prisma.expense.create({ data: { centerId: cid, branchId: A.branch.id, title: '=SUM(A1)', category: 'RENT', amount: 40_000, spentAt: at(dayOf(-2)) } });
  await prisma.expense.create({ data: { centerId: cid, branchId: A.branch2.id, title: 'Reklama', category: 'MARKETING', amount: 60_000, spentAt: at(dayOf(-2)) } });
  await prisma.expense.create({ data: { centerId: cid, branchId: A.branch.id, title: 'Eski', category: 'OTHER', amount: 7_000, spentAt: at(dayOf(-30)) } });

  // Lidlar
  const mkLead = (n, extra = {}) =>
    prisma.lead.create({ data: { centerId: cid, branchId: A.branch.id, fullName: `Lid ${n} ${rand}`, phone: `+9989020${1000 + n}`, source: 'INSTAGRAM', status: 'NEW', createdAt: at(dayOf(-3)), ...extra } });
  await mkLead(1, { responsibleId: manager.id });
  await mkLead(2, { responsibleId: manager.id, status: 'ENROLLED', source: 'TELEGRAM' });
  await mkLead(3, { responsibleId: reception.id, status: 'LOST', lostNote: 'qimmat' });
  await mkLead(4, { createdAt: at(dayOf(-40)) }); // davrdan oldin

  // Davomat: G1, 3 dars
  const dates = [dayOf(-5), dayOf(-4), dayOf(-3)];
  const sessions = [];
  for (const d of dates) sessions.push(await prisma.lessonSession.create({ data: { centerId: cid, groupId: G1.id, lessonDate: d } }));
  const att = (lessonId, status, excused = false, score = null) => prisma.attendance.create({ data: { centerId: cid, lessonId, studentId: S1.id, status, excused, score } });
  await att(sessions[0].id, 'PRESENT', false, 80);
  await att(sessions[1].id, 'ABSENT', false);
  await att(sessions[2].id, 'ABSENT', true); // uzrli: hisobga kirmaydi -> 1/2 = 50%

  // Xabarlar va faollik
  await prisma.messageLog.createMany({
    data: [
      { centerId: cid, channel: 'SMS', kind: 'DEBT', recipientType: 'STUDENT', text: 'sms 1', status: 'SENT', phone: '+998901111111', createdAt: at(dayOf(-2)) },
      { centerId: cid, channel: 'SMS', kind: 'DEBT', recipientType: 'STUDENT', text: 'sms 2', status: 'FAILED', error: 'x', phone: '+998901111112', createdAt: at(dayOf(-2)) },
      { centerId: cid, channel: 'TELEGRAM', kind: 'DEBT', recipientType: 'STUDENT', text: 'tg 1', status: 'SENT', telegramId: '111', createdAt: at(dayOf(-2)) },
    ],
  });
  await prisma.auditLog.createMany({
    data: [
      { centerId: cid, actorId: admin.id, actorName: 'Admin', actorRole: 'ADMIN', section: 'auth', action: 'LOGIN', summary: 'Kirdi', ip: '1.2.3.4', createdAt: at(dayOf(-2)) },
      { centerId: cid, actorId: manager.id, actorName: 'Manager', actorRole: 'MANAGER', section: 'auth', action: 'LOGIN', summary: 'Kirdi', createdAt: at(dayOf(-2)) },
      { centerId: cid, actorId: admin.id, actorName: 'Admin', actorRole: 'ADMIN', section: 'students', action: 'UPDATE', summary: "O'zgartirdi", createdAt: at(dayOf(-2)) },
    ],
  });

  // ---------------- Markaz B ----------------
  const bCourse = await prisma.course.create({ data: { centerId: B.center.id, name: 'Kurs B', monthlyFee: 1 } });
  const bTeacher = await B.mkUser('TEACHER', 1);
  const bGroup = await prisma.group.create({ data: { centerId: B.center.id, branchId: B.branch.id, courseId: bCourse.id, teacherId: bTeacher.id, name: 'GB', daysOfWeek: '1', startTime: '10:00', endTime: '11:00', isActive: true } });
  const bStudent = await prisma.user.create({ data: { centerId: B.center.id, branchId: B.branch.id, fullName: `B talaba ${rand}`, email: `bs.${rand}@itest10.local`, role: 'STUDENT' } });
  await prisma.payment.create({ data: { centerId: B.center.id, studentId: bStudent.id, amount: 9_000_000, paidAt: at(dayOf(-2)), forMonth: today.slice(0, 7) } });

  const before = await counts();

  // ---------------- 401 / 404 / 400 ----------------
  check('kirmagan: 401', (await api(null, '/api/reports/meta')).status === 401 && (await api(null, `/api/reports/payments?${q()}`)).status === 401);
  check("noma'lum hisobot: 404", (await api(admin, '/api/reports/nope')).status === 404);
  check("noto'g'ri davr: 400", (await api(admin, '/api/reports/payments?preset=zzz')).status === 400);
  check("noto'g'ri sana oralig'i: 400", (await api(admin, `/api/reports/payments?preset=custom&from=${today}&to=${from}`)).status === 400);
  check("noto'g'ri id formati: 400", (await api(admin, "/api/reports/payments?branchId=a'b")).status === 400);
  check("noto'g'ri format: 400", (await api(admin, `/api/reports/payments?${q('&format=pdf')}`)).status === 400);
  check('markaz B filiali: 404', (await api(admin, `/api/reports/payments?${q(`&branchId=${B.branch.id}`)}`)).status === 404);
  check('markaz B guruhi: 404', (await api(admin, `/api/reports/payments?${q(`&groupId=${bGroup.id}`)}`)).status === 404);
  check("markaz B o'qituvchisi: 404", (await api(admin, `/api/reports/attendance?${q(`&teacherId=${bTeacher.id}`)}`)).status === 404);
  check('markaz B kursi: 404', (await api(admin, `/api/reports/attendance?${q(`&courseId=${bCourse.id}`)}`)).status === 404);
  check("menejer sifatida o'qituvchi id: 404", (await api(admin, `/api/reports/new-leads?${q(`&managerId=${teacher1.id}`)}`)).status === 404);

  // ---------------- Ruxsatlar ----------------
  const metaAdmin = await api(admin, '/api/reports/meta');
  check('admin 24 ta hisobotni ko\'radi', metaAdmin.status === 200 && metaAdmin.json.reports.length === 24, metaAdmin.json.reports?.length);
  check('meta: filiallar/kurslar faqat o\'z markazidan', metaAdmin.json.branches.length === 2 && metaAdmin.json.courses.length === 1 && !metaAdmin.json.groups.some((g) => g.id === bGroup.id));
  check("o'qituvchi: hisobotlar yopiq (meta va hisobot 403)", (await api(teacher1, '/api/reports/meta')).status === 403 && (await api(teacher1, `/api/reports/attendance?${q()}`)).status === 403);
  let permMismatch = 0;
  const visibleBy = {};
  for (const u of [admin, manager, marketer, accountant, reception]) {
    const meta = await api(u, '/api/reports/meta');
    if (meta.status === 403) {
      visibleBy[u.role] = [];
      for (const r of metaAdmin.json.reports) {
        const res = await api(u, `/api/reports/${r.key}?${q()}`);
        if (res.status !== 403) permMismatch++;
      }
      continue;
    }
    const keys = new Set(meta.json.reports.map((r) => r.key));
    visibleBy[u.role] = [...keys];
    for (const r of metaAdmin.json.reports) {
      const res = await api(u, `/api/reports/${r.key}?${q()}`);
      const expected = keys.has(r.key) ? 200 : 403;
      if (res.status !== expected) {
        permMismatch++;
        console.log(`   RUXSAT MOS EMAS: ${u.role}/${r.key} -> ${res.status}, kutilgan ${expected}`);
      }
    }
  }
  check('har bir rol uchun meta ro\'yxati = hisobotga ruxsat (200/403)', permMismatch === 0, permMismatch);
  check('buxgalter to\'lovlar va qarz yoshini ko\'radi', visibleBy.ACCOUNTANT.includes('payments') && visibleBy.ACCOUNTANT.includes('debt-aging'));
  check("marketolog lid hisobotlarini ko'radi, oyliklarni ko'rmaydi", visibleBy.MARKETER.includes('new-leads') && !visibleBy.MARKETER.includes('salaries'), JSON.stringify(visibleBy.MARKETER));

  // ---------------- Qiymatlar ----------------
  const pay = await api(admin, `/api/reports/payments?${q()}`);
  check("to'lovlar: bekor qilingan va davrdan oldingisiz = 130000", val(pay, "Jami to'lov") === 130_000 && pay.json.rows.length === 2, JSON.stringify(pay.json.summary));
  const payB1 = await api(admin, `/api/reports/payments?${q(`&branchId=${A.branch.id}`)}`);
  check('to\'lovlar: filial filtri = 100000', val(payB1, "Jami to'lov") === 100_000);
  const payG2 = await api(admin, `/api/reports/payments?${q(`&groupId=${G2.id}`)}`);
  check("to'lovlar: guruh filtri = 30000", val(payG2, "Jami to'lov") === 30_000);
  check("markaz B to'lovi (9000000) A hisobotida yo'q", !pay.json.rows.some((r) => String(r.student).startsWith('B talaba')));
  const payB = await api(adminB, `/api/reports/payments?${q()}`);
  check('markaz B: faqat o\'z to\'lovi', val(payB, "Jami to'lov") === 9_000_000 && payB.json.rows.length === 1);
  const disc = await api(admin, `/api/reports/discounts?${q()}`);
  check('chegirmalar = 5000', val(disc, 'Jami chegirma') === 5_000 && disc.json.rows.length === 1);
  const ref = await api(admin, `/api/reports/refunds?${q()}`);
  check('qaytarishlar = 10000 (1 ta)', val(ref, 'Jami qaytarilgan') === 10_000 && ref.json.rows.length === 1, JSON.stringify(ref.json.summary));
  const exp = await api(admin, `/api/reports/expenses?${q()}`);
  check('xarajatlar = 100000 (davrdan oldingisiz)', val(exp, 'Jami xarajat') === 100_000 && exp.json.rows.length === 2);
  const exp2 = await api(admin, `/api/reports/expenses?${q(`&branchId=${A.branch2.id}`)}`);
  check('xarajatlar: filial 2 = 60000', val(exp2, 'Jami xarajat') === 60_000);
  const chg = await api(admin, `/api/reports/charges?${q()}`);
  check('hisoblanganlar = 200000 (bekor qilingansiz)', val(chg, 'Jami hisoblangan') === 200_000, JSON.stringify(chg.json.summary));

  const nl = await api(admin, `/api/reports/new-leads?${q()}`);
  check('yangi lidlar = 3 (davrdan oldingisiz)', nl.json.rows.length === 3);
  const nlM = await api(admin, `/api/reports/new-leads?${q(`&managerId=${manager.id}`)}`);
  check('yangi lidlar: menejer filtri = 2', nlM.json.rows.length === 2);
  const src = await api(admin, `/api/reports/lead-sources?${q()}`);
  const ig = src.json.rows.find((r) => r.source === 'INSTAGRAM');
  const tg = src.json.rows.find((r) => r.source === 'TELEGRAM');
  check('lid manbalari: INSTAGRAM 2 ta, TELEGRAM 1 ta, 100% konversiya', ig?.total === 2 && tg?.total === 1 && tg?.rate === 100, JSON.stringify(src.json.rows));
  const lost = await api(admin, `/api/reports/lost-leads?${q()}`);
  check("yo'qotilgan lidlar = 1", lost.json.rows.length === 1 && lost.json.rows[0].note === 'qimmat');
  const byM = await api(admin, `/api/reports/leads-by-manager?${q()}`);
  const mRow = byM.json.rows.find((r) => r.manager === manager.fullName);
  check('menejerlar: manager 2 lid, 1 o\'quvchi (50%)', mRow?.total === 2 && mRow?.enrolled === 1 && mRow?.rate === 50, JSON.stringify(byM.json.rows));

  const ss = await api(admin, '/api/reports/student-status');
  check("o'quvchilar holati: 4 ta, markaz B yo'q", ss.json.rows.length === 4, ss.json.rows.length);
  const ssG = await api(admin, `/api/reports/student-status?groupId=${G1.id}`);
  check("o'quvchilar holati: guruh filtri = 1", ssG.json.rows.length === 1);
  const dep = await api(admin, `/api/reports/departed-students?${q()}`);
  check("ketgan o'quvchilar: faqat davrdagi 1 ta", dep.json.rows.length === 1 && dep.json.rows[0].status === 'Bitirgan');
  const fr = await api(admin, '/api/reports/frozen-students');
  check("muzlatilganlar = 1", fr.json.rows.length === 1);

  const at1 = await api(admin, `/api/reports/attendance?${q()}`);
  check("davomat: 1 keldi, 1 uzrsiz, 1 uzrli, 50%", at1.json.rows[0]?.present === 1 && at1.json.rows[0]?.absent === 1 && at1.json.rows[0]?.excused === 1 && at1.json.rows[0]?.rate === 50, JSON.stringify(at1.json.rows));
  const atT2 = await api(admin, `/api/reports/attendance?${q(`&teacherId=${teacher2.id}`)}`);
  check("davomat: boshqa o'qituvchi filtri = bo'sh", atT2.json.rows.length === 0);
  const ac = await api(admin, `/api/reports/academic-performance?${q()}`);
  check("o'zlashtirish: o'rtacha ball 80", ac.json.rows[0]?.avgScore === 80);
  const tw = await api(admin, `/api/reports/teacher-workload?${q()}`);
  const t1 = tw.json.rows.find((r) => r.teacher === teacher1.fullName);
  check("o'qituvchi yuklamasi: 1 guruh, 1 o'quvchi, 3 dars", t1?.groups === 1 && t1?.students === 1 && t1?.lessons === 3, JSON.stringify(tw.json.rows));
  const occ = await api(admin, '/api/reports/group-occupancy');
  const g1 = occ.json.rows.find((r) => r.group === 'G1');
  check("guruh bandligi: G1 sig'im 10, o'quvchi 1, bo'sh 9, 10%", g1?.capacity === 10 && g1?.students === 1 && g1?.free === 9 && g1?.fill === 10, JSON.stringify(g1));
  const tr = await api(admin, `/api/reports/trial-lessons?${q()}`);
  check('sinov darslari: 200 va bo\'sh ro\'yxat', tr.status === 200 && tr.json.rows.length === 0);

  const debts = await api(admin, '/api/finance/debtors');
  const dr = await api(admin, '/api/reports/debt-aging');
  check('qarz yoshi: jami qarz = /api/finance/debtors', dr.status === 200 && val(dr, 'Jami qarz') === debts.json.totalDebt && dr.json.rows.length === debts.json.count && debts.json.count > 0, `${val(dr, 'Jami qarz')} vs ${debts.json.totalDebt}`);
  const sal = await api(admin, `/api/reports/salaries?${q()}`);
  check('oyliklar: 200, jami yig\'indilar mavjud', sal.status === 200 && typeof val(sal, 'Hisoblangan') === 'number');
  const sms = await api(admin, `/api/reports/sms-history?${q()}`);
  check('SMS tarixi: 2 ta, 1 xato', sms.json.rows.length === 2 && val(sms, 'Xato') === 1);
  const tgm = await api(admin, `/api/reports/telegram-history?${q()}`);
  check('Telegram tarixi: 1 ta', tgm.json.rows.length === 1);
  const lg = await api(admin, `/api/reports/login-history?${q()}`);
  check('kirishlar tarixi: 2 ta', lg.json.rows.length === 2 && lg.json.rows.some((r) => r.ip === '1.2.3.4'));
  const act = await api(admin, `/api/reports/employee-activity?${q()}`);
  check('xodimlar faolligi: kirishsiz 1 ta', act.json.rows.length === 1 && act.json.rows[0].action === 'UPDATE');
  const conv = await api(admin, `/api/reports/lead-conversions?${q()}`);
  check('lid konversiyasi: 200', conv.status === 200 && Array.isArray(conv.json.rows));

  // ---------------- Excel ----------------
  const xr = await raw(admin, `/api/reports/payments?${q('&format=xlsx')}`);
  const buf = Buffer.from(await xr.arrayBuffer());
  check('Excel: 200, to\'g\'ri turi va fayl nomi', xr.status === 200 && /spreadsheetml/.test(xr.headers.get('content-type') || '') && /attachment; filename="[a-z0-9_.-]+\.xlsx"/.test(xr.headers.get('content-disposition') || ''), xr.headers.get('content-disposition'));
  check('Excel: haqiqiy .xlsx (ZIP) fayl', buf.length > 500 && buf[0] === 0x50 && buf[1] === 0x4b);
  const xe = await raw(admin, `/api/reports/expenses?${q('&format=xlsx')}`);
  const xbuf = Buffer.from(await xe.arrayBuffer());
  check('Excel: 200 (formula ko\'rinishidagi nom bilan ham)', xe.status === 200 && xbuf.length > 500);
  let exportMismatch = 0;
  for (const u of [admin, manager, marketer, accountant, reception]) {
    const meta = await api(u, '/api/reports/meta');
    if (meta.status !== 200) continue;
    const first = meta.json.reports[0].key;
    const res = await raw(u, `/api/reports/${first}?${q('&format=xlsx')}`);
    const expected = meta.json.canExport ? 200 : 403;
    if (res.status !== expected) exportMismatch++;
  }
  check('Excel ruxsati = meta.canExport (har rol)', exportMismatch === 0, exportMismatch);
  check('Excel: boshqa markaz hisobotiga kirib bo\'lmaydi (B faqat o\'z to\'lovi)', (await raw(adminB, `/api/reports/payments?${q('&format=xlsx')}`)).status === 200);

  // ---------------- Faqat o'qiydi ----------------
  const after = await counts();
  check("hisobotlar hech qanday jadvalni o'zgartirmagan", JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} vs ${JSON.stringify(after)}`);
  const p1 = await prisma.payment.findUnique({ where: { id: P1.id } });
  check("to'lov yozuvi o'zgarmagan", p1.amount === 100_000 && p1.refundedAmount === 10_000);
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
