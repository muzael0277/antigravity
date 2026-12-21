/**
 * Integratsiya tekshiruvi (HTTP): 17-bosqich — markaziy arxiv va sozlamalar.
 *
 * Qamrov: huquqlar (faqat settings:edit); bayroqli arxiv ro'yxati va tiklash (o'quvchi, guruh, xodim, lid, rol, vazifa);
 * kurs/filial/SMS shablon o'chirilganda nusxa saqlanishi va aynan shu id bilan tiklanishi; ikki marta tiklash rad;
 * nom to'qnashuvi; markazlararo izolyatsiya; sabablar katalogi (standart, qo'shish, takror, o'chirib qo'yish);
 * tizim holati (xotira, fon vazifalari, integratsiyalar, xabarlar) va maxfiy kalitlar qaytmasligi.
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


const mkCenter = async (tag) => {
  const center = await prisma.center.create({ data: { name: `ITEST17 ${tag} ${rand}`, slug: `itest17-${tag}-${rand}` } });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({ data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n} ${rand}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest17.local`, role, ...extra } });
  return { center, branch, mkUser };
};
const A = await mkCenter('a');
const B = await mkCenter('b');
const cid = A.center.id;
const admin = await A.mkUser('ADMIN', 1);
const reception = await A.mkUser('RECEPTION', 1);
const teacher = await A.mkUser('TEACHER', 1);
const student = await A.mkUser('STUDENT', 1, { studentCode: `A1${rand}` });
const adminB = await B.mkUser('ADMIN', 1);
async function cleanup() {
  try { await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } }); } catch (e) { console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`); }
}
const find = (list, type, id) => (list.items ?? []).find((i) => i.type === type && i.id === id);

try {
  // ---------- Ruxsatlar ----------
  check('kirishsiz arxiv 401', (await api(null, 'GET', '/api/archive')).status === 401);
  check("o'quvchi arxivga kira olmaydi (403)", (await api(student, 'GET', '/api/archive')).status === 403);
  check("qabulxona arxivni ko'ra olmaydi (settings:edit yo'q, 403)", (await api(reception, 'GET', '/api/archive')).status === 403);
  check("qabulxona tiklay olmaydi (403)", (await api(reception, 'POST', '/api/archive/restore', { type: 'LEAD', id: 'x' })).status === 403);
  check("tizim holati qabulxonaga yopiq", (await api(reception, 'GET', '/api/archive/system')).status === 403);
  check("noto'g'ri tur 400", (await api(admin, 'GET', '/api/archive?type=PAYMENT')).status === 400);
  check("noto'g'ri tiklash so'rovi 400", (await api(admin, 'POST', '/api/archive/restore', { type: 'PAYMENT', id: 'x' })).status === 400);

  // ---------- Bayroqli arxiv: tayyorlash ----------
  const arch = await A.mkUser('STUDENT', 2, { studentCode: `A2${rand}`, studentStatus: 'ARCHIVED', statusReason: 'Narx qimmat', statusChangedAt: new Date() });
  const course0 = await prisma.course.create({ data: { centerId: cid, name: 'Kurs0', monthlyFee: 1 } });
  const grp = await prisma.group.create({ data: { centerId: cid, branchId: A.branch.id, courseId: course0.id, teacherId: teacher.id, name: `Arxiv guruh ${rand}`, daysOfWeek: '1,3,5', startTime: '10:00', endTime: '11:00', isActive: false } });
  const emp = await A.mkUser('TEACHER', 2, { isActive: false });
  const lead = await prisma.lead.create({ data: { centerId: cid, fullName: `Lid ${rand}`, phone: '+998901234567', archivedAt: new Date() } });
  const role = await prisma.customRole.create({ data: { centerId: cid, name: `Rol ${rand}`, permissions: {}, archivedAt: new Date() } });
  const task = await prisma.staffTask.create({ data: { centerId: cid, title: `Vazifa ${rand}`, status: 'CANCELLED', assigneeId: admin.id, createdById: admin.id } });
  // boshqa markaz arxivi (ko'rinmasligi kerak)
  const archB = await B.mkUser('STUDENT', 2, { studentStatus: 'ARCHIVED', statusReason: 'Boshqa markaz', statusChangedAt: new Date() });

  const list = (await api(admin, 'GET', '/api/archive')).json;
  check("ro'yxatda arxivlangan o'quvchi (sabab bilan)", find(list, 'STUDENT', arch.id)?.reason === 'Narx qimmat');
  check("ro'yxatda arxivlangan guruh, xodim, lid, rol, vazifa", !!find(list, 'GROUP', grp.id) && !!find(list, 'EMPLOYEE', emp.id) && !!find(list, 'LEAD', lead.id) && !!find(list, 'ROLE', role.id) && !!find(list, 'TASK', task.id));
  check("faol o'quvchi/xodim ro'yxatda yo'q", !find(list, 'STUDENT', student.id) && !find(list, 'EMPLOYEE', teacher.id));
  check("boshqa markaz arxivi ko'rinmaydi", !find(list, 'STUDENT', archB.id));
  check('tur filtri', ((await api(admin, 'GET', '/api/archive?type=LEAD')).json.items ?? []).every((i) => i.type === 'LEAD'));

  // ---------- Tiklash ----------
  const rs = (type, id) => api(admin, 'POST', '/api/archive/restore', { type, id });
  check("boshqa markaz o'quvchisini tiklab bo'lmaydi (404)", (await rs('STUDENT', archB.id)).status === 404);
  check("boshqa markaz lidi/guruhi 404", (await rs('LEAD', 'yoq-' + rand)).status === 404);
  check("o'quvchi tiklandi", (await rs('STUDENT', arch.id)).status === 200 && (await prisma.user.findUnique({ where: { id: arch.id } })).studentStatus === 'ACTIVE');
  check("o'quvchi qayta tiklanmaydi (faol)", (await rs('STUDENT', arch.id)).status >= 400);
  check('guruh tiklandi', (await rs('GROUP', grp.id)).status === 200 && (await prisma.group.findUnique({ where: { id: grp.id } })).isActive === true);
  check('guruh ikki marta tiklanmaydi (409)', (await rs('GROUP', grp.id)).status === 409);
  check('xodim tiklandi', (await rs('EMPLOYEE', emp.id)).status === 200 && (await prisma.user.findUnique({ where: { id: emp.id } })).isActive === true);
  check("o'quvchini 'xodim' sifatida tiklab bo'lmaydi", (await rs('EMPLOYEE', student.id)).status === 404);
  check('lid tiklandi', (await rs('LEAD', lead.id)).status === 200 && (await prisma.lead.findUnique({ where: { id: lead.id } })).archivedAt === null);
  check('rol tiklandi', (await rs('ROLE', role.id)).status === 200 && (await prisma.customRole.findUnique({ where: { id: role.id } })).archivedAt === null);
  check('vazifa qayta ochildi', (await rs('TASK', task.id)).status === 200 && (await prisma.staffTask.findUnique({ where: { id: task.id } })).status === 'TODO');
  const after = (await api(admin, 'GET', '/api/archive')).json;
  check("tiklangandan keyin ro'yxat bo'sh", !find(after, 'STUDENT', arch.id) && !find(after, 'GROUP', grp.id) && !find(after, 'LEAD', lead.id));
  // nom to'qnashuvi: bir xil nomli faol guruh bor bo'lsa tiklanmaydi
  const g2 = await prisma.group.create({ data: { centerId: cid, branchId: A.branch.id, courseId: course0.id, teacherId: teacher.id, name: `Dubl ${rand}`, daysOfWeek: '2,4', startTime: '12:00', endTime: '13:00', isActive: false } });
  await prisma.group.create({ data: { centerId: cid, branchId: A.branch.id, courseId: course0.id, teacherId: teacher.id, name: `Dubl ${rand}`, daysOfWeek: '2,4', startTime: '14:00', endTime: '15:00', isActive: true } });
  check('bir xil nomli faol guruh bor bo\'lsa tiklash 409', (await rs('GROUP', g2.id)).status === 409);
  const audit = await prisma.auditLog.count({ where: { centerId: cid, section: 'archive', action: 'RESTORE' } });
  check('tiklash auditga yozildi', audit >= 6, audit);

  // ---------- Nusxali arxiv: kurs, filial, shablon ----------
  const course = await prisma.course.create({ data: { centerId: cid, name: `O'chiriladigan kurs ${rand}`, monthlyFee: 450000, durationMonths: 6, description: 'Tavsif' } });
  const del1 = await api(admin, 'DELETE', `/api/courses?id=${course.id}`);
  check("kurs o'chirildi", del1.status === 200 && (await prisma.course.findUnique({ where: { id: course.id } })) === null);
  const a1 = (await api(admin, 'GET', '/api/archive?type=COURSE')).json;
  const e1 = (a1.items ?? []).find((i) => i.label.includes(course.name));
  check("o'chirilgan kurs arxivda", !!e1 && e1.type === 'COURSE');
  const snapRow = await prisma.archiveEntry.findFirst({ where: { centerId: cid, entityId: course.id } });
  check('nusxada centerId yo\'q, narx bor', snapRow && snapRow.snapshot.centerId === undefined && snapRow.snapshot.monthlyFee === 450000);
  check("boshqa markaz adminiga ko'rinmaydi va tiklay olmaydi", !((await api(adminB, 'GET', '/api/archive?type=COURSE')).json.items ?? []).some((i) => i.id === e1.id) && (await api(adminB, 'POST', '/api/archive/restore', { type: 'COURSE', id: e1.id })).status === 404);
  check("noto'g'ri tur bilan tiklab bo'lmaydi (BRANCH)", (await rs('BRANCH', e1.id)).status === 404);
  const rc = await rs('COURSE', e1.id);
  const back = await prisma.course.findUnique({ where: { id: course.id } });
  check('kurs shu id bilan tiklandi (narx, davomiylik, markaz)', rc.status === 200 && back && back.monthlyFee === 450000 && back.durationMonths === 6 && back.centerId === cid && back.description === 'Tavsif', JSON.stringify(rc.json));
  check('ikki marta tiklab bo\'lmaydi (409)', (await rs('COURSE', e1.id)).status === 409);

  const br = await prisma.branch.create({ data: { centerId: cid, name: `Filial ${rand}`, address: 'Manzil', phone: '+998900000000' } });
  check("filial o'chirildi", (await api(admin, 'DELETE', `/api/branches?id=${br.id}`)).status === 200);
  const eb = ((await api(admin, 'GET', '/api/archive?type=BRANCH')).json.items ?? []).find((i) => i.label === br.name);
  check("filial arxivda", !!eb);
  const rb = await rs('BRANCH', eb.id);
  const bb = await prisma.branch.findUnique({ where: { id: br.id } });
  check('filial tiklandi (asosiy emas)', rb.status === 200 && bb && bb.isMain === false && bb.address === 'Manzil');
  // filialli kurs: filial o'chirilgan bo'lsa kurs filialsiz tiklanadi
  const br2 = await prisma.branch.create({ data: { centerId: cid, name: `Filial2 ${rand}` } });
  const cb = await prisma.course.create({ data: { centerId: cid, branchId: br2.id, name: `Filialli kurs ${rand}`, monthlyFee: 1000 } });
  await api(admin, 'DELETE', `/api/courses?id=${cb.id}`);
  await api(admin, 'DELETE', `/api/branches?id=${br2.id}`);
  const ecb = ((await api(admin, 'GET', '/api/archive?type=COURSE')).json.items ?? []).find((i) => i.label === cb.name);
  const rcb = await rs('COURSE', ecb.id);
  const cbBack = await prisma.course.findUnique({ where: { id: cb.id } });
  check("filiali o'chirilgan kurs filialsiz tiklanadi", rcb.status === 200 && cbBack && cbBack.branchId === null);

  const tpl = await prisma.messageTemplate.create({ data: { centerId: cid, name: `Shablon ${rand}`, text: 'Salom {{ism}}' } });
  check("SMS shablon o'chirildi", (await api(admin, 'DELETE', `/api/messages/templates/${tpl.id}`)).status === 200);
  check("yo'q shablon 404", (await api(admin, 'DELETE', `/api/messages/templates/${tpl.id}`)).status === 404);
  const et = ((await api(admin, 'GET', '/api/archive?type=MESSAGE_TEMPLATE')).json.items ?? []).find((i) => i.label === tpl.name);
  check('shablon arxivda, tiklandi', !!et && (await rs('MESSAGE_TEMPLATE', et.id)).status === 200 && (await prisma.messageTemplate.findUnique({ where: { id: tpl.id } }))?.text === 'Salom {{ism}}');
  // guruhli kurs o'chirilmaydi: arxiv yozuvi yaratilmaydi
  const cg = await prisma.course.create({ data: { centerId: cid, name: `Guruhli ${rand}`, monthlyFee: 1 } });
  await prisma.group.create({ data: { centerId: cid, branchId: A.branch.id, courseId: cg.id, teacherId: teacher.id, name: `G ${rand}`, daysOfWeek: '1', startTime: '08:00', endTime: '09:00' } });
  const dg = await api(admin, 'DELETE', `/api/courses?id=${cg.id}`);
  check("guruhli kurs o'chirilmaydi va arxiv yozuvi bo'lmaydi", dg.status === 400 && (await prisma.archiveEntry.count({ where: { centerId: cid, entityId: cg.id } })) === 0);
  // parallel tiklash: faqat bittasi
  const c3 = await prisma.course.create({ data: { centerId: cid, name: `Parallel ${rand}`, monthlyFee: 5 } });
  await api(admin, 'DELETE', `/api/courses?id=${c3.id}`);
  const e3 = ((await api(admin, 'GET', '/api/archive?type=COURSE')).json.items ?? []).find((i) => i.label === c3.name);
  const par = await Promise.all([rs('COURSE', e3.id), rs('COURSE', e3.id), rs('COURSE', e3.id)]);
  check('3 parallel tiklashdan faqat bittasi o\'tadi', par.filter((r) => r.status === 200).length === 1 && (await prisma.course.count({ where: { id: c3.id } })) === 1, par.map((r) => r.status));

  // ---------- Sabablar katalogi ----------
  const r0 = await api(admin, 'GET', '/api/archive/reasons?kind=DEPARTURE');
  check('standart ketish sabablari yaratildi', r0.status === 200 && r0.json.reasons.length >= 5);
  const r0b = await api(admin, 'GET', '/api/archive/reasons?kind=DEPARTURE');
  check('qayta so\'rovda takrorlanmaydi', r0b.json.reasons.length === r0.json.reasons.length);
  check("guruhdan chiqarish sabablari alohida", (await api(admin, 'GET', '/api/archive/reasons?kind=GROUP_REMOVAL')).json.reasons.length >= 4);
  check("noto'g'ri sabab turi 400", (await api(admin, 'GET', '/api/archive/reasons?kind=X')).status === 400);
  check("qabulxona faol sabablarni o'qiy oladi", (await api(reception, 'GET', '/api/archive/reasons?kind=DEPARTURE')).json.reasons.length >= 5);
  check("qabulxona sabab qo'sha olmaydi (403)", (await api(reception, 'POST', '/api/archive/reasons', { kind: 'DEPARTURE', name: 'Yangi sabab' })).status === 403);
  const nr = await api(admin, 'POST', '/api/archive/reasons', { kind: 'DEPARTURE', name: ` Test   sabab ${rand} ` });
  check("sabab qo'shildi (bo'shliqlar tozalandi)", nr.status === 201 && nr.json.reason.name === `Test sabab ${rand}`);
  check('takror sabab 409', (await api(admin, 'POST', '/api/archive/reasons', { kind: 'DEPARTURE', name: `Test sabab ${rand}` })).status === 409);
  check('qisqa sabab 400', (await api(admin, 'POST', '/api/archive/reasons', { kind: 'DEPARTURE', name: 'a' })).status === 400);
  const up = await api(admin, 'PATCH', `/api/archive/reasons/${nr.json.reason.id}`, { isActive: false });
  check("sabab o'chirib qo'yildi", up.status === 200 && up.json.reason.isActive === false);
  check("o'chirilgan sabab tanlovda ko'rinmaydi, adminda ko'rinadi", !(await api(reception, 'GET', '/api/archive/reasons?kind=DEPARTURE')).json.reasons.some((r) => r.id === nr.json.reason.id) && (await api(admin, 'GET', '/api/archive/reasons?kind=DEPARTURE&all=1')).json.reasons.some((r) => r.id === nr.json.reason.id));
  check("qabulxona all=1 bilan nofaol sabablarni ko'rmaydi", !(await api(reception, 'GET', '/api/archive/reasons?kind=DEPARTURE&all=1')).json.reasons.some((r) => r.id === nr.json.reason.id));
  check("boshqa markaz sababini o'zgartirib bo'lmaydi (404)", (await api(adminB, 'PATCH', `/api/archive/reasons/${nr.json.reason.id}`, { name: 'Hack sabab' })).status === 404);

  // ---------- Tizim holati ----------
  await prisma.jobRun.create({ data: { centerId: cid, name: 'billing.charges', trigger: 'CRON', status: 'FAILED', failed: 1 } });
  await prisma.messageLog.create({ data: { centerId: cid, channel: 'SMS', kind: 'AUTO', recipientType: 'STUDENT', recipientName: 'Test', text: 'x', status: 'FAILED', error: 'Provayder xatosi' } });
  await prisma.messageLog.create({ data: { centerId: cid, channel: 'TELEGRAM', kind: 'AUTO', recipientType: 'STUDENT', text: 'y', status: 'SENT' } });
  await prisma.storedFile.create({ data: { centerId: cid, data: Buffer.alloc(2048, 1), size: 2048 } });
  const sys = (await api(admin, 'GET', '/api/archive/system')).json;
  check('xotira hajmi hisoblandi', sys.storage?.bytes >= 2048 && sys.storage.files >= 1);
  check('fon vazifalari tarixi va muammolar soni', sys.jobs?.recent?.some((j) => j.name === 'billing.charges') && sys.jobs.problems7d >= 1);
  check("xabarlar: kanal/holat bo'yicha va xatolar ro'yxati", sys.messages?.byChannel?.SMS?.FAILED === 1 && sys.messages.byChannel.TELEGRAM?.SENT === 1 && sys.messages.failed.some((f) => f.error === 'Provayder xatosi'));
  check("integratsiyalar holati (Telegram/SMS/cron) bor", typeof sys.integrations?.telegramBot?.connected === 'boolean' && typeof sys.integrations.sms?.dryRun === 'boolean' && typeof sys.integrations.cron?.secretSet === 'boolean');
  check("moliya: bekor qilingan to'lov/qaytarish soni (faqat o'qish)", Number.isInteger(sys.finance?.voidedPayments) && Number.isInteger(sys.finance?.refunds));
  const sysText = JSON.stringify(sys);
  check('maxfiy kalit/parol/token javobda yo\'q', !/password|secret"?:\s*"|token"?:\s*"|sealed/i.test(sysText.replace(/secretSet/g, '')), sysText.slice(0, 200));
  const sysB = (await api(adminB, 'GET', '/api/archive/system')).json;
  check('boshqa markaz statistikasi aralashmaydi', sysB.storage.bytes === 0 && !(sysB.messages.failed ?? []).some((f) => f.error === 'Provayder xatosi'));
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
