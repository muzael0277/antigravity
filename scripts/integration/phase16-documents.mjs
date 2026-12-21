/**
 * Integratsiya tekshiruvi (HTTP): 16-bosqich — hujjat generatori.
 *
 * Qamrov: huquqlar; shablonlar (standart, tahrir, noma'lum o'rinbosar, tiklash); logo (rasm turi sniff, SVG rad);
 * namuna (raqamsiz, bazaga yozilmaydi); sertifikat/diplom/ID karta/oferta/davomat varag'i berish (ketma-ket raqam,
 * PARALLEL so'rovda bo'shliqsiz va takrorsiz); saqlangan nusxadan qayta chop etish (shablon keyin o'zgarsa ham o'zgarmaydi);
 * bekor qilish; ommaviy QR tekshiruvi (maskalangan ism, shaxsiy ma'lumot yo'q); ota-ona kirish kartasi (parol saqlanmaydi);
 * markazlararo izolyatsiya.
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
  const center = await prisma.center.create({ data: { name: `ITEST16 ${tag} ${rand}`, slug: `itest16-${tag}-${rand}`, phone: '+998901112233', address: 'Toshkent, Test 1' } });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({ data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n} ${rand}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest16.local`, role, ...extra } });
  return { center, branch, mkUser };
};
const A = await mkCenter('a');
const B = await mkCenter('b');
const cid = A.center.id;
const admin = await A.mkUser('ADMIN', 1);
const reception = await A.mkUser('RECEPTION', 1);
const teacher = await A.mkUser('TEACHER', 1);
const teacher2 = await A.mkUser('TEACHER', 2);
const s1 = await A.mkUser('STUDENT', 1, { studentCode: `D1${rand}`, phone: '+998935556677', fullName: 'Valiyev Olim Karim' });
const s2 = await A.mkUser('STUDENT', 2, { studentCode: `D2${rand}` });
const parent = await A.mkUser('PARENT', 1, { phone: `+99890${Math.floor(1000000 + Math.random() * 8999999)}` });
const parentNoLogin = await prisma.user.create({ data: { centerId: cid, branchId: A.branch.id, fullName: `Kirishsiz ${rand}`, role: 'PARENT' } });
const adminB = await B.mkUser('ADMIN', 1);
const sB = await B.mkUser('STUDENT', 1);
const parentB = await B.mkUser('PARENT', 1, { phone: `+99891${Math.floor(1000000 + Math.random() * 8999999)}` });
const course = await prisma.course.create({ data: { centerId: cid, name: 'K', monthlyFee: 1 } });
const mkGroup = (name, t) => prisma.group.create({ data: { centerId: cid, branchId: A.branch.id, courseId: course.id, teacherId: t.id, name, daysOfWeek: '1,3,5', startTime: '10:00', endTime: '11:00', isActive: true } });
const G1 = await mkGroup('Davomat G1', teacher);
const G2 = await mkGroup('Davomat G2', teacher2);
for (const s of [s1, s2]) await prisma.groupStudent.create({ data: { centerId: cid, groupId: G1.id, studentId: s.id } });

async function cleanup() {
  try {
    await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}
const year = new Date(Date.now() + 5 * 3600e3).getUTCFullYear();
const issue = (user, body) => api(user, 'POST', '/api/documents/issue', body);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

try {
  // ---------- Ruxsatlar ----------
  check('kirishsiz shablonlar 401', (await api(null, 'GET', '/api/documents/templates')).status === 401);
  check("o'quvchi hujjat bo'limiga kira olmaydi (403)", (await api(s1, 'GET', '/api/documents/templates')).status === 403);
  check("ota-ona hujjat bo'limiga kira olmaydi (403)", (await api(parent, 'GET', '/api/documents/templates')).status === 403);
  check("o'qituvchi sertifikat bera olmaydi (403)", (await issue(teacher, { kind: 'CERTIFICATE', studentId: s1.id, params: { courseName: 'X' } })).status === 403);
  check("noto'g'ri tur 400", (await issue(admin, { kind: 'NOMA', studentId: s1.id })).status === 400);

  // ---------- Shablonlar ----------
  const t0 = await api(reception, 'GET', '/api/documents/templates');
  check('6 ta hujjat turi, standart matnlar', t0.status === 200 && t0.json.kinds.length === 6 && t0.json.kinds.find((k) => k.kind === 'OFFER').custom === false && t0.json.kinds.find((k) => k.kind === 'CERTIFICATE').body.includes('{{studentName}}'));
  check('ruxsat etilgan qog\'oz o\'lchamlari: ID karta faqat CARD, sertifikat A4/A5', JSON.stringify(t0.json.kinds.find((k) => k.kind === 'STUDENT_ID_CARD').papers) === '["CARD"]' && t0.json.kinds.find((k) => k.kind === 'CERTIFICATE').papers.includes('A5'));
  check("qabulxona shablonni o'zgartira olmaydi (403)", (await api(reception, 'PUT', '/api/documents/templates', { kind: 'CERTIFICATE', body: 'x' })).status === 403);
  check("noma'lum o'rinbosar 400", (await api(admin, 'PUT', '/api/documents/templates', { kind: 'CERTIFICATE', body: 'Salom {{parol}}' })).status === 400);
  check("sertifikatga 58 mm 400", (await api(admin, 'PUT', '/api/documents/templates', { kind: 'CERTIFICATE', options: { paper: '58' } })).status === 400);
  check('shablon saqlandi', (await api(admin, 'PUT', '/api/documents/templates', { kind: 'CERTIFICATE', title: 'IFTIXOR YORLIG\'I', body: 'MAXSUS: {{studentName}} — {{courseName}} ({{documentNumber}})', options: { paper: 'A5', accent: '#aa0000' } })).status === 200);
  const t1 = (await api(admin, 'GET', '/api/documents/templates')).json.kinds.find((k) => k.kind === 'CERTIFICATE');
  check('saqlangan shablon qaytadi', t1.custom && t1.title.includes('IFTIXOR') && t1.options.paper === 'A5' && t1.options.accent === '#aa0000');
  check("direktor ismi saqlandi", (await api(admin, 'PUT', '/api/documents/settings', { directorName: 'Karimov D.' })).status === 200);
  check("qabulxona direktor ismini o'zgartira olmaydi (403)", (await api(reception, 'PUT', '/api/documents/settings', { directorName: 'X' })).status === 403);

  // ---------- Logo ----------
  const form = (bytes, type, name) => { const f = new FormData(); f.append('file', new Blob([bytes], { type }), name); return f; };
  const upLogo = (user, bytes, type, name) => raw(user, 'POST', '/api/documents/logo', form(bytes, type, name), true);
  check('logo: matn fayli 400', (await upLogo(admin, Buffer.from('salom'), 'image/png', 'a.png')).status === 400);
  check('logo: SVG rad etiladi (400)', (await upLogo(admin, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/svg+xml', 'a.svg')).status === 400);
  check("logo: qabulxona yuklay olmaydi (403)", (await upLogo(reception, PNG, 'image/png', 'a.png')).status === 403);
  check('logo yuklandi', (await upLogo(admin, PNG, 'image/png', 'a.png')).status === 200);
  const lg = await raw(reception, 'GET', '/api/documents/logo');
  check('logo qaytadi (image/png, nosniff)', lg.status === 200 && lg.headers.get('content-type') === 'image/png' && lg.headers.get('x-content-type-options') === 'nosniff');
  check("o'quvchi logoni olmaydi (403)", (await raw(s1, 'GET', '/api/documents/logo')).status === 403);
  check('boshqa markaz logosi yo\'q (404)', (await raw(adminB, 'GET', '/api/documents/logo')).status === 404);

  // ---------- Namuna ----------
  const before = await prisma.issuedDocument.count({ where: { centerId: cid } });
  const pv = await api(reception, 'POST', '/api/documents/preview', { kind: 'CERTIFICATE', studentId: s1.id, params: { courseName: 'Ingliz tili' } });
  check('namuna: NAMUNA belgisi, raqamsiz, logo, o\'quvchi ismi', pv.status === 200 && pv.json.html.includes('NAMUNA') && pv.json.html.includes('/api/documents/logo') && pv.json.html.includes('Valiyev Olim Karim') && pv.json.html.includes('MAXSUS'), pv.json.html?.slice(0, 200));
  check('namuna bazaga yozilmadi', (await prisma.issuedDocument.count({ where: { centerId: cid } })) === before);
  check("namuna: boshqa markaz o'quvchisi — namunaviy ism (ma'lumot sizmaydi)", !(await api(reception, 'POST', '/api/documents/preview', { kind: 'STUDENT_ID_CARD', studentId: sB.id })).json.html.includes(sB.fullName));

  // ---------- Sertifikat / diplom berish ----------
  check('sertifikat: kurs nomisiz 400', (await issue(reception, { kind: 'CERTIFICATE', studentId: s1.id, params: {} })).status === 400);
  check("sertifikat: boshqa markaz o'quvchisi 404", (await issue(reception, { kind: 'CERTIFICATE', studentId: sB.id, params: { courseName: 'X' } })).status === 404);
  check("sertifikat: o'quvchisiz 400", (await issue(reception, { kind: 'CERTIFICATE', params: { courseName: 'X' } })).status === 400);
  const c1 = await issue(reception, { kind: 'CERTIFICATE', studentIds: [s1.id, s2.id], params: { courseName: 'Ingliz <b>tili</b>', completionDate: '2026-12-20', score: '95%' } });
  const num = (r, i) => r.json.documents?.[i]?.number;
  check(`2 ta sertifikat, raqam CERT-${year}-000001/2`, c1.status === 201 && num(c1, 0) === `CERT-${year}-000001` && num(c1, 1) === `CERT-${year}-000002`, JSON.stringify(c1.json).slice(0, 200));
  const h1 = c1.json.documents[0].html;
  check("sertifikat HTML: maxsus matn, raqam, direktor, QR, kurs nomi ekranlangan", h1.includes('MAXSUS') && h1.includes(`CERT-${year}-000001`) && h1.includes('Karimov D.') && h1.includes('class="qr"') && h1.includes('&lt;b&gt;tili') && !h1.includes('<b>tili</b>') && !h1.includes('NAMUNA'));
  const dRow = await prisma.issuedDocument.findFirst({ where: { centerId: cid, number: `CERT-${year}-000001` } });
  check('QR tokeni: 24 belgi, tasodifiy (ism/ID/telefon emas)', /^[A-Za-z0-9_-]{24}$/.test(dRow.token) && ![s1.fullName, s1.studentCode, '998935556677', s1.id].some((x) => dRow.token.includes(x)));
  check("HTML da shaxsiy ma'lumot (telefon/ID) yo'q", !h1.includes('998935556677') && !h1.includes(s1.studentCode));
  const dip = await issue(admin, { kind: 'DIPLOMA', studentId: s1.id, params: { courseName: 'Dastur', specialty: 'Til' } });
  check('diplom raqami alohida ketma-ketlik (DIPL-…-000001)', dip.status === 201 && num(dip, 0) === `DIPL-${year}-000001`);

  // PARALLEL
  const par = await Promise.all([1, 2, 3, 4, 5].map(() => issue(reception, { kind: 'CERTIFICATE', studentId: s2.id, params: { courseName: 'Parallel' } })));
  const nums = par.map((r) => num(r, 0)).sort();
  const seqs = (await prisma.issuedDocument.findMany({ where: { centerId: cid, kind: 'CERTIFICATE', year }, select: { seq: true } })).map((r) => r.seq).sort((a, b) => a - b);
  check('parallel 5 ta berish: hammasi 201, raqamlar noyob', par.every((r) => r.status === 201) && new Set(nums).size === 5, par.map((r) => r.status).join());
  check("raqamlar bo'shliqsiz 1..7", seqs.join() === '1,2,3,4,5,6,7', seqs.join());
  check('boshqa markazda raqam 1 dan boshlanadi', (await issue(adminB, { kind: 'CERTIFICATE', studentId: sB.id, params: { courseName: 'B' } })).json.documents?.[0]?.number === `CERT-${year}-000001`);

  // ---------- ID karta / oferta / davomat ----------
  const idc = await issue(reception, { kind: 'STUDENT_ID_CARD', studentId: s1.id, params: { validUntil: '2027-06-30' } });
  check("ID karta: ID, raqam, QR, 'Amal qiladi'", idc.status === 201 && idc.json.documents[0].html.includes(s1.studentCode) && idc.json.documents[0].html.includes('class="qr"') && idc.json.documents[0].html.includes('2027-06-30') && num(idc, 0) === `ID-${year}-000001`);
  const off = await issue(reception, { kind: 'OFFER', params: {} });
  check("oferta: markaz nomi va manzili o'rinbosarlari to'ldirildi", off.status === 201 && off.json.documents[0].html.includes(`ITEST16 a ${rand}`) && off.json.documents[0].html.includes('Toshkent, Test 1') && !off.json.documents[0].html.includes('{{') && num(off, 0) === `OFR-${year}-000001`);
  const sheet = await issue(teacher, { kind: 'ATTENDANCE_SHEET', groupId: G1.id, params: { month: '2026-12' } });
  check("davomat varag'i: o'qituvchi o'z guruhi, 31 kun, ikkala o'quvchi", sheet.status === 201 && (sheet.json.documents[0].html.match(/<th class="d">/g) ?? []).length === 31 && sheet.json.documents[0].html.includes('Valiyev Olim Karim') && num(sheet, 0) === `ATT-${year}-000001`, JSON.stringify(sheet.json).slice(0, 150));
  check("davomat varag'i: o'qituvchi boshqa guruhga 404", (await issue(teacher, { kind: 'ATTENDANCE_SHEET', groupId: G2.id, params: {} })).status === 404);
  check("davomat varag'i: noto'g'ri oy 400", (await issue(admin, { kind: 'ATTENDANCE_SHEET', groupId: G1.id, params: { month: '2026-13' } })).status === 400);
  check("davomat varag'i: boshqa markaz guruhi 404", (await issue(adminB, { kind: 'ATTENDANCE_SHEET', groupId: G1.id, params: {} })).status === 404);

  // ---------- Qayta chop etish va bekor qilish ----------
  const idr = c1.json.documents[0].id;
  await api(admin, 'PUT', '/api/documents/templates', { kind: 'CERTIFICATE', title: 'YANGI SARLAVHA', body: 'YANGI MATN {{studentName}} {{courseName}}' });
  const rp = await api(reception, 'GET', `/api/documents/issued/${idr}`);
  check("qayta chop etish: shablon o'zgargan bo'lsa ham eski matn (nusxa)", rp.status === 200 && rp.json.document.html.includes('MAXSUS') && !rp.json.document.html.includes('YANGI MATN') && rp.json.document.number === `CERT-${year}-000001`);
  check('chop etish hisoblagichi oshdi', (await prisma.issuedDocument.findUnique({ where: { id: idr } })).printCount === 1);
  check("boshqa markaz hujjatini qayta chop eta olmaydi (404)", (await api(adminB, 'GET', `/api/documents/issued/${idr}`)).status === 404);
  const hist = await api(reception, 'GET', '/api/documents/issued?kind=CERTIFICATE');
  check("tarix: 7 ta sertifikat, token ko'rsatilmaydi", hist.status === 200 && hist.json.items.length === 7 && !JSON.stringify(hist.json).includes(dRow.token));
  check('tarix: raqam bo\'yicha qidiruv', (await api(reception, 'GET', `/api/documents/issued?q=CERT-${year}-000002`)).json.items.length === 1);

  // ---------- Ommaviy tekshiruv (QR) ----------
  const pub = await fetch(`${BASE}/api/public/documents/${dRow.token}`);
  const pj = await pub.json();
  check('ommaviy tekshiruv: haqiqiy, maskalangan ism', pub.status === 200 && pj.valid === true && pj.holder === 'Valiyev O.' && pj.number === `CERT-${year}-000001`, JSON.stringify(pj));
  const leak = JSON.stringify(pj);
  check("ommaviy javobda telefon/ID/manzil/guruh yo'q", !leak.includes('998935556677') && !leak.includes(s1.studentCode) && !leak.includes('Karim') && !leak.includes('Toshkent, Test 1') && !leak.includes(s1.id), leak);
  check("ommaviy javob kalitlari cheklangan", Object.keys(pj).sort().join() === 'center,holder,issuedAt,kind,number,revoked,valid', Object.keys(pj).join());
  check("noto'g'ri token 404", (await fetch(`${BASE}/api/public/documents/qisqa`)).status === 404 && (await fetch(`${BASE}/api/public/documents/${'a'.repeat(24)}`)).status === 404);
  const pg = await fetch(`${BASE}/verify/${dRow.token}`);
  const pgText = await pg.text();
  check("tekshiruv sahifasi: haqiqiy, maskalangan, shaxsiy ma'lumotsiz", pg.status === 200 && pgText.includes('Hujjat haqiqiy') && pgText.includes('Valiyev O.') && !pgText.includes('998935556677') && !pgText.includes(s1.studentCode));
  check("bekor qilish: qabulxona qila olmaydi (403)", (await api(reception, 'PATCH', `/api/documents/issued/${idr}`, { revoked: true })).status === 403);
  check('bekor qilindi', (await api(admin, 'PATCH', `/api/documents/issued/${idr}`, { revoked: true })).status === 200);
  const pj2 = await (await fetch(`${BASE}/api/public/documents/${dRow.token}`)).json();
  check("bekor qilingan hujjat QR da 'bekor' deb chiqadi", pj2.valid === false && pj2.revoked === true);
  check('bekor qilingan hujjatni qayta chop etib bo\'lmaydi (409)', (await api(reception, 'GET', `/api/documents/issued/${idr}`)).status === 409);
  check('hujjat bazadan o\'chmagan (tarix saqlanadi)', !!(await prisma.issuedDocument.findUnique({ where: { id: idr } })));

  // ---------- Ota-ona kirish kartasi ----------
  const hashBefore = (await prisma.user.findUnique({ where: { id: parent.id }, select: { passwordHash: true, sessionVersion: true } }));
  const docsBefore = await prisma.issuedDocument.count({ where: { centerId: cid } });
  const pc = await raw(reception, 'POST', '/api/documents/issue', { kind: 'PARENT_LOGIN_CARD', parentId: parent.id });
  const pcj = await pc.json();
  const pwd = /<td class="v">([A-Za-z0-9]{8})<\/td>/.exec(pcj.documents?.[0]?.html ?? '')?.[1];
  check('ota-ona kartasi: parol bor, no-store', pc.status === 200 && !!pwd && pc.headers.get('cache-control') === 'no-store', JSON.stringify(pcj).slice(0, 200));
  const hashAfter = (await prisma.user.findUnique({ where: { id: parent.id }, select: { passwordHash: true, sessionVersion: true } }));
  check('parol almashdi va sessiyalar bekor (sessionVersion+1)', hashAfter.passwordHash !== hashBefore.passwordHash && hashAfter.sessionVersion === hashBefore.sessionVersion + 1);
  check('parol bazaga/tarixga yozilmadi', (await prisma.issuedDocument.count({ where: { centerId: cid } })) === docsBefore && !JSON.stringify(await prisma.auditLog.findMany({ where: { centerId: cid } })).includes(pwd));
  const login = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: parent.phone, email: parent.phone, phone: parent.phone, login: parent.phone, password: pwd, slug: A.center.slug }) });
  check('yangi parol bilan kirish mumkin (login API)', login.status === 200, `status=${login.status}`);
  check("ota-ona kartasi: telefon/emailsiz 400", (await issue(reception, { kind: 'PARENT_LOGIN_CARD', parentId: parentNoLogin.id })).status === 400);
  check("ota-ona kartasi: boshqa markaz ota-onasi 404", (await issue(reception, { kind: 'PARENT_LOGIN_CARD', parentId: parentB.id })).status === 404);
  check("ota-ona kartasi: o'quvchi id si bilan 404", (await issue(reception, { kind: 'PARENT_LOGIN_CARD', parentId: s1.id })).status === 404);
  check("ota-ona kartasi: o'qituvchi bera olmaydi (403)", (await issue(teacher, { kind: 'PARENT_LOGIN_CARD', parentId: parent.id })).status === 403);

  // ---------- Tiklash va audit ----------
  check('shablon standartga qaytdi', (await api(admin, 'PUT', '/api/documents/templates', { kind: 'CERTIFICATE', reset: true })).status === 200 && (await api(admin, 'GET', '/api/documents/templates')).json.kinds.find((k) => k.kind === 'CERTIFICATE').custom === false);
  check('logo o\'chirildi', (await raw(admin, 'DELETE', '/api/documents/logo')).status === 200 && (await raw(admin, 'GET', '/api/documents/logo')).status === 404);
  check('audit yozuvlari bor', (await prisma.auditLog.count({ where: { centerId: cid, section: { in: ['students', 'settings'] } } })) >= 8);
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
