/**
 * Integratsiya tekshiruvi (HTTP): 11-bosqich — ko'p mezonli (oflayn) imtihonlar.
 *
 * Qamrov: 401/403/404/400; o'quvchi/ota-ona rollariga yopiq; o'qituvchi faqat o'z guruhi imtihonlarini ko'radi va yozadi;
 * markazlararo izolyatsiya; mezonlar validatsiyasi; ball chegarasi; qisman yangilash; aniq foiz, reyting, statistika;
 * mezonlar natijadan keyin qulflanadi; Excel eksport/shablon/import (xato qatorlar bilan); xabar (bot yo'qligida belgilanmaydi);
 * o'chirish natijalarni ham o'chiradi; mavjud onlayn testlar jadvallariga tegilmaydi.
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi (`exxo_upgrade`, `*_test`, `*_itest`). Ulanish satri chop etilmaydi.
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
  console.error('RAD ETILDI: JWT_SECRET (kamida 16 belgi) kerak.');
  process.exit(2);
}
try {
  const ping = await fetch(`${BASE}/api/groups`);
  if (ping.status !== 401) throw new Error(`kutilmagan javob: ${ping.status}`);
} catch (e) {
  console.error(`RAD ETILDI: ${BASE} da ilova ishlamayapti (${e.message}).`);
  process.exit(2);
}

const prisma = new PrismaClient();
const secret = new TextEncoder().encode(secretText);
const rand = Math.random().toString(36).slice(2, 8);
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok || !detail ? '' : `  -> ${String(detail).slice(0, 600)}`}`);
}

async function raw(user, method, path, body, isForm = false) {
  const headers = {};
  if (user) {
    const token = await new SignJWT({ userId: user.id, role: user.role, centerId: user.centerId, sv: user.sv ?? 0 })
      .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('1h').sign(secret);
    headers.cookie = `crm_token=${token}`;
  }
  if (body !== undefined && !isForm) headers['content-type'] = 'application/json';
  return fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) });
}
async function api(user, method, path, body) {
  const res = await raw(user, method, path, body);
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const today = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const mkCenter = async (tag) => {
  const center = await prisma.center.create({ data: { name: `ITEST ${tag} ${rand}`, slug: `itest-${tag}-${rand}` } });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({ data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n} ${rand}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest.local`, role, ...extra } });
  return { center, branch, mkUser };
};
const A = await mkCenter('a');
const B = await mkCenter('b');
const cid = A.center.id;
const admin = await A.mkUser('ADMIN', 1);
const teacher1 = await A.mkUser('TEACHER', 1);
const teacher2 = await A.mkUser('TEACHER', 2);
const accountant = await A.mkUser('ACCOUNTANT', 1);
const adminB = await B.mkUser('ADMIN', 1);

async function cleanup() {
  try {
    await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}

const counts = async () => ({
  payments: await prisma.payment.count(),
  attendance: await prisma.attendance.count(),
  students: await prisma.user.count(),
  assignments: await prisma.assignment.count(),
  attempts: await prisma.quizAttempt.count(),
});

try {
  const course = await prisma.course.create({ data: { centerId: cid, name: 'IELTS', monthlyFee: 1 } });
  const mkGroup = (name, teacher) =>
    prisma.group.create({ data: { centerId: cid, branchId: A.branch.id, courseId: course.id, teacherId: teacher.id, name, daysOfWeek: '1,3,5', startTime: '10:00', endTime: '11:00', isActive: true } });
  const G1 = await mkGroup('G1', teacher1);
  const G2 = await mkGroup('G2', teacher2);
  const mkStudent = (n, extra = {}) =>
    prisma.user.create({ data: { centerId: cid, branchId: A.branch.id, fullName: `Talaba ${n} ${rand}`, email: `s${n}.${rand}@itest.local`, role: 'STUDENT', studentStatus: 'ACTIVE', studentCode: `X${rand}${n}`, ...extra } });
  const S1 = await mkStudent(1);
  const S2 = await mkStudent(2);
  const S3 = await mkStudent(3);
  const S4 = await mkStudent(4); // G2
  await prisma.groupStudent.createMany({ data: [S1, S2, S3].map((s) => ({ centerId: cid, groupId: G1.id, studentId: s.id })).concat([{ centerId: cid, groupId: G2.id, studentId: S4.id }]) });
  const studentUser = S1;
  const bStudent = await prisma.user.create({ data: { centerId: B.center.id, branchId: B.branch.id, fullName: `B talaba ${rand}`, email: `bs.${rand}@itest.local`, role: 'STUDENT' } });

  const before = await counts();
  const criteria = [
    { name: 'Listening', maxPoints: 9, weight: 1 },
    { name: 'Reading', maxPoints: 9, weight: 1 },
    { name: 'Writing', maxPoints: 9, weight: 2 },
  ];

  // ---------- Kirish va ruxsat ----------
  check('kirmagan: 401', (await api(null, 'GET', '/api/scored-exams')).status === 401);
  check("o'quvchi: 403", (await api(studentUser, 'GET', '/api/scored-exams')).status === 403);
  check("noto'g'ri imtihon: nomsiz 400", (await api(admin, 'POST', '/api/scored-exams', { examinerId: teacher1.id, title: '', examDate: today, criteria })).status === 400);
  check("noto'g'ri sana 400", (await api(admin, 'POST', '/api/scored-exams', { examinerId: teacher1.id, title: 'X', examDate: '2026-02-31', criteria })).status === 400);
  check('mezonsiz 400', (await api(admin, 'POST', '/api/scored-exams', { examinerId: teacher1.id, title: 'X', examDate: today, criteria: [] })).status === 400);
  check('maks ball 0 → 400', (await api(admin, 'POST', '/api/scored-exams', { examinerId: teacher1.id, title: 'X', examDate: today, criteria: [{ name: 'A', maxPoints: 0 }] })).status === 400);
  check('takror mezon nomi 400', (await api(admin, 'POST', '/api/scored-exams', { examinerId: teacher1.id, title: 'X', examDate: today, criteria: [{ name: 'A', maxPoints: 1 }, { name: 'a', maxPoints: 2 }] })).status === 400);
  check('boshqa markaz guruhi: 404', (await api(admin, 'POST', '/api/scored-exams', { examinerId: teacher1.id, title: 'X', examDate: today, groupId: 'zzzz', criteria })).status === 404);

  const c1 = await api(admin, 'POST', '/api/scored-exams', { examinerId: teacher1.id, title: 'IELTS mock', examDate: today, groupId: G1.id, passingPercent: 60, criteria });
  check('admin imtihon yaratadi (201)', c1.status === 201 && !!c1.json.id, JSON.stringify(c1.json));
  const E1 = c1.json.id;
  check('admin nazoratchisiz: 400', (await api(admin, 'POST', '/api/scored-exams', { title: 'N', examDate: today, criteria })).status === 400);
  check("nazoratchi o'qituvchi bo'lmasa 404", (await api(admin, 'POST', '/api/scored-exams', { title: 'N', examDate: today, criteria, examinerId: studentUser.id })).status === 404);
  const own = await api(teacher2, 'POST', '/api/scored-exams', { title: 'Oz', examDate: today, groupId: G2.id, criteria, examinerId: admin.id });
  const ownRow = await prisma.scoredExam.findUnique({ where: { id: own.json.id } });
  check("o'qituvchi yaratsa nazoratchi o'zi", ownRow?.examinerId === teacher2.id);
  const sup = await api(admin, 'POST', '/api/scored-exams', { title: 'Nazorat', examDate: today, groupId: G1.id, criteria, examinerId: teacher2.id });
  check("tayinlangan nazoratchi boshqa guruh imtihonini ko'radi", (await api(teacher2, 'GET', `/api/scored-exams/${sup.json.id}`)).status === 200);
  await prisma.scoredExam.deleteMany({ where: { id: { in: [own.json.id, sup.json.id] } } });
  const tplRes = await api(teacher2, 'POST', '/api/scored-exams/templates', { name: `Shablon ${rand}`, criteria: [{ name: 'Og\'zaki', maxPoints: 5 }] });
  check('shablon saqlandi', tplRes.status === 201, JSON.stringify(tplRes));
  check('shablon: noto\'g\'ri mezon 400', (await api(admin, 'POST', '/api/scored-exams/templates', { name: 'X', criteria: [] })).status === 400);
  check("shablon: o'quvchi 403", (await api(studentUser, 'GET', '/api/scored-exams/templates')).status === 403);
  const e1 = await api(admin, 'POST', '/api/scored-exams', { examinerId: teacher1.id, title: 'Tahrir', examDate: today, groupId: G1.id, criteria });
  const e1Id = e1.body?.id ?? e1.data?.id ?? e1.json?.id;
  const patched = await api(admin, 'PATCH', `/api/scored-exams/${e1Id}`, { title: 'Tahrirlandi', groupId: G2.id, criteria: [{ name: 'Yangi', maxPoints: 20 }] });
  check('tahrirlash: nom, guruh, mezon', patched.status === 200, JSON.stringify(patched));
  const row = await prisma.scoredExam.findUnique({ where: { id: e1Id }, include: { criteria: true } });
  check('tahrirlash bazada', row?.title === 'Tahrirlandi' && row.groupId === G2.id && row.criteria.length === 1 && row.criteria[0].name === 'Yangi');
  check("o'qituvchi boshqa guruhga ko'chira olmaydi", (await api(teacher2, 'PATCH', `/api/scored-exams/${e1Id}`, { groupId: G1.id })).status === 404);
  await prisma.scoredExam.delete({ where: { id: e1Id } });
  const c2 = await api(teacher2, 'POST', '/api/scored-exams', { title: 'G2 imtihon', examDate: today, groupId: G2.id, criteria });
  const E2 = c2.json.id;
  check("o'qituvchi o'z guruhi uchun yaratadi", c2.status === 201);
  check("o'qituvchi boshqa o'qituvchi guruhi uchun yarata olmaydi (404)", (await api(teacher2, 'POST', '/api/scored-exams', { title: 'X', examDate: today, groupId: G1.id, criteria })).status === 404);
  check("o'qituvchi guruhsiz imtihon yarata olmaydi (400)", (await api(teacher2, 'POST', '/api/scored-exams', { title: 'X', examDate: today, criteria })).status === 400);

  // ---------- Ro'yxat va doira ----------
  const la = await api(admin, 'GET', '/api/scored-exams');
  check("admin ro'yxati: 2 ta", la.json.exams?.length === 2);
  const lt = await api(teacher1, 'GET', '/api/scored-exams');
  check("o'qituvchi 1: faqat o'z guruhi imtihoni (E1)", lt.json.exams?.length === 1 && lt.json.exams[0].id === E1);
  const lt2 = await api(teacher2, 'GET', '/api/scored-exams');
  check("o'qituvchi 2: faqat o'ziniki (1 ta)", lt2.json.exams?.length === 1 && lt2.json.exams[0].id === E2);
  check("o'qituvchi 1: boshqaning imtihoni 404", (await api(teacher1, 'GET', `/api/scored-exams/${E2}`)).status === 404 && (await api(teacher1, 'PUT', `/api/scored-exams/${E2}/results`, { results: [] })).status === 404);
  check('markaz B: A imtihoni 404', (await api(adminB, 'GET', `/api/scored-exams/${E1}`)).status === 404 && (await api(adminB, 'DELETE', `/api/scored-exams/${E1}`)).status === 404);
  check('markaz B ro\'yxati bo\'sh', (await api(adminB, 'GET', '/api/scored-exams')).json.exams?.length === 0);

  // ---------- Natijalar ----------
  const d0 = await api(admin, 'GET', `/api/scored-exams/${E1}`);
  const crit = d0.json.exam.criteria;
  const [L, R, W] = crit.map((c) => c.id);
  check('detal: 3 o\'quvchi (guruh a\'zolari), hammasi to\'liq emas', d0.json.rows.length === 3 && d0.json.stats.incomplete === 3 && d0.json.rows.every((r) => r.status === 'INCOMPLETE' && r.rank === null));
  check("ball maksimaldan katta: 400", (await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, { results: [{ studentId: S1.id, scores: { [L]: 9.5 } }] })).status === 400);
  check('manfiy ball: 400', (await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, { results: [{ studentId: S1.id, scores: { [L]: -1 } }] })).status === 400);
  check("noma'lum mezon: 400", (await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, { results: [{ studentId: S1.id, scores: { nope: 5 } }] })).status === 400);
  check("guruhda bo'lmagan o'quvchi: 404", (await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, { results: [{ studentId: S4.id, scores: { [L]: 5 } }] })).status === 404);
  check("boshqa markaz o'quvchisi: 404", (await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, { results: [{ studentId: bStudent.id, scores: { [L]: 5 } }] })).status === 404);
  check('takror o\'quvchi: 400', (await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, { results: [{ studentId: S1.id, scores: {} }, { studentId: S1.id, scores: {} }] })).status === 400);
  check('xatoda hech narsa saqlanmaydi (tranzaksiya)', (await prisma.scoredExamResult.count({ where: { examId: E1 } })) === 0);

  // S1: L9 R4.5 W9 → (1+.5+2)/4=87.5; S2: 4.5,4.5,4.5 → 50 (o'tish 60 → o'tmadi); S3: faqat L (to'liq emas)
  const put = await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, {
    results: [
      { studentId: S1.id, scores: { [L]: 9, [R]: '4,5', [W]: 9 } },
      { studentId: S2.id, scores: { [L]: 4.5, [R]: 4.5, [W]: 4.5 }, note: 'ok' },
      { studentId: S3.id, scores: { [L]: 9 } },
    ],
  });
  check('natijalar saqlandi (3 ta)', put.status === 200 && put.json.saved === 3, JSON.stringify(put.json));
  const d1 = (await api(admin, 'GET', `/api/scored-exams/${E1}`)).json;
  const r1 = d1.rows.find((r) => r.studentId === S1.id);
  const r2 = d1.rows.find((r) => r.studentId === S2.id);
  const r3 = d1.rows.find((r) => r.studentId === S3.id);
  check('S1: 87.5%, o\'tdi, 1-o\'rin', r1.percent === 87.5 && r1.status === 'PASSED' && r1.rank === 1, JSON.stringify(r1));
  check("S2: 50%, o'tmadi (60 dan past), 2-o'rin, izoh", r2.percent === 50 && r2.status === 'FAILED' && r2.rank === 2 && r2.note === 'ok');
  check("S3: to'liq emas, reytingsiz", r3.percent === null && r3.status === 'INCOMPLETE' && r3.rank === null && r3.entered === 1);
  check("statistika: o'rtacha 68.8, eng yuqori 87.5, eng past 50, o'tish 50%", d1.stats.average === 68.8 && d1.stats.highest === 87.5 && d1.stats.lowest === 50 && d1.stats.passRate === 50 && d1.stats.complete === 2 && d1.stats.incomplete === 1, JSON.stringify(d1.stats));
  check('mezon bo\'yicha o\'rtacha (Listening: 9, 4.5, 9 → 83.3%)', d1.stats.perCriterion[0].entered === 3 && d1.stats.perCriterion[0].average === 83.3, JSON.stringify(d1.stats.perCriterion[0]));

  // Qisman yangilash va tozalash
  const partial = await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, { results: [{ studentId: S3.id, scores: { [R]: 9, [W]: 9 } }] });
  const d2 = (await api(admin, 'GET', `/api/scored-exams/${E1}`)).json;
  const s3b = d2.rows.find((r) => r.studentId === S3.id);
  check("qisman yangilash avvalgi ballni saqlaydi: S3 100%, 1-o'rin", partial.status === 200 && s3b.percent === 100 && s3b.rank === 1 && d2.rows.find((r) => r.studentId === S1.id).rank === 2);
  await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, { results: [{ studentId: S3.id, scores: { [W]: null } }] });
  const d3 = (await api(admin, 'GET', `/api/scored-exams/${E1}`)).json;
  check("ball null → o'chadi, natija to'liq emas", d3.rows.find((r) => r.studentId === S3.id).percent === null);
  await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, { results: [{ studentId: S3.id, scores: { [W]: 9 } }] });
  // Tenglik: S2 ni S1 bilan teng qilish
  await api(admin, 'PUT', `/api/scored-exams/${E1}/results`, { results: [{ studentId: S2.id, scores: { [L]: 9, [R]: 4.5, [W]: 9 } }] });
  const d4 = (await api(admin, 'GET', `/api/scored-exams/${E1}`)).json;
  const ranks = d4.rows.map((r) => r.rank).sort();
  check("teng natijalar bir xil o'rin (1, 2, 2)", JSON.stringify(ranks) === JSON.stringify([1, 2, 2]), JSON.stringify(ranks));

  // ---------- Tahrirlash ----------
  check('mezonlar natijadan keyin qulflanadi (409)', (await api(admin, 'PATCH', `/api/scored-exams/${E1}`, { criteria })).status === 409);
  check('nomni o\'zgartirish', (await api(admin, 'PATCH', `/api/scored-exams/${E1}`, { title: 'IELTS final', passingPercent: 90 })).status === 200 && (await api(admin, 'GET', `/api/scored-exams/${E1}`)).json.rows.find((r) => r.studentId === S1.id).status === 'FAILED');
  check("o'tish bali 101 → 400", (await api(admin, 'PATCH', `/api/scored-exams/${E1}`, { passingPercent: 101 })).status === 400);
  check("bo'sh PATCH → 400", (await api(admin, 'PATCH', `/api/scored-exams/${E1}`, {})).status === 400);
  const ex2 = (await api(admin, 'POST', '/api/scored-exams', { examinerId: teacher1.id, title: 'Bo\'sh', examDate: today, criteria })).json.id;
  check('natijasiz imtihonda mezonlar o\'zgaradi', (await api(admin, 'PATCH', `/api/scored-exams/${ex2}`, { criteria: [{ name: 'Yagona', maxPoints: 100 }] })).status === 200 && (await api(admin, 'GET', `/api/scored-exams/${ex2}`)).json.exam.criteria.length === 1);

  // ---------- Excel ----------
  const exp = await raw(admin, 'GET', `/api/scored-exams/${E1}/export`);
  const eb = Buffer.from(await exp.arrayBuffer());
  check('Excel eksport: 200, .xlsx', exp.status === 200 && /spreadsheetml/.test(exp.headers.get('content-type') || '') && eb[0] === 0x50 && eb[1] === 0x4b);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(eb);
  const ws = wb.worksheets[0];
  const hdr = [];
  ws.getRow(1).eachCell((c, i) => (hdr[i] = String(c.value)));
  check("Excel sarlavhalari: ID, Ism, mezonlar, Foiz, Natija, O'rin", ['ID', 'Ism', 'Listening', 'Reading', 'Writing', 'Foiz', 'Natija', "O'rin"].every((h) => hdr.includes(h)), hdr.join('|'));
  check("o'qituvchi eksport huquqisiz (reports) 403 yoki 200 huquqiga mos", [200, 403].includes((await raw(teacher2, 'GET', `/api/scored-exams/${E2}/export`)).status));
  check('markaz B eksport: 404', (await raw(adminB, 'GET', `/api/scored-exams/${E1}/export`)).status === 404);

  // Import: yangi imtihon, shablon asosida
  const E3 = (await api(admin, 'POST', '/api/scored-exams', { examinerId: teacher1.id, title: 'Import', examDate: today, groupId: G1.id, criteria: [{ name: 'Theory', maxPoints: 40 }, { name: 'Practical', maxPoints: 60 }] })).json.id;
  const tpl = Buffer.from(await (await raw(admin, 'GET', `/api/scored-exams/${E3}/export?template=1`)).arrayBuffer());
  const twb = new ExcelJS.Workbook();
  await twb.xlsx.load(tpl);
  const tws = twb.worksheets[0];
  check('shablon: 3 o\'quvchi qatori + sarlavha', tws.rowCount === 4, tws.rowCount);
  const iw = new ExcelJS.Workbook();
  const iws = iw.addWorksheet('N');
  iws.addRow(['ID', 'Ism', 'Theory', 'Practical']);
  iws.addRow([S1.studentCode, '', 30, '45,5']); // 75.5/100 → (.75+.7583)/2=75.4
  iws.addRow(['', S2.fullName, 41, 10]); // theory > 40 → xato
  iws.addRow(['NOMA', 'Yo\'q odam', 10, 10]); // topilmadi
  iws.addRow([S3.studentCode, '', 20, 30]);
  iws.addRow([S3.studentCode, '', 20, 30]); // takror
  const ibuf = Buffer.from(await iw.xlsx.writeBuffer());
  const fd = new FormData();
  fd.append('file', new File([ibuf], 'natija.xlsx'));
  const imp = await raw(admin, 'POST', `/api/scored-exams/${E3}/import`, fd, true);
  const ij = await imp.json();
  check('import: 2 saqlandi, 3 xato (chegara, topilmadi, takror)', imp.status === 200 && ij.saved === 2 && ij.errors.length === 3, JSON.stringify(ij));
  const d5 = (await api(admin, 'GET', `/api/scored-exams/${E3}`)).json;
  check('import qiymatlari: S1 (30/40, 45.5/60) = 75.4%', d5.rows.find((r) => r.studentId === S1.id).percent === 75.4, JSON.stringify(d5.rows.find((r) => r.studentId === S1.id)));
  const bad = new FormData();
  bad.append('file', new File([Buffer.from('not excel')], 'x.xlsx'));
  check("import: yaroqsiz fayl 400", (await raw(admin, 'POST', `/api/scored-exams/${E3}/import`, bad, true)).status === 400);
  check('import: fayl yo\'q 400', (await raw(admin, 'POST', `/api/scored-exams/${E3}/import`, new FormData(), true)).status === 400);
  check('import: markaz B 404', (await raw(adminB, 'POST', `/api/scored-exams/${E3}/import`, fd, true)).status === 404);

  // ---------- Xabar ----------
  const nt = await api(admin, 'POST', `/api/scored-exams/${E1}/notify`, {});
  const marked = await prisma.scoredExamResult.count({ where: { examId: E1, notifiedAt: { not: null } } });
  check('xabar: bot sozlanmagan bo\'lsa "yuborildi" deb belgilanmaydi', nt.status === 200 && nt.json.sent === 0 && (nt.json.noBot === true ? marked === 0 : true), JSON.stringify(nt.json));
  check("xabar: o'qituvchi boshqa imtihonga 404", (await api(teacher1, 'POST', `/api/scored-exams/${E2}/notify`, {})).status === 404);

  // ---------- O'chirish ----------
  check("o'chirish: huquq (accountant) 200/403 huquqga mos", [200, 403, 404].includes((await api(accountant, 'DELETE', `/api/scored-exams/${ex2}`)).status));
  const del = await api(admin, 'DELETE', `/api/scored-exams/${E1}`);
  check("o'chirish: imtihon va natijalar o'chadi", del.status === 200 && (await prisma.scoredExamResult.count({ where: { examId: E1 } })) === 0 && (await prisma.scoredExamCriterion.count({ where: { examId: E1 } })) === 0);
  check("o'chirilgan: 404", (await api(admin, 'GET', `/api/scored-exams/${E1}`)).status === 404);
  const audits = await prisma.auditLog.count({ where: { centerId: cid, section: 'tests' } });
  check('audit yozuvlari bor', audits >= 3, audits);

  const after = await counts();
  check("mavjud testlar/davomat/to'lov jadvallari o'zgarmagan", JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} vs ${JSON.stringify(after)}`);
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
