import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { tashkentYmd } from './billing';
import { qrSvg } from './qr';
import { hashPassword } from './auth';
import { generatePassword } from './login-card';
import {
  buildDocumentHtml, DEFAULT_BODIES, DEFAULT_TITLES, DOC_LABELS, formatDocNumber, generateVerifyToken, KIND_FIELDS, KIND_HOLDER, KIND_NUMBERED, monthDays,
  nextDocSeq, normalizeDocOptions, renderBody, verifyUrl, type DocKind, type DocOptions, type DocView,
} from './document-core';

export class DocumentError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface DocSettings { logoPath: string | null; directorName: string | null }
export async function getDocSettings(centerId: string): Promise<DocSettings> {
  const c = await prisma.center.findUnique({ where: { id: centerId }, select: { documentSettings: true } });
  const r = (c?.documentSettings && typeof c.documentSettings === 'object' && !Array.isArray(c.documentSettings) ? c.documentSettings : {}) as Record<string, unknown>;
  return { logoPath: typeof r.logoPath === 'string' ? r.logoPath : null, directorName: typeof r.directorName === 'string' && r.directorName.trim() ? r.directorName.trim().slice(0, 80) : null };
}

export async function getTemplate(centerId: string, kind: DocKind) {
  const t = await prisma.documentTemplate.findUnique({ where: { centerId_kind: { centerId, kind } } });
  return { title: t?.title || DEFAULT_TITLES[kind], body: t?.body || DEFAULT_BODIES[kind], options: normalizeDocOptions(kind, t?.options), custom: !!t };
}

type Params = Record<string, string>;
const clip = (v: unknown, n = 120): string => (typeof v === 'string' ? v.trim().slice(0, n) : '');
export function cleanParams(kind: DocKind, raw: unknown): Params {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Params = {};
  for (const f of KIND_FIELDS[kind]) out[f.key] = clip(r[f.key]);
  return out;
}

interface Ctx {
  centerId: string;
  centerName: string; centerPhone: string; centerAddress: string; slug: string;
  settings: DocSettings;
  tpl: Awaited<ReturnType<typeof getTemplate>>;
  origin: string;
  today: string;
}
export async function loadCtx(centerId: string, kind: DocKind, origin: string): Promise<Ctx> {
  const [c, settings, tpl] = await Promise.all([
    prisma.center.findUnique({ where: { id: centerId }, select: { name: true, phone: true, address: true, slug: true } }),
    getDocSettings(centerId), getTemplate(centerId, kind),
  ]);
  if (!c) throw new DocumentError(404, 'Markaz topilmadi');
  return { centerId, centerName: c.name, centerPhone: c.phone ?? '', centerAddress: c.address ?? '', slug: c.slug, settings, tpl, origin, today: tashkentYmd(new Date()) };
}

interface Holder { id: string | null; name: string; code: string | null; groupName: string | null }

function makeView(ctx: Ctx, kind: DocKind, h: Holder, params: Params, number: string | null, token: string | null, extra: Partial<DocView> = {}): DocView {
  const vars: Record<string, string> = {
    centerName: ctx.centerName, centerPhone: ctx.centerPhone, centerAddress: ctx.centerAddress, documentNumber: number ?? '', issueDate: ctx.today,
    directorName: ctx.settings.directorName ?? '', studentName: h.name, studentCode: h.code ?? '', groupName: h.groupName ?? '', ...params,
  };
  const options: DocOptions = ctx.tpl.options;
  const url = verifyUrl(ctx.origin, token ?? 'PREVIEW0NOT0VALID0000000');
  return {
    kind, options, centerName: ctx.centerName, logoUrl: ctx.settings.logoPath ? '/api/documents/logo' : null,
    title: renderBody(ctx.tpl.title, vars), body: renderBody(ctx.tpl.body, vars), holderName: h.name, number, issueDate: ctx.today,
    directorName: ctx.settings.directorName, qrSvg: options.showQr ? qrSvg(url, 3) : null, ...extra,
  };
}

async function studentHolders(centerId: string, ids: string[]): Promise<Holder[]> {
  const rows = await prisma.user.findMany({
    where: { id: { in: ids }, centerId, role: 'STUDENT' },
    select: { id: true, fullName: true, studentCode: true, enrollments: { orderBy: { joinedAt: 'desc' }, take: 1, select: { group: { select: { name: true } } } } },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    return r ? [{ id: r.id, name: r.fullName, code: r.studentCode, groupName: r.enrollments[0]?.group.name ?? null }] : [];
  });
}

export interface BuiltDoc { id: string | null; number: string | null; holder: string; html: string }

/** Namuna (bazaga yozilmaydi, raqamsiz): shablon/o'lchamni tekshirish uchun */
export async function previewDocument(p: { centerId: string; kind: DocKind; origin: string; studentId?: string | null; params: unknown; groupId?: string | null; teacherId?: string | null }): Promise<string> {
  const ctx = await loadCtx(p.centerId, p.kind, p.origin);
  const params = cleanParams(p.kind, p.params);
  if (p.kind === 'ATTENDANCE_SHEET') {
    const sheet = await sheetData(p.centerId, p.groupId ?? null, params.month, p.teacherId ?? null);
    return buildDocumentHtml(makeView(ctx, p.kind, { id: null, name: '', code: null, groupName: sheet.groupName }, params, null, null, { sheet }));
  }
  let holder: Holder = { id: null, name: 'Ali Valiyev', code: 'S000001', groupName: 'Ingliz tili A1' };
  if (p.studentId) holder = (await studentHolders(p.centerId, [p.studentId]))[0] ?? holder;
  if (p.kind === 'PARENT_LOGIN_CARD') {
    return buildDocumentHtml(makeView(ctx, p.kind, { ...holder, name: 'Ota-ona F.I.Sh.' }, params, null, null, { loginCard: { login: '+998 90 123 45 67', password: 'Abc23xyz', loginUrl: `${ctx.origin}/login?markaz=${ctx.slug}` } }));
  }
  const card = p.kind === 'STUDENT_ID_CARD' ? { studentCode: holder.code, groupName: holder.groupName, validUntil: params.validUntil || null } : undefined;
  return buildDocumentHtml(makeView(ctx, p.kind, holder, params, null, null, { card }));
}

async function sheetData(centerId: string, groupId: string | null, monthRaw: string | undefined, teacherId: string | null) {
  if (!groupId) throw new DocumentError(400, 'Guruhni tanlang');
  const g = await prisma.group.findFirst({ where: { id: groupId, centerId, ...(teacherId ? { teacherId } : {}) }, select: { id: true, name: true } });
  if (!g) throw new DocumentError(404, 'Guruh topilmadi');
  const month = monthRaw && /^\d{4}-\d{2}$/.test(monthRaw) ? monthRaw : tashkentYmd(new Date()).slice(0, 7);
  const days = monthDays(month);
  if (days.length === 0) throw new DocumentError(400, "Oy noto'g'ri");
  const rows = await prisma.groupStudent.findMany({ where: { centerId, groupId, student: { isActive: true } }, select: { student: { select: { fullName: true } } }, orderBy: { student: { fullName: 'asc' } }, take: 200 });
  return { groupName: g.name, month, students: rows.map((r) => r.student.fullName), days };
}

/** Raqamlanadigan hujjatlarni yozadi: tur+yil bo'yicha ketma-ket raqam (advisory-lock ostida), tasodifiy QR tokeni */
async function persist(tx: Prisma.TransactionClient, ctx: Ctx, kind: DocKind, h: Holder, params: Params, extra: Partial<DocView>, createdById: string): Promise<BuiltDoc> {
  const year = Number(ctx.today.slice(0, 4));
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`doc:${ctx.centerId}:${kind}:${year}`}))`;
  const agg = await tx.issuedDocument.aggregate({ where: { centerId: ctx.centerId, kind, year }, _max: { seq: true } });
  const seq = nextDocSeq([agg._max.seq ?? 0]);
  const number = formatDocNumber(kind, year, seq);
  const token = generateVerifyToken();
  const view = makeView(ctx, kind, h, params, number, token, extra);
  const { qrSvg: _q, loginCard: _l, ...snapshot } = view;
  void _q; void _l;
  const row = await tx.issuedDocument.create({
    data: { centerId: ctx.centerId, kind, year, seq, number, title: view.title, holderId: h.id, holderName: h.name, data: snapshot as unknown as Prisma.InputJsonValue, token, createdById },
    select: { id: true },
  });
  return { id: row.id, number, holder: h.name, html: buildDocumentHtml(view) };
}

export async function issueDocuments(p: { centerId: string; kind: DocKind; origin: string; createdById: string; studentIds?: string[]; groupId?: string | null; teacherId?: string | null; params: unknown }): Promise<BuiltDoc[]> {
  if (!KIND_NUMBERED[p.kind]) throw new DocumentError(400, 'Bu hujjat alohida beriladi');
  const ctx = await loadCtx(p.centerId, p.kind, p.origin);
  const params = cleanParams(p.kind, p.params);
  const holder = KIND_HOLDER[p.kind];
  if (holder === 'student') {
    const ids = [...new Set(p.studentIds ?? [])].slice(0, 50);
    if (ids.length === 0) throw new DocumentError(400, "O'quvchini tanlang");
    const holders = await studentHolders(p.centerId, ids);
    if (holders.length !== ids.length) throw new DocumentError(404, "O'quvchi topilmadi");
    if ((p.kind === 'CERTIFICATE' || p.kind === 'DIPLOMA') && !params.courseName) throw new DocumentError(400, 'Kurs nomini kiriting');
    return prisma.$transaction(async (tx) => {
      const out: BuiltDoc[] = [];
      for (const h of holders) {
        const card = p.kind === 'STUDENT_ID_CARD' ? { studentCode: h.code, groupName: h.groupName, validUntil: params.validUntil || null } : undefined;
        out.push(await persist(tx, ctx, p.kind, h, params, { card }, p.createdById));
      }
      return out;
    }, { timeout: 20_000 });
  }
  if (holder === 'group') {
    const sheet = await sheetData(p.centerId, p.groupId ?? null, params.month, p.teacherId ?? null);
    return prisma.$transaction(async (tx) => [await persist(tx, ctx, p.kind, { id: p.groupId ?? null, name: sheet.groupName, code: null, groupName: sheet.groupName }, { ...params, month: sheet.month }, { sheet }, p.createdById)]);
  }
  // OFFER
  return prisma.$transaction(async (tx) => [await persist(tx, ctx, p.kind, { id: null, name: ctx.centerName, code: null, groupName: null }, { ...params, effectiveDate: params.effectiveDate || ctx.today }, {}, p.createdById)]);
}

/** Ota-ona kirish kartasi: YANGI bir martalik parol (eskisi va sessiyalar bekor), javobda faqat bir marta. Parol saqlanmaydi. */
export async function parentLoginCard(p: { centerId: string; parentId: string; origin: string }): Promise<{ html: string; parentName: string }> {
  const parent = await prisma.user.findFirst({ where: { id: p.parentId, centerId: p.centerId, role: 'PARENT' }, select: { id: true, fullName: true, phone: true, email: true, sessionVersion: true } });
  if (!parent) throw new DocumentError(404, 'Ota-ona topilmadi');
  if (!parent.phone && !parent.email) throw new DocumentError(400, 'Kirish uchun telefon raqam yoki email kerak');
  const password = generatePassword();
  await prisma.user.update({ where: { id: parent.id }, data: { passwordHash: await hashPassword(password), sessionVersion: (parent.sessionVersion ?? 0) + 1 } });
  const ctx = await loadCtx(p.centerId, 'PARENT_LOGIN_CARD', p.origin);
  const login = [parent.phone, parent.email].filter(Boolean).join(' yoki ');
  const view = makeView(ctx, 'PARENT_LOGIN_CARD', { id: parent.id, name: parent.fullName, code: null, groupName: null }, {}, null, null, { loginCard: { login, password, loginUrl: `${ctx.origin}/login?markaz=${ctx.slug}` }, qrSvg: null });
  return { html: buildDocumentHtml(view), parentName: parent.fullName };
}

/** Saqlangan nusxadan qayta chop etish: shablon keyin o'zgargan bo'lsa ham hujjat o'zgarmaydi */
export async function reprintDocument(centerId: string, id: string, origin: string): Promise<BuiltDoc> {
  const d = await prisma.issuedDocument.findFirst({ where: { id, centerId } });
  if (!d) throw new DocumentError(404, 'Hujjat topilmadi');
  if (d.revokedAt) throw new DocumentError(409, 'Hujjat bekor qilingan');
  const snap = d.data as unknown as Omit<DocView, 'qrSvg'>;
  const view: DocView = { ...snap, qrSvg: snap.options?.showQr ? qrSvg(verifyUrl(origin, d.token), 3) : null };
  await prisma.issuedDocument.update({ where: { id }, data: { printCount: { increment: 1 } } });
  return { id: d.id, number: d.number, holder: d.holderName, html: buildDocumentHtml(view) };
}
export { DOC_LABELS };
