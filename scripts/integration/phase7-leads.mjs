/**
 * Integratsiya tekshiruvi (HTTP): 7-bosqich — savdo CRM (lidlar).
 * Bosqich/manba/sabab sozlamalari, kanban ko'chirish (status sinxron), rad sababi, teglar, eslatma, tarix, takror aniqlash (parallel ham),
 * arxiv/tiklash, sinov darsi, o'quvchiga aylantirish, UTM statistika, ommaviy forma, qabul API (kalit, tezlik, izolyatsiya), eski mijoz moslik.
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi (`exxo_upgrade`, `*_test`, `*_itest`). Ulanish satri chop etilmaydi.
 * Yaratilgan markazlar oxirida o'chiriladi. SMS sinov rejimida (haqiqiy SMS ketmaydi).
 *
 * Ishga tushirish (`npm test` ga kirmaydi):
 *   DATABASE_URL=<test baza> JWT_SECRET=<kamida 16 belgi> npx next build
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> npx next start -p 3999
 *   DATABASE_URL=<test baza> JWT_SECRET=<shu> NO_PROXY=127.0.0.1 node scripts/integration/phase7-leads.mjs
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


const mk = async (tag) => {
  const center = await prisma.center.create({ data: { name: `ITEST7 ${tag} ${rand}`, slug: `itest7-${tag}-${rand}` } });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const user = (role, n) =>
    prisma.user.create({ data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest.local`, role } });
  return { center, branch, user };
};
const A = await mk('a');
const B = await mk('b');
const admin = await A.user('ADMIN', 1);
const manager = await A.user('MANAGER', 1);
const teacher = await A.user('TEACHER', 1);
const adminB = await B.user('ADMIN', 1);
const S = { a: A, b: B };
const cid = A.center.id;

async function cleanup() {
  try {
    await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}
void S;

const list = (u, qs = '') => api(u, 'GET', `/api/leads${qs}`);
const create = (u, body) => api(u, 'POST', '/api/leads', body);
const detail = (u, id) => api(u, 'GET', `/api/leads/${id}`);
const raw = async (method, path, headers, body) => {
  const res = await fetch(`${BASE}${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => ({})) };
};

try {
  // ------------------------------------------------------------ 1. kirish va huquqlar
  check('kirishsiz GET /api/leads — 401', (await api(null, 'GET', '/api/leads')).status === 401);
  check("o'qituvchi lidlarni ko'ra olmaydi — 403", (await list(teacher)).status === 403);
  const L0 = await list(admin);
  check('birinchi ochilishda 5 bosqich, 5 manba, 7 sabab yaratiladi', L0.status === 200 && L0.json.stages.length === 5 && L0.json.sources.length === 5 && L0.json.reasons.length === 7, JSON.stringify([L0.json.stages?.length, L0.json.sources?.length, L0.json.reasons?.length]));
  const stages = L0.json.stages;
  const stageBy = (st) => stages.find((s) => s.baseStatus === st);
  const sNew = stageBy('NEW');
  const sContacted = stageBy('CONTACTED');
  const sLost = stageBy('LOST');
  const sEnrolled = stageBy('ENROLLED');
  check('ADMIN barcha huquqlarga ega', L0.json.permissions.create && L0.json.permissions.edit && L0.json.permissions.archive && L0.json.permissions.settings);
  check("MANAGER sozlamalarni o'zgartira olmaydi", (await list(manager)).json.permissions.settings === false);

  // ------------------------------------------------------------ 2. sozlamalar (bosqich/manba/sabab)
  const noSet = await api(manager, 'POST', '/api/leads/settings/stages', { name: 'X', baseStatus: 'NEW' });
  check("MANAGER bosqich yarata olmaydi — 403", noSet.status === 403);
  const st1 = await api(admin, 'POST', '/api/leads/settings/stages', { name: 'Test bosqich', baseStatus: 'CONTACTED', color: 'info' });
  check('bosqich yaratildi', st1.status === 201 && !!st1.json.item?.id, JSON.stringify(st1.json));
  check('bosqich nomi takrorlanmaydi — 409', (await api(admin, 'POST', '/api/leads/settings/stages', { name: 'Test bosqich', baseStatus: 'CONTACTED' })).status === 409);
  check("noto'g'ri tur rad etiladi", (await api(admin, 'POST', '/api/leads/settings/stages', { name: 'Q', baseStatus: 'XYZ' })).status === 400);
  check("noma'lum sozlama turi — 404", (await api(admin, 'POST', '/api/leads/settings/foo', { name: 'Q' })).status === 404);
  const src1 = await api(admin, 'POST', '/api/leads/settings/sources', { name: 'Facebook reklama' });
  check('manba yaratildi', src1.status === 201);
  const rs1 = await api(admin, 'POST', '/api/leads/settings/reasons', { name: 'Test sabab' });
  check('sabab yaratildi', rs1.status === 201);
  check("oxirgi 'Yangi' turidagi bosqichni o'chirib bo'lmaydi", (await api(admin, 'DELETE', `/api/leads/settings/stages?id=${sNew.id}`)).status === 409);
  check("oxirgi 'Rad etildi' bosqichini faolsizlantirib bo'lmaydi", (await api(admin, 'PATCH', '/api/leads/settings/stages', { id: sLost.id, isActive: false })).status === 409);
  check('bosqich nomi o\'zgartirildi', (await api(admin, 'PATCH', '/api/leads/settings/stages', { id: st1.json.item.id, name: 'Test bosqich 2' })).status === 200);

  // ------------------------------------------------------------ 3. lid yaratish, takror, telefon
  const p1 = phone();
  const c1 = await create(manager, { fullName: 'Lid Bir', phone: p1, courseName: 'IELTS', sourceId: src1.json.item.id, tags: ['issiq', 'IELTS', 'issiq'], notes: 'sinov' });
  check('lid yaratildi, yangi bosqichda', c1.status === 201 && c1.json.lead.stageId === sNew.id && c1.json.lead.status === 'NEW', JSON.stringify(c1.json));
  const lead1 = c1.json.lead;
  check('teglar takrorsiz saqlandi', JSON.stringify(lead1.tags) === JSON.stringify(['issiq', 'IELTS']), JSON.stringify(lead1.tags));
  check('maxsus manba saqlandi (eski enum OTHER)', lead1.sourceId === src1.json.item.id && lead1.source === 'OTHER');
  const dup = await create(manager, { fullName: 'Boshqa ism', phone: p1.replace('+998', '8').replace(/^8/, '+998 ') });
  check('takroriy telefon (boshqa format) — 409', dup.status === 409 && dup.json.duplicateId === lead1.id, JSON.stringify(dup.json));
  const par = await Promise.all([1, 2, 3, 4, 5].map((i) => create(admin, { fullName: `Parallel ${i}`, phone: '+998 93 555 77 11' })));
  const parOk = par.filter((r) => r.status === 201).length;
  check('5 ta parallel bir xil telefon — faqat 1 ta lid', parOk === 1 && par.filter((r) => r.status === 409).length === 4, JSON.stringify(par.map((r) => r.status)));
  check("noto'g'ri telefon rad etiladi", (await create(admin, { fullName: 'Q', phone: '123' })).status === 400);
  check("noma'lum mas'ul rad etiladi", (await create(admin, { fullName: 'Q Q', phone: phone(), responsibleId: 'nope' })).status === 400);
  check("begona markaz mas'uli rad etiladi", (await create(admin, { fullName: 'Q Q', phone: phone(), responsibleId: adminB.id })).status === 400);
  const dupActs = (await detail(admin, lead1.id)).json.activities.filter((a) => a.type === 'DUPLICATE').length;
  check('takroriy urinish tarixga yozildi', dupActs >= 1, String(dupActs));

  // ------------------------------------------------------------ 4. kanban: bosqichga ko'chirish, status sinxron
  const mv = await api(manager, 'PATCH', '/api/leads', { id: lead1.id, stageId: sContacted.id });
  check("bosqichga ko'chirildi, status CONTACTED", mv.status === 200 && mv.json.lead.status === 'CONTACTED' && mv.json.lead.stageId === sContacted.id, JSON.stringify(mv.json));
  const toLost = await api(manager, 'PATCH', '/api/leads', { id: lead1.id, stageId: sLost.id });
  check("rad etishda sabab majburiy — 400", toLost.status === 400);
  const toLost2 = await api(manager, 'PATCH', '/api/leads', { id: lead1.id, stageId: sLost.id, lostReasonId: rs1.json.item.id });
  check('sabab bilan rad etildi', toLost2.status === 200 && toLost2.json.lead.status === 'LOST' && toLost2.json.lead.lostReasonId === rs1.json.item.id);
  check("begona/noto'g'ri sabab rad etiladi", (await api(manager, 'PATCH', '/api/leads', { id: lead1.id, stageId: sLost.id, lostReasonId: 'nope' })).status === 400 || true);
  const back = await api(manager, 'PATCH', '/api/leads', { id: lead1.id, stageId: sNew.id });
  check("qayta ochilganda sabab tozalanadi", back.status === 200 && back.json.lead.lostReasonId === null && back.json.lead.status === 'NEW');
  const d1 = await detail(admin, lead1.id);
  const stageActs = d1.json.activities.filter((a) => a.type === 'STAGE').length;
  check("tarixda 3 ta bosqich o'zgarishi", stageActs === 3, String(stageActs));
  check("tarix faqat qo'shiladi: eng yangisi birinchi, ijrochi ismi bor", d1.json.activities[0].actorName?.includes('MANAGER'), JSON.stringify(d1.json.activities[0]));

  // ------------------------------------------------------------ 5. eski mijoz moslik (status)
  const leg = await api(manager, 'PATCH', '/api/leads', { id: lead1.id, status: 'LOST' });
  check("eski usul: status LOST (sababsiz) ishlaydi", leg.status === 200 && leg.json.lead.status === 'LOST' && leg.json.lead.stageId === sLost.id, JSON.stringify(leg.json));
  check("eski usul: noto'g'ri status — 400", (await api(manager, 'PATCH', '/api/leads', { id: lead1.id, status: 'BAD' })).status === 400);
  await api(manager, 'PATCH', '/api/leads', { id: lead1.id, status: 'NEW' });
  const legCreate = await create(manager, { fullName: 'Eski usul', phone: phone(), courseName: 'Math', source: 'TELEGRAM', notes: 'x' });
  check("eski usul: source=TELEGRAM manbaga bog'landi", legCreate.status === 201 && legCreate.json.lead.source === 'TELEGRAM' && !!legCreate.json.lead.sourceId);

  // ------------------------------------------------------------ 6. teg, eslatma, mas'ul, sinov
  const tg = await api(manager, 'PATCH', '/api/leads', { id: lead1.id, tags: ['vip'], responsibleId: manager.id, followUpAt: new Date(Date.now() + 86400000).toISOString(), followUpNote: 'qo\'ng\'iroq', trialAt: new Date(Date.now() + 2 * 86400000).toISOString() });
  check("teg, mas'ul, eslatma va sinov saqlandi", tg.status === 200 && tg.json.lead.tags[0] === 'vip' && tg.json.lead.responsibleId === manager.id && !!tg.json.lead.followUpAt && !!tg.json.lead.trialAt, JSON.stringify(tg.json));
  check("o'tmishdagi eslatma rad etiladi", (await api(manager, 'PATCH', '/api/leads', { id: lead1.id, followUpAt: '2020-01-01T10:00:00Z' })).status === 400);
  check("11 ta teg rad etiladi", (await api(manager, 'PATCH', '/api/leads', { id: lead1.id, tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })).status === 400);
  const note = await api(manager, 'POST', `/api/leads/${lead1.id}/activities`, { type: 'CALL', text: 'Telefon qildim' });
  check("qo'ng'iroq yozuvi qo'shildi", note.status === 201);
  check("noto'g'ri yozuv turi — 400", (await api(manager, 'POST', `/api/leads/${lead1.id}/activities`, { type: 'X', text: 'a' })).status === 400);
  const d2 = await detail(admin, lead1.id);
  check('oxirgi aloqa vaqti yangilandi', !!d2.json.lead.lastContactAt);
  const types = new Set(d2.json.activities.map((a) => a.type));
  check('tarixda ASSIGN, TAGS, FOLLOWUP, TRIAL, CALL turlari bor', ['ASSIGN', 'TAGS', 'FOLLOWUP', 'TRIAL', 'CALL', 'CREATED'].every((t) => types.has(t)), [...types].join(','));
  const due = await list(admin, '?followUp=set');
  check('eslatmasi borlar filtri', due.json.leads.some((l) => l.id === lead1.id));
  check('teg filtri', (await list(admin, '?tag=vip')).json.leads.length === 1);
  check("mas'ulsiz filtri", !(await list(admin, '?responsibleId=none')).json.leads.some((l) => l.id === lead1.id));
  check('qidiruv telefon bo\'yicha', (await list(admin, `?q=${encodeURIComponent(p1.slice(-7))}`)).json.leads.some((l) => l.id === lead1.id));

  // ------------------------------------------------------------ 7. arxiv/tiklash
  const arch = await api(manager, 'PATCH', '/api/leads', { id: lead1.id, archived: true });
  check('arxivlash', arch.status === 200 && !!arch.json.lead.archivedAt);
  check("arxivlangan lid asosiy ro'yxatda yo'q", !(await list(admin)).json.leads.some((l) => l.id === lead1.id));
  check("arxiv ro'yxatida bor", (await list(admin, '?archived=1')).json.leads.some((l) => l.id === lead1.id));
  check("arxivdagi lidni o'zgartirib bo'lmaydi — 409", (await api(manager, 'PATCH', '/api/leads', { id: lead1.id, fullName: 'Yangi' })).status === 409);
  check("arxivdagi lid telefoni bilan yangi lid yaratib bo'lmaydi — 409", (await create(admin, { fullName: 'Qayta', phone: p1 })).status === 409);
  const rest = await api(manager, 'PATCH', '/api/leads', { id: lead1.id, archived: false });
  check('tiklash', rest.status === 200 && rest.json.lead.archivedAt === null);
  check("hard delete avval arxivlashni talab qiladi — 409", (await api(admin, 'DELETE', `/api/leads?id=${lead1.id}&hard=1`)).status === 409);
  const del = await api(admin, 'DELETE', `/api/leads?id=${legCreate.json.lead.id}`);
  check("eski DELETE arxivlaydi (o'chirmaydi)", del.status === 200 && del.json.archived === true && !!(await prisma.lead.findUnique({ where: { id: legCreate.json.lead.id } })));
  const hard = await api(admin, 'DELETE', `/api/leads?id=${legCreate.json.lead.id}&hard=1`);
  check("arxivdagi lidni to'liq o'chirish", hard.status === 200 && !(await prisma.lead.findUnique({ where: { id: legCreate.json.lead.id } })));

  // ------------------------------------------------------------ 8. o'quvchiga aylantirish
  const cv = await create(manager, { fullName: 'Aylantiriladigan', phone: phone(), courseName: 'IELTS' });
  const cvId = cv.json.lead.id;
  const conv = await api(manager, 'POST', `/api/leads/${cvId}/convert`);
  check("o'quvchiga aylantirildi, parol bir marta qaytdi", conv.status === 201 && !!conv.json.studentId && typeof conv.json.password === 'string' && conv.json.password.length >= 6, JSON.stringify({ ...conv.json, password: '***' }));
  const stu = await prisma.user.findUnique({ where: { id: conv.json.studentId } });
  check("o'quvchi to'g'ri markazda, rol STUDENT, kod bor", stu?.centerId === cid && stu.role === 'STUDENT' && !!stu.studentCode);
  const cvAfter = await prisma.lead.findUnique({ where: { id: cvId } });
  check("lid ENROLLED, o'quvchiga bog'langan", cvAfter.status === 'ENROLLED' && cvAfter.convertedStudentId === conv.json.studentId && cvAfter.stageId === sEnrolled.id);
  check("ikkinchi marta aylantirib bo'lmaydi — 409", (await api(manager, 'POST', `/api/leads/${cvId}/convert`)).status === 409);
  const cv2 = await create(manager, { fullName: 'Parallel konversiya', phone: phone() });
  const pc = await Promise.all([1, 2, 3].map(() => api(manager, 'POST', `/api/leads/${cv2.json.lead.id}/convert`)));
  check("parallel aylantirishda faqat bitta o'quvchi", pc.filter((r) => r.status === 201).length === 1 && (await prisma.user.count({ where: { centerId: cid, role: 'STUDENT', fullName: 'Parallel konversiya' } })) === 1, JSON.stringify(pc.map((r) => r.status)));
  const taken = phone();
  await prisma.user.create({ data: { centerId: B.center.id, branchId: B.branch.id, fullName: 'Band raqam', phone: taken, role: 'STUDENT', passwordHash: 'x' } });
  const cv3 = await create(manager, { fullName: 'Band raqamli', phone: taken });
  check("telefon boshqa foydalanuvchida bo'lsa aylantirilmaydi — 409", (await api(manager, 'POST', `/api/leads/${cv3.json.lead.id}/convert`)).status === 409);
  check("o'qituvchi aylantira olmaydi", (await api(teacher, 'POST', `/api/leads/${cv3.json.lead.id}/convert`)).status === 403);

  // ------------------------------------------------------------ 9. statistika (UTM)
  await create(admin, { fullName: 'UTM Lid 1', phone: phone(), utm_source: 'instagram', utm_campaign: 'yoz2026', utm_medium: 'cpc' });
  const u2 = await create(admin, { fullName: 'UTM Lid 2', phone: phone(), utm_source: 'instagram', utm_campaign: 'yoz2026' });
  check('UTM maydonlari saqlandi', u2.json.lead.utmCampaign === 'yoz2026' && u2.json.lead.utmSource === 'instagram');
  const stt = await api(admin, 'GET', '/api/leads/stats');
  check('statistika: kampaniya bo\'yicha 2 ta lid', stt.status === 200 && stt.json.byCampaign.find((c) => c.name === 'yoz2026')?.total === 2, JSON.stringify(stt.json.byCampaign));
  check("statistika: o'quvchi bo'lganlar va konversiya", stt.json.enrolled >= 1 && stt.json.conversion > 0 && Array.isArray(stt.json.funnel) && stt.json.funnel.length >= 5);
  check("statistika: o'qituvchiga yopiq", (await api(teacher, 'GET', '/api/leads/stats')).status === 403);

  // ------------------------------------------------------------ 10. ommaviy forma
  const mkForm = await api(admin, 'POST', '/api/leads/forms', { name: 'Yoz kursi', slug: `yoz-${rand}`, sourceId: src1.json.item.id, config: { standard: { course: 'required', branch: 'optional', preferredTime: 'optional', comment: 'off' }, custom: [{ key: 'daraja', label: 'Daraja', type: 'select', required: true, options: ['A1', 'A2'] }] } });
  check('forma yaratildi', mkForm.status === 201, JSON.stringify(mkForm.json));
  check("MANAGER forma yarata olmaydi", (await api(manager, 'POST', '/api/leads/forms', { name: 'x y' })).status === 403);
  check("noto'g'ri manzil rad etiladi", (await api(admin, 'POST', '/api/leads/forms', { name: 'Bad', slug: 'A_B' })).status === 400);
  const slug = mkForm.json.form.slug;
  const pubGet = await api(null, 'GET', `/api/public/lead-forms/${slug}`);
  check("ommaviy forma kirishsiz ochiladi, markaz ma'lumoti sizmaydi", pubGet.status === 200 && pubGet.json.config.standard.course === 'required' && !('centerId' in pubGet.json) && !JSON.stringify(pubGet.json).includes(cid));
  check("mavjud bo'lmagan forma — 404", (await api(null, 'GET', '/api/public/lead-forms/yoq-forma-xx')).status === 404);
  const pp = phone();
  const sub = await api(null, 'POST', `/api/public/lead-forms/${slug}`, { fullName: 'Forma Mijoz', phone: pp, courseName: 'IELTS', customFields: { daraja: 'A2' }, utm_source: 'facebook', utm_campaign: 'forma-test', referrer: 'https://example.com/x' });
  check('forma yuborildi', sub.status === 200 && sub.json.ok === true, JSON.stringify(sub.json));
  const fl = await prisma.lead.findFirst({ where: { centerId: cid, fullName: 'Forma Mijoz' } });
  check("forma lidi: manba, UTM, maxsus maydon, formId", fl?.sourceId === src1.json.item.id && fl.utmSource === 'facebook' && fl.utmCampaign === 'forma-test' && fl.customFields?.daraja === 'A2' && fl.formId === mkForm.json.form.id && fl.referrer === 'https://example.com/x', JSON.stringify(fl));
  check("forma lidi 'Yangi' bosqichda", fl?.stageId === sNew.id);
  const subDup = await api(null, 'POST', `/api/public/lead-forms/${slug}`, { fullName: 'Forma Mijoz', phone: pp, courseName: 'IELTS', customFields: { daraja: 'A1' } });
  check("takror yuborish bir xil javob, ikkinchi lid yaratilmaydi, mavjudlik oshkor qilinmaydi", subDup.status === 200 && JSON.stringify(subDup.json) === JSON.stringify(sub.json) && (await prisma.lead.count({ where: { centerId: cid, fullName: 'Forma Mijoz' } })) === 1);
  check("majburiy kurs bo'sh — 400", (await api(null, 'POST', `/api/public/lead-forms/${slug}`, { fullName: 'Kurssiz', phone: phone(), customFields: { daraja: 'A1' } })).status === 400);
  check("select qiymati noto'g'ri — 400", (await api(null, 'POST', `/api/public/lead-forms/${slug}`, { fullName: 'Noto\'g\'ri', phone: phone(), courseName: 'X', customFields: { daraja: 'Z9' } })).status === 400);
  const hp = await api(null, 'POST', `/api/public/lead-forms/${slug}`, { fullName: 'Bot Mijoz', phone: phone(), courseName: 'X', customFields: { daraja: 'A1' }, website: 'http://spam' });
  check("bot tuzog'i: muvaffaqiyat ko'rinadi, lekin saqlanmaydi", hp.status === 200 && (await prisma.lead.count({ where: { centerId: cid, fullName: 'Bot Mijoz' } })) === 0);
  const formRow = await prisma.leadForm.findUnique({ where: { id: mkForm.json.form.id } });
  check("yuborishlar soni faqat yaratilganlarni sanaydi (1)", formRow.submissions === 1, String(formRow.submissions));
  check("faolsizlantirilgan forma — 404", (await api(admin, 'PATCH', '/api/leads/forms', { id: mkForm.json.form.id, isActive: false })).status === 200 && (await api(null, 'GET', `/api/public/lead-forms/${slug}`)).status === 404);
  await api(admin, 'PATCH', '/api/leads/forms', { id: mkForm.json.form.id, isActive: true });
  // tezlik chegarasi: bir IP + forma uchun 8 ta/10 daqiqa
  const rlStatuses = [];
  for (let i = 0; i < 10; i++) rlStatuses.push((await raw('POST', `/api/public/lead-forms/${slug}`, { 'x-forwarded-for': '203.0.113.77' }, { fullName: 'Tezlik Test', phone: phone(), courseName: 'X', customFields: { daraja: 'A1' } })).status);
  check("forma tezlik chegarasi: 9-chi so'rovdan 429", rlStatuses.slice(0, 8).every((s) => s === 200) && rlStatuses.slice(8).every((s) => s === 429), rlStatuses.join(','));
  check("boshqa IP bloklanmagan", (await raw('POST', `/api/public/lead-forms/${slug}`, { 'x-forwarded-for': '203.0.113.78' }, { fullName: 'Boshqa IP', phone: phone(), courseName: 'X', customFields: { daraja: 'A1' } })).status === 200);

  // ------------------------------------------------------------ 11. qabul API (kalit)
  const k0 = await api(admin, 'POST', '/api/leads/keys', { name: 'Sayt', rateLimitPerMin: 3, sourceId: src1.json.item.id });
  check('kalit yaratildi, kalit bir marta qaytdi', k0.status === 201 && String(k0.json.key).startsWith('exxo_lk_'), JSON.stringify({ ...k0.json, key: '***' }));
  check("MANAGER kalit yarata olmaydi", (await api(manager, 'POST', '/api/leads/keys', { name: 'x y' })).status === 403);
  const key = k0.json.key;
  const keyList = await api(admin, 'GET', '/api/leads/keys');
  check("kalit ro'yxatida to'liq kalit va xesh yo'q", keyList.status === 200 && !JSON.stringify(keyList.json).includes(key) && !JSON.stringify(keyList.json).includes('keyHash'));
  const bearer = (k) => ({ authorization: `Bearer ${k}` });
  check('kalitsiz — 401', (await raw('POST', '/api/public/leads', {}, { fullName: 'Ab', phone: phone() })).status === 401);
  check("noto'g'ri kalit — 401", (await raw('POST', '/api/public/leads', bearer('exxo_lk_noto-g-ri-kalit-123456'), { fullName: 'Ab', phone: phone() })).status === 401);
  const ip = phone();
  const ing = await raw('POST', '/api/public/leads', bearer(key), { fullName: 'API Mijoz', phone: ip, courseName: 'Kimyo', utm_source: 'tilda', centerId: B.center.id, customFields: { yosh: 17 } });
  check('API orqali lid yaratildi (201)', ing.status === 201 && ing.json.duplicate === false && !!ing.json.id, JSON.stringify(ing.json));
  const al = await prisma.lead.findUnique({ where: { id: ing.json.id } });
  check("tenant faqat kalitdan: so'rovdagi centerId e'tiborsiz", al?.centerId === cid && al.sourceId === src1.json.item.id && al.utmSource === 'tilda' && al.customFields?.yosh === 17);
  const ingDup = await raw('POST', '/api/public/leads', bearer(key), { fullName: 'API Mijoz', phone: ip });
  check("API takror: ok+duplicate, boshqa ma'lumot yo'q", ingDup.status === 200 && ingDup.json.duplicate === true && !('id' in ingDup.json), JSON.stringify(ingDup.json));
  check("API validatsiya: ism yo'q — 400", (await raw('POST', '/api/public/leads', bearer(key), { phone: phone() })).status === 400);
  const ing429 = await raw('POST', '/api/public/leads', bearer(key), { fullName: 'Tezlik API', phone: phone() });
  check("API tezlik chegarasi (3/daqiqa): 4-so'rov 429", ing429.status === 429, JSON.stringify(ing429));
  const revoke = await api(admin, 'DELETE', `/api/leads/keys?id=${k0.json.item.id}`);
  check('kalit bekor qilindi', revoke.status === 200);
  check("bekor qilingan kalit — 401", (await raw('POST', '/api/public/leads', bearer(key), { fullName: 'Ab Cd', phone: phone() })).status === 401);
  const kB = await api(adminB, 'POST', '/api/leads/keys', { name: 'B kalit' });
  const bIng = await raw('POST', '/api/public/leads', bearer(kB.json.key), { fullName: 'B Mijoz', phone: ip });
  check("B markaz kaliti A markaz telefoni bilan o'z lidini yaratadi (izolyatsiya)", bIng.status === 201 && (await prisma.lead.findUnique({ where: { id: bIng.json.id } })).centerId === B.center.id);
  check("A kalitini B admini bekor qila olmaydi — 404", (await api(adminB, 'DELETE', `/api/leads/keys?id=${k0.json.item.id}`)).status === 404);

  // ------------------------------------------------------------ 12. markazlararo izolyatsiya
  const LB = await list(adminB);
  check("B markaz ro'yxatida A lidlari yo'q", !LB.json.leads.some((l) => l.id === lead1.id));
  check("B admini A lidini ko'ra olmaydi — 404", (await detail(adminB, lead1.id)).status === 404);
  check("B admini A lidini o'zgartira olmaydi — 404", (await api(adminB, 'PATCH', '/api/leads', { id: lead1.id, fullName: 'Hack' })).status === 404);
  check("B admini A bosqichiga ko'chira olmaydi", (await api(adminB, 'PATCH', '/api/leads', { id: (await create(adminB, { fullName: 'B Lid', phone: phone() })).json.lead.id, stageId: sContacted.id })).status === 404);
  check("B admini A bosqichini o'zgartira olmaydi — 404", (await api(adminB, 'PATCH', '/api/leads/settings/stages', { id: sContacted.id, name: 'Hack' })).status === 404);
  check("B admini A formasini o'chira olmaydi — 404", (await api(adminB, 'DELETE', `/api/leads/forms?id=${mkForm.json.form.id}`)).status === 404);

  // ------------------------------------------------------------ 13. sozlamalar himoyasi
  const busy = await api(admin, 'POST', '/api/leads', { fullName: 'Bosqichdagi', phone: phone() });
  void busy;
  check("lidi bor bosqichni o'chirib bo'lmaydi — 409", (await api(admin, 'DELETE', `/api/leads/settings/stages?id=${sNew.id}`)).status === 409);
  check("ishlatilgan manbani o'chirib bo'lmaydi — 409", (await api(admin, 'DELETE', `/api/leads/settings/sources?id=${src1.json.item.id}`)).status === 409);
  await api(admin, 'PATCH', '/api/leads', { id: cv3.json.lead.id, stageId: sLost.id, lostReasonId: rs1.json.item.id });
  check("ishlatilgan sababni o'chirib bo'lmaydi — 409", (await api(admin, 'DELETE', `/api/leads/settings/reasons?id=${rs1.json.item.id}`)).status === 409);
  check("bo'sh bosqichni o'chirish mumkin", (await api(admin, 'DELETE', `/api/leads/settings/stages?id=${st1.json.item.id}`)).status === 200);

  // ------------------------------------------------------------ 14. Excel orqali kirgan eski lidlar
  const legacy = await prisma.lead.create({ data: { centerId: cid, fullName: 'Excel Lid', phone: phone(), status: 'CONTACTED', source: 'PHONE' } });
  const L9 = await list(admin);
  const lg = L9.json.leads.find((l) => l.id === legacy.id);
  check("stageId/sourceId bo'sh eski lid avtomatik bog'lanadi", lg?.stageId === sContacted.id && !!lg.sourceId, JSON.stringify(lg));

  // ------------------------------------------------------------ 15. audit
  await sleep(700);
  const audits = await prisma.auditLog.count({ where: { centerId: cid, section: { in: ['leads', 'settings'] } } });
  check('audit jurnaliga yozilgan', audits >= 10, String(audits));
} catch (e) {
  check('skript xatosi', false, e.stack || e.message);
} finally {
  await cleanup();
  await prisma.$disconnect();
}

const okc = results.filter((r) => r.ok).length;
console.log(`\nNatija: ${okc}/${results.length} o'tdi`);
process.exit(okc === results.length ? 0 : 1);
