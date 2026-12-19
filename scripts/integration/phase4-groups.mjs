/**
 * Integratsiya tekshiruvi (HTTP): 4-bosqich — guruhlar va aqlli jadval.
 * Har bir hafta kuni uchun alohida vaqt (yakshanba bilan), sana va sig'im, yordamchi o'qituvchi, o'qituvchi/xona/o'quvchi
 * to'qnashuvi, kutish ro'yxati, bayramlar, bekor qilingan / ko'chirilgan / qo'shimcha / o'rinbosar darslar, kunlik-haftalik-oylik
 * jadval va filtrlar, nusxalash, bitirish, guruh profili tablari, o'qituvchi doirasi, markazlararo izolyatsiya va huquqlar.
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi (`exxo_upgrade`, `*_test`, `*_itest`); production bazaga hech qachon
 * yozmaydi. Ulanish satri chop etilmaydi. Yaratilgan markazlar oxirida o'chiriladi.
 *
 * Ishga tushirish (`npm test` ga kirmaydi):
 *   DATABASE_URL=<test baza> JWT_SECRET=<kamida 16 belgi> npx next build
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> npx next start -p 3999
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> NO_PROXY=127.0.0.1 node scripts/integration/phase4-groups.mjs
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
const wd = (ymd) => ((new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const TODAY = tashkentToday();
// Kelgusi dushanba (bugundan keyin) — barcha jadval tekshiruvlari shu haftada
let MON = addDays(TODAY, 1);
while (wd(MON) !== 1) MON = addDays(MON, 1);
const SUN = addDays(MON, 6);

let phoneSeq = 0;
const phone = () => `+99891${String((Date.now() % 10_000_000) + phoneSeq++).padStart(7, '0')}`;
const slot = (start, end) => ({ start, end });

async function seed() {
  await prisma.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'login:ip:' } } });
  const mk = async (tag) => {
    const center = await prisma.center.create({
      data: { name: `ITEST4 ${tag} ${rand}`, slug: `itest4-${tag}-${rand}`, billingStartedAt: new Date('2026-12-01T00:00:00Z') },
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
  const admin = await a.user('ADMIN', 1);
  const t1 = await a.user('TEACHER', 1);
  const t2 = await a.user('TEACHER', 2);
  const t3 = await a.user('TEACHER', 3);
  const adminB = await b.user('ADMIN', 1);
  const teacherB = await b.user('TEACHER', 1);
  const stu = (n) => a.user('STUDENT', n, { fullName: `Talaba ${n} ${rand}`, phone: phone(), studentCode: `P4A${n}` });
  const s = [await stu(1), await stu(2), await stu(3), await stu(4), await stu(5)];
  const course = await prisma.course.create({
    data: { centerId: a.center.id, branchId: a.branch.id, name: `Kurs ${rand}`, monthlyFee: 300000, durationMonths: 3 },
  });
  const room1 = await prisma.room.create({ data: { centerId: a.center.id, branchId: a.branch.id, name: 'Xona 1', capacity: 12 } });
  const room2 = await prisma.room.create({ data: { centerId: a.center.id, branchId: a.branch.id, name: 'Xona 2', capacity: 12 } });
  return { a, b, branch2, admin, t1, t2, t3, adminB, teacherB, s, course, room1, room2 };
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

const occ = (res, groupId) => (res.json.occurrences || []).filter((o) => o.groupId === groupId);

async function main(S) {
  const { admin, t1, t2, t3, s, course, room1, room2 } = S;
  const base = (over) => ({ courseId: course.id, branchId: S.a.branch.id, ...over });
  const post = (body) => api(admin, 'POST', '/api/groups', base(body));

  // ---------- Yaratish: har kun alohida vaqt, yakshanba, sana, sig'im, yordamchi ----------
  const g1r = await post({
    name: `G1-${rand}`,
    teacherId: t1.id,
    roomId: room1.id,
    assistantTeacherId: t2.id,
    schedule: { 1: slot('09:00', '11:00'), 7: slot('10:00', '12:00') },
    startDate: addDays(TODAY, -30),
    endDate: addDays(TODAY, 120),
    capacity: 2,
  });
  check('yaratish: har kun alohida vaqt (yakshanba bilan) — 201', g1r.status === 201, JSON.stringify(g1r.json));
  const G1 = g1r.json.group?.id;
  const row1 = await prisma.group.findUnique({ where: { id: G1 } });
  check("xulosa ustunlari to'ldirildi (Du-Ya, 09:00–12:00)", row1?.daysOfWeek === 'Du-Ya' && row1?.startTime === '09:00' && row1?.endTime === '12:00', JSON.stringify(row1));
  check("scheduleJson, sig'im, yordamchi va sanalar saqlandi", !!row1?.scheduleJson && row1.capacity === 2 && row1.assistantTeacherId === t2.id && row1.startDate === addDays(TODAY, -30), JSON.stringify(row1));
  check('yangi guruh holati: davom etmoqda', row1?.academicStatus === 'ACTIVE' && row1?.isActive === true);

  // Eski format (kunlar + bitta vaqt) hamon ishlaydi
  const gl = await post({ name: `GL-${rand}`, teacherId: t3.id, daysOfWeek: 'Se-Pay', startTime: '14:00', endTime: '16:00' });
  check('eski format bilan yaratish — 201', gl.status === 201, JSON.stringify(gl.json));
  const GL = gl.json.group?.id;
  const rowL = await prisma.group.findUnique({ where: { id: GL } });
  check("eski format: scheduleJson ham to'ldirildi", rowL?.scheduleJson && Object.keys(rowL.scheduleJson).join() === '2,4', JSON.stringify(rowL?.scheduleJson));
  const lp = await api(admin, 'PATCH', `/api/groups/${GL}`, { startTime: '15:00', endTime: '17:00' });
  const rowL2 = await prisma.group.findUnique({ where: { id: GL } });
  check('eski format PATCH: vaqt yangilandi', lp.status === 200 && rowL2?.startTime === '15:00' && rowL2?.scheduleJson?.['2']?.start === '15:00', JSON.stringify(lp.json));

  // ---------- Tekshiruvlar ----------
  const bad = async (name, body, status = 400) => {
    const r = await post({ name: `X-${name}-${rand}`, teacherId: t3.id, schedule: { 3: slot('08:00', '09:00') }, ...body });
    check(`tekshiruv: ${name} → ${status}`, r.status === status, `${r.status} ${JSON.stringify(r.json)}`);
  };
  await bad("bo'sh jadval", { schedule: {} });
  await bad('boshlanish >= tugash', { schedule: { 3: slot('10:00', '09:00') } });
  await bad("noto'g'ri hafta kuni", { schedule: { 8: slot('09:00', '10:00') } });
  await bad('tugash sanasi boshlanishdan oldin', { startDate: '2027-02-01', endDate: '2027-01-01' });
  await bad("sig'im 0", { capacity: 0 });
  await bad("yordamchi = asosiy o'qituvchi", { assistantTeacherId: t3.id });
  await bad("boshqa markaz o'qituvchisi", { teacherId: S.teacherB.id });
  await bad('boshqa markaz yordamchisi', { assistantTeacherId: S.teacherB.id });
  const dupName = await post({ name: `g1-${rand}`, teacherId: t3.id, schedule: { 3: slot('08:00', '09:00') } });
  check('takroriy nom (kichik harf) → 409', dupName.status === 409, JSON.stringify(dupName.json));

  // ---------- To'qnashuvlar ----------
  const c1 = await post({ name: `C1-${rand}`, teacherId: t1.id, roomId: room2.id, schedule: { 1: slot('10:00', '12:00') } });
  check("o'qituvchi to'qnashuvi → 409 (guruh nomi bilan)", c1.status === 409 && String(c1.json.error).includes(`G1-${rand}`), JSON.stringify(c1.json));
  const c2 = await post({ name: `C2-${rand}`, teacherId: t3.id, roomId: room1.id, schedule: { 7: slot('11:00', '13:00') } });
  check("xona to'qnashuvi (yakshanba) → 409", c2.status === 409, JSON.stringify(c2.json));
  const c3 = await post({ name: `C3-${rand}`, teacherId: t1.id, roomId: room1.id, schedule: { 1: slot('11:00', '12:00') } });
  check("chegaradagi vaqt (11:00 da boshlanadi) to'qnashuv emas → 201", c3.status === 201, JSON.stringify(c3.json));
  const c4 = await post({ name: `C4-${rand}`, teacherId: t1.id, roomId: room1.id, schedule: { 1: slot('09:00', '11:00') }, startDate: addDays(TODAY, 200) });
  check("sanalar kesishmasa to'qnashuv emas → 201", c4.status === 201, JSON.stringify(c4.json));
  const c5 = await post({ name: `C5-${rand}`, teacherId: t1.id, roomId: room1.id, schedule: { 2: slot('09:00', '11:00') } });
  check("boshqa hafta kuni to'qnashuv emas → 201", c5.status === 201, JSON.stringify(c5.json));

  // PATCH: jadvalni almashtirish va to'qnashuv
  const G3r = await post({ name: `G3-${rand}`, teacherId: t3.id, roomId: room2.id, schedule: { 1: slot('10:00', '12:00') } });
  const G3 = G3r.json.group?.id;
  check("G3 (boshqa o'qituvchi/xona) yaratildi", G3r.status === 201, JSON.stringify(G3r.json));
  const pc = await api(admin, 'PATCH', `/api/groups/${G3}`, { teacherId: t1.id });
  check("PATCH: o'qituvchini almashtirganda to'qnashuv → 409", pc.status === 409, JSON.stringify(pc.json));
  const pj = await api(admin, 'PATCH', `/api/groups/${G3}`, { schedule: { 3: slot('10:00', '12:00'), 7: slot('15:00', '17:00') } });
  const r3 = await prisma.group.findUnique({ where: { id: G3 } });
  check('PATCH: jadval almashtirildi, xulosa yangilandi (Chor-Ya)', pj.status === 200 && r3?.daysOfWeek === 'Chor-Ya' && r3?.startTime === '10:00' && r3?.endTime === '17:00', JSON.stringify(r3));
  const pg = await api(admin, 'PATCH', `/api/groups/${G3}`, { academicStatus: 'GRADUATED' });
  check('PATCH: academicStatus=GRADUATED rad etiladi (alohida amal)', pg.status === 400, JSON.stringify(pg.json));
  const pst = await api(admin, 'PATCH', `/api/groups/${G3}`, { academicStatus: 'PLANNED' });
  check("PATCH: Rejalashtirilgan holatga o'tkazish", pst.status === 200 && pst.json.group?.academicStatus === 'PLANNED', JSON.stringify(pst.json));
  await api(admin, 'PATCH', `/api/groups/${G3}`, { academicStatus: 'ACTIVE', schedule: { 1: slot('10:00', '12:00') } });

  // ---------- Sig'im, kutish ro'yxati, o'quvchi to'qnashuvi ----------
  const en = (groupId, studentId, extra = {}) => api(admin, 'POST', `/api/groups/${groupId}/students`, { studentId, ...extra });
  check("o'quvchi 1 guruhga qo'shildi", (await en(G1, s[0].id)).status === 201);
  check("o'quvchi 2 guruhga qo'shildi", (await en(G1, s[1].id)).status === 201);
  const full = await en(G1, s[2].id);
  check("sig'im to'lgan: qo'shish → 409 full", full.status === 409 && full.json.full === true, JSON.stringify(full.json));
  const lowCap = await api(admin, 'PATCH', `/api/groups/${G1}`, { capacity: 1 });
  check("sig'imni a'zolar sonidan kam qilib bo'lmaydi → 409", lowCap.status === 409, JSON.stringify(lowCap.json));
  const w1 = await api(admin, 'POST', `/api/groups/${G1}/waitlist`, { studentId: s[2].id, note: 'Dushanbaga' });
  check("kutish ro'yxatiga qo'shish → 201", w1.status === 201, JSON.stringify(w1.json));
  check("kutish ro'yxatida takror → 409", (await api(admin, 'POST', `/api/groups/${G1}/waitlist`, { studentId: s[2].id })).status === 409);
  check("a'zoni kutish ro'yxatiga qo'shib bo'lmaydi → 409", (await api(admin, 'POST', `/api/groups/${G1}/waitlist`, { studentId: s[0].id })).status === 409);
  const wl = await api(admin, 'GET', `/api/groups/${G1}/waitlist`);
  check("kutish ro'yxati: 1 ta yozuv, ism bilan", wl.status === 200 && wl.json.entries?.length === 1 && !!wl.json.entries[0].student?.fullName, JSON.stringify(wl.json));
  const wd1 = await api(admin, 'DELETE', `/api/groups/${G1}/waitlist?studentId=${s[2].id}`);
  check("kutish ro'yxatidan chiqarish", wd1.status === 200 && (await prisma.groupWaitlist.count({ where: { groupId: G1 } })) === 0);
  await api(admin, 'POST', `/api/groups/${G1}/waitlist`, { studentId: s[2].id });
  await api(admin, 'PATCH', `/api/groups/${G1}`, { capacity: 3 });
  const en3 = await en(G1, s[2].id);
  check("sig'im oshirilgach qo'shildi (201)", en3.status === 201, JSON.stringify(en3.json));
  check("qo'shilgan o'quvchi kutish ro'yxatidan o'chdi", (await prisma.groupWaitlist.count({ where: { groupId: G1 } })) === 0);
  // s3 guruhdan chiqariladi, sig'im yana 2 (profil bandligi tekshiruvi uchun)
  await api(admin, 'DELETE', `/api/groups/${G1}/students?studentId=${s[2].id}&lastDay=${TODAY}`);
  await api(admin, 'PATCH', `/api/groups/${G1}`, { capacity: 2 });

  // s1 G1 da (du 09-11); G3 (du 10-12) — o'quvchi to'qnashuvi
  const sc = await en(G3, s[0].id);
  check("o'quvchi to'qnashuvi: bir vaqtda ikki guruh → 409", sc.status === 409, JSON.stringify(sc.json));
  const ok4 = await en(G3, s[3].id);
  check("to'qnashmaydigan o'quvchi G3 ga qo'shildi", ok4.status === 201, JSON.stringify(ok4.json));
  const tr = await api(admin, 'POST', `/api/groups/${G1}/students`, { action: 'transfer', studentId: s[1].id, toGroupId: G3, date: TODAY });
  check("ko'chirish: manba guruh to'qnashuvga sanalmaydi → 201", tr.status === 201, JSON.stringify(tr.json));
  // s2 ni qaytarib G1 ga (G3 dan) — profil tekshiruvlari uchun a'zolar G1 da bo'lsin
  const back = await api(admin, 'POST', `/api/groups/${G3}/students`, { action: 'transfer', studentId: s[1].id, toGroupId: G1, date: TODAY });
  check("ko'chirib qaytarish → 201", back.status === 201, JSON.stringify(back.json));

  // ---------- Jadval API: ko'rinishlar va filtrlar ----------
  const week = await api(admin, 'GET', `/api/schedule?view=week&date=${MON}`);
  check('jadval haftalik: from/to dushanba-yakshanba', week.status === 200 && week.json.from === MON && week.json.to === SUN, JSON.stringify([week.json.from, week.json.to]));
  const w1o = occ(week, G1);
  check('G1: dushanba 09:00–11:00 va yakshanba 10:00–12:00', w1o.length === 2 && w1o.some((o) => o.date === MON && o.start === '09:00' && o.end === '11:00') && w1o.some((o) => o.date === SUN && o.start === '10:00'), JSON.stringify(w1o));
  check("G1: asosiy va yordamchi o'qituvchi", w1o[0]?.teacherId === t1.id && w1o[0]?.assistantTeacherId === t2.id);
  const day = await api(admin, 'GET', `/api/schedule?view=day&date=${SUN}`);
  check('jadval kunlik: faqat yakshanba darslari', day.json.occurrences?.length > 0 && day.json.occurrences.every((o) => o.date === SUN), JSON.stringify(day.json.occurrences?.map((o) => o.date)));
  const month = await api(admin, 'GET', `/api/schedule?view=month&date=${MON}`);
  check("jadval oylik: to'liq haftalar (dushanba … yakshanba)", month.status === 200 && wd(month.json.from) === 1 && wd(month.json.to) === 7 && month.json.occurrences.length >= w1o.length, `${month.json.from} ${month.json.to}`);
  const byTeacher = await api(admin, 'GET', `/api/schedule?view=week&date=${MON}&teacherId=${t3.id}`);
  check("o'qituvchi jadvali: faqat uning darslari", byTeacher.json.occurrences?.length > 0 && byTeacher.json.occurrences.every((o) => o.teacherId === t3.id || o.assistantTeacherId === t3.id), JSON.stringify(byTeacher.json.occurrences?.map((o) => o.teacherId)));
  const byRoom = await api(admin, 'GET', `/api/schedule?view=week&date=${MON}&roomId=${room2.id}`);
  check('xona jadvali: faqat shu xona', byRoom.json.occurrences?.length > 0 && byRoom.json.occurrences.every((o) => o.roomId === room2.id));
  const byBranch = await api(admin, 'GET', `/api/schedule?view=week&date=${MON}&branchId=${S.branch2.id}`);
  check("filial jadvali: bo'sh filialda dars yo'q", byBranch.status === 200 && byBranch.json.occurrences.length === 0);
  const foreign = await api(admin, 'GET', `/api/schedule?teacherId=${S.teacherB.id}`);
  check("boshqa markaz o'qituvchisi filtri → 400", foreign.status === 400);
  check('kirmagan foydalanuvchi → 401', (await api(null, 'GET', '/api/schedule')).status === 401);
  check("o'quvchi roli jadvalni ko'ra olmaydi → 403", (await api(s[4], 'GET', '/api/schedule')).status === 403);
  const t1week = await api(t1, 'GET', `/api/schedule?view=week&date=${MON}`);
  check("o'qituvchi roli: faqat o'z darslari", t1week.json.occurrences?.length > 0 && t1week.json.occurrences.every((o) => o.teacherId === t1.id || o.assistantTeacherId === t1.id), JSON.stringify(t1week.json.occurrences?.map((o) => o.groupName)));
  const t2week = await api(t2, 'GET', `/api/schedule?view=week&date=${MON}`);
  check("yordamchi o'qituvchi G1 ni ko'radi", occ(t2week, G1).length === 2);

  // Eski ma'lumotdagi to'qnashuv (API'ni chetlab o'tgan guruh) jadvalda ko'rinadi
  const legacy = await prisma.group.create({
    data: { centerId: S.a.center.id, branchId: S.a.branch.id, courseId: course.id, teacherId: t1.id, roomId: room2.id, name: `LEG-${rand}`, daysOfWeek: 'Du', startTime: '10:00', endTime: '11:00' },
  });
  const cw = await api(admin, 'GET', `/api/schedule?view=week&date=${MON}`);
  check("eski guruh (scheduleJson yo'q) jadvalga kiradi", occ(cw, legacy.id).length === 1);
  check("to'qnashuv jadvalda ko'rinadi (o'qituvchi)", cw.json.conflicts?.some((c) => c.type === 'teacher' && c.date === MON), JSON.stringify(cw.json.conflicts?.map((c) => c.type)));
  await prisma.group.delete({ where: { id: legacy.id } });

  // ---------- Dars o'zgarishlari ----------
  const ex = (type, extra) => api(admin, 'POST', `/api/groups/${G1}/exceptions`, { type, ...extra });
  const exBad = await ex('CANCELLED', { date: addDays(MON, 1) });
  check("dars bo'lmagan kunni bekor qilib bo'lmaydi → 400", exBad.status === 400, JSON.stringify(exBad.json));
  const cancel = await ex('CANCELLED', { date: MON, reason: 'Kasal' });
  check('dars bekor qilindi → 201', cancel.status === 201, JSON.stringify(cancel.json));
  const afterCancel = await api(admin, 'GET', `/api/schedule?view=day&date=${MON}&groupId=${G1}`);
  check('bekor qilingan dars jadvalda CANCELLED + sabab', afterCancel.json.occurrences?.[0]?.status === 'CANCELLED' && afterCancel.json.occurrences[0].note === 'Kasal', JSON.stringify(afterCancel.json.occurrences));
  check("bekor qilingan dars to'qnashuv hisoblanmaydi", !(afterCancel.json.conflicts || []).some((c) => c.a.groupId === G1 || c.b.groupId === G1));
  check('bir kunga ikkinchi bekor → 409', (await ex('CANCELLED', { date: MON })).status === 409);
  const delc = await api(admin, 'DELETE', `/api/groups/${G1}/exceptions?exceptionId=${cancel.json.exception?.id}`);
  const afterDel = await api(admin, 'GET', `/api/schedule?view=day&date=${MON}&groupId=${G1}`);
  check('bekor olib tashlandi: dars yana SCHEDULED', delc.status === 200 && afterDel.json.occurrences?.[0]?.status === 'SCHEDULED');

  const MON2 = addDays(MON, 7);
  const resch = await ex('RESCHEDULED', { date: MON2, newDate: addDays(MON2, 2), start: '15:00', end: '17:00' });
  check("dars ko'chirildi → 201", resch.status === 201, JSON.stringify(resch.json));
  const wk2 = await api(admin, 'GET', `/api/schedule?view=week&date=${MON2}&groupId=${G1}`);
  check("ko'chirish: eski kun MOVED, yangi kunda RESCHEDULED 15:00", wk2.json.occurrences?.some((o) => o.date === MON2 && o.status === 'MOVED') && wk2.json.occurrences?.some((o) => o.date === addDays(MON2, 2) && o.kind === 'RESCHEDULED' && o.start === '15:00'), JSON.stringify(wk2.json.occurrences?.map((o) => [o.date, o.status, o.kind])));
  const extraClash = await ex('EXTRA', { date: addDays(MON2, 2), start: '16:00', end: '18:00' });
  check("qo'shimcha dars ko'chirilgan dars bilan to'qnashsa → 409", extraClash.status === 409, JSON.stringify(extraClash.json));
  const extra = await ex('EXTRA', { date: addDays(MON, 3), start: '15:00', end: '17:00', roomId: room2.id });
  check("qo'shimcha dars (boshqa xonada) → 201", extra.status === 201, JSON.stringify(extra.json));
  const exOcc = await api(admin, 'GET', `/api/schedule?view=day&date=${addDays(MON, 3)}&groupId=${G1}`);
  check("qo'shimcha dars jadvalda EXTRA va xona", exOcc.json.occurrences?.[0]?.kind === 'EXTRA' && exOcc.json.occurrences[0].roomId === room2.id, JSON.stringify(exOcc.json.occurrences));
  const makeup = await ex('MAKEUP', { date: addDays(MON, 4), start: '10:00', end: '12:00' });
  check('qoplash darsi → 201', makeup.status === 201, JSON.stringify(makeup.json));
  const MON3 = addDays(MON, 14);
  const repl = await ex('REPLACEMENT', { date: MON3, teacherId: t2.id });
  check("o'rinbosar o'qituvchi → 201", repl.status === 201, JSON.stringify(repl.json));
  const replOcc = await api(admin, 'GET', `/api/schedule?view=day&date=${MON3}&groupId=${G1}`);
  check("o'rinbosar: dars o'qituvchisi almashdi, replaced=true", replOcc.json.occurrences?.[0]?.teacherId === t2.id && replOcc.json.occurrences[0].replaced === true, JSON.stringify(replOcc.json.occurrences));
  const replBusy = await ex('REPLACEMENT', { date: MON3, teacherId: t1.id });
  check("o'rinbosar bir kunga takror → 409", replBusy.status === 409, JSON.stringify(replBusy.json));
  const replClash = await ex('REPLACEMENT', { date: addDays(MON3, 7), teacherId: t3.id });
  check("o'rinbosar o'qituvchi band bo'lsa → 409 (to'qnashuv)", replClash.status === 409, JSON.stringify(replClash.json));
  const exList = await api(admin, 'GET', `/api/groups/${G1}/exceptions`);
  check("o'zgarishlar ro'yxati", exList.status === 200 && exList.json.exceptions?.length >= 4, `${exList.json.exceptions?.length}`);
  check("o'qituvchi roli dars o'zgartira olmaydi → 403", (await api(t1, 'POST', `/api/groups/${G1}/exceptions`, { type: 'CANCELLED', date: MON })).status === 403);

  // Bayram
  const H = addDays(MON, 21);
  const hol = await api(admin, 'POST', '/api/holidays', { date: H, name: 'Sinov bayrami' });
  check("bayram qo'shildi → 201", hol.status === 201, JSON.stringify(hol.json));
  check('bayram takror → 409', (await api(admin, 'POST', '/api/holidays', { date: H, name: 'Yana bayram' })).status === 409);
  const holOcc = await api(admin, 'GET', `/api/schedule?view=day&date=${H}&groupId=${G1}`);
  check('bayram kuni dars HOLIDAY holatida', holOcc.json.occurrences?.[0]?.status === 'HOLIDAY' && holOcc.json.holidays?.length === 1, JSON.stringify(holOcc.json.occurrences));
  const holBranch = await api(admin, 'POST', '/api/holidays', { date: addDays(H, 7), name: 'Faqat filial 2', branchId: S.branch2.id });
  const notAffected = await api(admin, 'GET', `/api/schedule?view=day&date=${addDays(H, 7)}&groupId=${G1}`);
  check("boshqa filial bayrami G1 ga ta'sir qilmaydi", holBranch.status === 201 && notAffected.json.occurrences?.[0]?.status === 'SCHEDULED', JSON.stringify(notAffected.json.occurrences));
  check('boshqa markaz filiali bilan bayram → 400', (await api(S.adminB, 'POST', '/api/holidays', { date: H, name: 'Boshqa filial', branchId: S.branch2.id })).status === 400);
  const holDel = await api(admin, 'DELETE', `/api/holidays?id=${hol.json.holiday?.id}`);
  check('bayram olib tashlandi', holDel.status === 200 && (await prisma.holiday.count({ where: { centerId: S.a.center.id, date: H, branchId: null } })) === 0);

  // ---------- Nusxalash va bitirish ----------
  const dupSame = await api(admin, 'POST', `/api/groups/${G1}/duplicate`, {});
  check("nusxa: bir xil o'qituvchi/vaqt bilan → 409 (to'qnashuv)", dupSame.status === 409, JSON.stringify(dupSame.json));
  const dup = await api(admin, 'POST', `/api/groups/${G1}/duplicate`, { name: `G1-yangi-${rand}`, teacherId: t3.id, roomId: room2.id, schedule: { 2: slot('18:00', '20:00'), 6: slot('09:00', '11:00') }, startDate: addDays(TODAY, 10) });
  check('nusxa yaratildi → 201', dup.status === 201, JSON.stringify(dup.json));
  const D = dup.json.group?.id;
  const drow = await prisma.group.findUnique({ where: { id: D } });
  check("nusxa: Rejalashtirilgan, o'quvchisiz, sig'im ko'chdi", drow?.academicStatus === 'PLANNED' && (await prisma.groupStudent.count({ where: { groupId: D } })) === 0 && drow.capacity === 2 && drow.courseId === course.id, JSON.stringify(drow));
  check("nusxa: boshqa markaz guruhini nusxalab bo'lmaydi → 404", (await api(S.adminB, 'POST', `/api/groups/${G1}/duplicate`, {})).status === 404);

  const joinD = await en(D, s[3].id);
  check("nusxaga o'quvchi qo'shildi (G3 bilan vaqti to'qnashmaydi)", joinD.status === 201, JSON.stringify(joinD.json));
  const chargesBefore = await prisma.charge.count({ where: { groupId: D } });
  const grad = await api(admin, 'POST', `/api/groups/${D}/graduate`, { date: TODAY });
  const drow2 = await prisma.group.findUnique({ where: { id: D } });
  check("guruh bitirildi: GRADUATED, arxivga o'tdi, sana", grad.status === 200 && drow2?.academicStatus === 'GRADUATED' && drow2.isActive === false && drow2.graduatedOn === TODAY, JSON.stringify(drow2));
  check("bitirish: o'quvchilar tarixi va hisoblar o'zgarmadi", (await prisma.groupStudent.count({ where: { groupId: D } })) === 1 && (await prisma.charge.count({ where: { groupId: D } })) === chargesBefore);
  check('bitirilgan guruh takror bitirilmaydi → 409', (await api(admin, 'POST', `/api/groups/${D}/graduate`, {})).status === 409);
  const enGrad = await en(D, s[4].id);
  check("bitirilgan guruhga o'quvchi qo'shib bo'lmaydi → 409", enGrad.status === 409, JSON.stringify(enGrad.json));
  const gradWeek = await api(admin, 'GET', `/api/schedule?view=week&date=${addDays(TODAY, 14)}&groupId=${D}`);
  check("bitirilgan guruh jadvalda ko'rinmaydi", gradWeek.json.occurrences?.length === 0);
  const reopen = await api(admin, 'PATCH', `/api/groups/${D}`, { academicStatus: 'ACTIVE', isActive: true });
  const drow3 = await prisma.group.findUnique({ where: { id: D } });
  check('qayta ochish: ACTIVE, sana tozalandi', reopen.status === 200 && drow3?.academicStatus === 'ACTIVE' && drow3.graduatedOn === null && drow3.endDate === null && drow3.isActive, JSON.stringify(drow3));
  check("boshqa markaz guruhini bitirib bo'lmaydi → 404", (await api(S.adminB, 'POST', `/api/groups/${D}/graduate`, {})).status === 404);

  // ---------- Guruh profili ----------
  await prisma.charge.create({
    data: { centerId: S.a.center.id, studentId: s[1].id, groupId: G1, source: 'CRON', kind: 'MONTHLY', period: TODAY.slice(0, 7), periodStart: `${TODAY.slice(0, 7)}-01`, amount: 100000, unitPrice: 100000, priceSource: 'COURSE' },
  });
  const prof = await api(admin, 'GET', `/api/groups/${G1}/profile`);
  const tabIds = (prof.json.tabs || []).map((t) => t.id);
  check("profil: 10 ta bo'lim admin uchun", prof.status === 200 && tabIds.length === 10, JSON.stringify(tabIds));
  check("profil: bandlik (2/2 → 100%)", prof.json.occupancy?.count === 2 && prof.json.occupancy?.percent === 100 && prof.json.occupancy?.full === true, JSON.stringify(prof.json.occupancy));
  check('profil: jadval matni va yaqin darslar', typeof prof.json.group?.scheduleText === 'string' && Array.isArray(prof.json.upcoming), JSON.stringify(prof.json.group?.scheduleText));
  for (const t of ['students', 'attendance', 'grades', 'homework', 'exams', 'online-tests', 'points', 'discounts', 'finance', 'history']) {
    const r = await api(admin, 'GET', `/api/groups/${G1}/profile?tab=${t}`);
    check(`profil tabi "${t}" → 200`, r.status === 200 && r.json.tab === t, `${r.status} ${JSON.stringify(r.json)}`);
  }
  const expl = await api(admin, 'GET', `/api/groups/${G1}/profile?tab=exams`);
  check("imtihonlar: halol izoh (soxta ma'lumot yo'q)", !!expl.json.placeholder?.text);
  const fin = await api(admin, 'GET', `/api/groups/${G1}/profile?tab=finance`);
  check('moliyaviy xulosa: hisoblangan 100000, qarzdor bor', fin.json.charged === 100000 && fin.json.debtors >= 1 && fin.json.students === 2, JSON.stringify(fin.json));
  const stuTab = await api(admin, 'GET', `/api/groups/${G1}/profile?tab=students`);
  check("o'quvchilar tabi: a'zolar va balans", stuTab.json.members?.length === 2 && stuTab.json.members.some((m) => m.balance <= -100000), JSON.stringify(stuTab.json.members?.map((m) => m.balance)));
  const hist = await api(admin, 'GET', `/api/groups/${G1}/profile?tab=history`);
  check('tarix tabi: amallar jurnali', hist.status === 200 && hist.json.items?.length > 0, JSON.stringify(hist.json).slice(0, 200));
  check("guruh o'qituvchisi o'z guruhi profilini ko'radi", (await api(t1, 'GET', `/api/groups/${G1}/profile`)).status === 200);
  const t1fin = await api(t1, 'GET', `/api/groups/${G1}/profile?tab=finance`);
  check("o'qituvchi moliyaviy tabni ko'ra olmaydi → 403", t1fin.status === 403, `${t1fin.status}`);
  check("yordamchi o'qituvchi profilni ko'radi", (await api(t2, 'GET', `/api/groups/${G1}/profile`)).status === 200);
  check("begona o'qituvchi guruh profilini ko'ra olmaydi → 404", (await api(t3, 'GET', `/api/groups/${G1}/profile`)).status === 404);
  check("noma'lum tab → 403", (await api(admin, 'GET', `/api/groups/${G1}/profile?tab=xyz`)).status === 403);
  const t2groups = await api(t2, 'GET', '/api/groups');
  check("o'qituvchi /api/groups: faqat o'z va yordamchi guruhlari", t2groups.json.groups?.length > 0 && t2groups.json.groups.every((g) => g.teacherId === t2.id || g.assistantTeacherId === t2.id));

  // ---------- Markazlararo izolyatsiya ----------
  for (const [name, method, path, body] of [
    ['profil', 'GET', `/api/groups/${G1}/profile`],
    ["kutish ro'yxati", 'GET', `/api/groups/${G1}/waitlist`],
    ["dars o'zgarishlari", 'GET', `/api/groups/${G1}/exceptions`],
    ["dars o'zgarishi qo'shish", 'POST', `/api/groups/${G1}/exceptions`, { type: 'CANCELLED', date: MON }],
    ["kutish ro'yxatiga qo'shish", 'POST', `/api/groups/${G1}/waitlist`, { studentId: S.s[4].id }],
    ["jadvalni o'zgartirish", 'PATCH', `/api/groups/${G1}`, { capacity: 50 }],
  ]) {
    const r = await api(S.adminB, method, path, body);
    check(`izolyatsiya: boshqa markaz — ${name} → 404`, r.status === 404, `${r.status} ${JSON.stringify(r.json)}`);
  }
  const bsched = await api(S.adminB, 'GET', `/api/schedule?view=week&date=${MON}`);
  check("izolyatsiya: boshqa markaz jadvalida bizning darslarimiz yo'q", bsched.status === 200 && bsched.json.occurrences.length === 0);
  const g1After = await prisma.group.findUnique({ where: { id: G1 } });
  check("izolyatsiya: begona so'rovlar guruhni o'zgartirmadi", g1After?.capacity === 2);

  // ---------- Jurnal ----------
  const logs = await auditRows({ centerId: S.a.center.id, section: 'groups', entityType: 'LessonException' }, 4);
  check("jurnal: dars o'zgarishlari yozilgan", logs.length >= 4, `${logs.length}`);
  const wlogs = await auditRows({ centerId: S.a.center.id, entityType: 'GroupWaitlist' }, 2);
  check("jurnal: kutish ro'yxati amallari yozilgan", wlogs.length >= 2, `${wlogs.length}`);
  const glog = await auditRows({ centerId: S.a.center.id, entityType: 'Group', entityId: D, summary: { contains: 'bitirildi' } }, 1);
  check('jurnal: guruh bitirilgani yozilgan', glog.length >= 1);
}

let S;
try {
  console.log(`Baza: ${dbName} | Server: ${BASE} | Bugun: ${TODAY} | Dushanba: ${MON}`);
  S = await seed();
  await main(S);
} catch (e) {
  check('skript xatosiz tugadi', false, e.stack || String(e));
} finally {
  if (S) await cleanup(S);
  await prisma.$disconnect();
}

const failed = results.filter((x) => !x.ok);
console.log(`\nNatija: ${results.length - failed.length}/${results.length} o'tdi${failed.length ? `, ${failed.length} ta xato` : ''}`);
process.exit(failed.length ? 1 : 0);
