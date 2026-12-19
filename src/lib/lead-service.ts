import { Prisma } from '@prisma/client';
import type { LeadSource, LeadStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/auth';
import { limitBlock } from '@/lib/plan-service';
import { ensureStudentCodesSafe } from '@/lib/student-code';
import { generatePassword } from '@/lib/login-card';
import {
  DEFAULT_LOST_REASONS,
  DEFAULT_SOURCE_NAMES,
  DEFAULT_STAGES,
  LEGACY_SOURCES,
  phoneTail,
  samePhone,
  type LegacySource,
  type Utm,
} from '@/lib/lead-core';

/** Lid CRM servisi: sozlamalarni sekin yaratish, takrorsiz lid yaratish, bosqich o'tkazish, o'quvchiga aylantirish. */

export type Tx = Prisma.TransactionClient;

export async function ensureLeadConfig(centerId: string): Promise<void> {
  const stageCount = await prisma.leadStage.count({ where: { centerId } });
  if (stageCount === 0) {
    await prisma.leadStage.createMany({
      data: DEFAULT_STAGES.map((s, i) => ({ centerId, name: s.name, color: s.color, baseStatus: s.baseStatus, position: i })),
      skipDuplicates: true,
    });
  }
  const srcCount = await prisma.leadSourceDef.count({ where: { centerId } });
  if (srcCount === 0) {
    await prisma.leadSourceDef.createMany({
      data: LEGACY_SOURCES.map((k, i) => ({ centerId, name: DEFAULT_SOURCE_NAMES[k], legacy: k, position: i })),
      skipDuplicates: true,
    });
  }
  const reasonCount = await prisma.leadLostReason.count({ where: { centerId } });
  if (reasonCount === 0) {
    await prisma.leadLostReason.createMany({
      data: DEFAULT_LOST_REASONS.map((name, i) => ({ centerId, name, position: i })),
      skipDuplicates: true,
    });
  }
  // Eski va Excel orqali kiritilgan lidlar: bosqich va manba bog'lanadi
  const orphans = await prisma.lead.count({ where: { centerId, OR: [{ stageId: null }, { sourceId: null }] } });
  if (orphans > 0) {
    const stages = await prisma.leadStage.findMany({ where: { centerId, isActive: true }, orderBy: { position: 'asc' } });
    const sources = await prisma.leadSourceDef.findMany({ where: { centerId }, orderBy: { position: 'asc' } });
    for (const st of ['NEW', 'CONTACTED', 'TRIAL', 'ENROLLED', 'LOST'] as LeadStatus[]) {
      const stage = stages.find((s) => s.baseStatus === st);
      if (stage) await prisma.lead.updateMany({ where: { centerId, stageId: null, status: st }, data: { stageId: stage.id } });
    }
    for (const k of LEGACY_SOURCES) {
      const src = sources.find((s) => s.legacy === k);
      if (src) await prisma.lead.updateMany({ where: { centerId, sourceId: null, source: k }, data: { sourceId: src.id } });
    }
  }
}

export async function stageForStatus(centerId: string, status: LeadStatus) {
  return prisma.leadStage.findFirst({ where: { centerId, baseStatus: status, isActive: true }, orderBy: { position: 'asc' } });
}

export async function logActivity(
  centerId: string,
  leadId: string,
  type: string,
  text: string | null,
  actorId: string | null,
  data?: Prisma.InputJsonValue,
  tx?: Tx
) {
  await (tx ?? prisma).leadActivity.create({ data: { centerId, leadId, type, text, actorId, data } });
}

export interface NewLeadInput {
  centerId: string;
  branchId?: string | null;
  fullName: string;
  phone: string; // normallashtirilgan
  courseName?: string | null;
  notes?: string | null;
  sourceId?: string | null; // markaz manbasi (LeadSourceDef)
  legacySource?: LegacySource;
  responsibleId?: string | null;
  tags?: string[];
  preferredTime?: string | null;
  customFields?: Record<string, string | number> | null;
  utm?: Utm | null;
  formId?: string | null;
  actorId?: string | null;
  channel?: string; // timeline matni: "forma", "API", "qo'lda"
}

export type CreateLeadResult =
  | { created: true; lead: { id: string } & Record<string, unknown> }
  | { created: false; duplicate: { id: string; fullName: string; status: LeadStatus; archived: boolean } };

/**
 * Takrorsiz lid yaratish: bir markazda bir telefon (oxirgi 9 raqam) uchun parallel so'rovlar ham bitta lid beradi
 * (tranzaksiya darajasidagi advisory lock). Takror topilsa, mavjud lidga DUPLICATE yozuvi qo'shiladi.
 */
export async function createLeadCore(input: NewLeadInput): Promise<CreateLeadResult> {
  await ensureLeadConfig(input.centerId);
  const tail = phoneTail(input.phone);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.centerId + ":" + tail}))`;
    if (tail.length >= 7) {
      const cands = await tx.lead.findMany({
        where: { centerId: input.centerId, phone: { endsWith: tail.slice(-1) } },
        select: { id: true, fullName: true, phone: true, status: true, archivedAt: true },
      });
      const hit = cands.find((c) => samePhone(c.phone, input.phone));
      if (hit) {
        await logActivity(input.centerId, hit.id, 'DUPLICATE', `Takroriy so'rov (${input.channel ?? "qo'lda"}): ${input.fullName}`, input.actorId ?? null, undefined, tx);
        return { created: false as const, duplicate: { id: hit.id, fullName: hit.fullName, status: hit.status, archived: !!hit.archivedAt } };
      }
    }
    const stage = await tx.leadStage.findFirst({ where: { centerId: input.centerId, baseStatus: 'NEW', isActive: true }, orderBy: { position: 'asc' } });
    let sourceId = input.sourceId ?? null;
    let legacy: LeadSource = input.legacySource ?? 'OTHER';
    if (sourceId) {
      const src = await tx.leadSourceDef.findFirst({ where: { id: sourceId, centerId: input.centerId } });
      if (!src) sourceId = null;
      else legacy = (src.legacy as LeadSource | null) ?? 'OTHER';
    }
    if (!sourceId) {
      const src = await tx.leadSourceDef.findFirst({ where: { centerId: input.centerId, legacy } });
      sourceId = src?.id ?? null;
    }
    const lead = await tx.lead.create({
      data: {
        centerId: input.centerId,
        branchId: input.branchId ?? null,
        fullName: input.fullName,
        phone: input.phone,
        courseName: input.courseName ?? null,
        notes: input.notes ?? null,
        source: legacy,
        sourceId,
        status: 'NEW',
        stageId: stage?.id ?? null,
        responsibleId: input.responsibleId ?? null,
        tags: input.tags ?? [],
        preferredTime: input.preferredTime ?? null,
        customFields: input.customFields && Object.keys(input.customFields).length ? input.customFields : undefined,
        utmSource: input.utm?.utmSource ?? null,
        utmMedium: input.utm?.utmMedium ?? null,
        utmCampaign: input.utm?.utmCampaign ?? null,
        utmContent: input.utm?.utmContent ?? null,
        utmTerm: input.utm?.utmTerm ?? null,
        referrer: input.utm?.referrer ?? null,
        formId: input.formId ?? null,
      },
    });
    await logActivity(input.centerId, lead.id, 'CREATED', `Lid yaratildi (${input.channel ?? "qo'lda"})`, input.actorId ?? null, undefined, tx);
    return { created: true as const, lead };
  });
}

export type MoveResult = { ok: true } | { ok: false; error: string; status: number };

/** Lidni bosqichga o'tkazish: `status` bosqich turiga moslab yangilanadi; rad etishda sabab shart. */
export async function moveStage(
  centerId: string,
  leadId: string,
  stageId: string,
  opts: { lostReasonId?: string | null; lostNote?: string | null; actorId: string | null }
): Promise<MoveResult> {
  const [lead, stage] = await Promise.all([
    prisma.lead.findFirst({ where: { id: leadId, centerId }, include: { stage: true } }),
    prisma.leadStage.findFirst({ where: { id: stageId, centerId } }),
  ]);
  if (!lead) return { ok: false, error: 'Lid topilmadi', status: 404 };
  if (!stage || !stage.isActive) return { ok: false, error: 'Bosqich topilmadi', status: 404 };
  if (lead.archivedAt) return { ok: false, error: 'Arxivdagi lidni avval tiklang', status: 409 };
  let lostReasonId: string | null = null;
  let lostNote: string | null = null;
  if (stage.baseStatus === 'LOST') {
    if (opts.lostReasonId) {
      const r = await prisma.leadLostReason.findFirst({ where: { id: opts.lostReasonId, centerId } });
      if (!r) return { ok: false, error: 'Rad etish sababi topilmadi', status: 400 };
      lostReasonId = r.id;
    }
    lostNote = opts.lostNote ? opts.lostNote.trim().slice(0, 300) || null : null;
    if (!lostReasonId && !lostNote) return { ok: false, error: 'Rad etish sababini tanlang', status: 400 };
  }
  if (lead.stageId === stage.id) return { ok: true };
  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: lead.id },
      data: { stageId: stage.id, status: stage.baseStatus, lostReasonId, lostNote, ...(stage.baseStatus === 'CONTACTED' ? { lastContactAt: new Date() } : {}) },
    });
    await logActivity(
      centerId,
      lead.id,
      'STAGE',
      `${lead.stage?.name ?? lead.status} → ${stage.name}`,
      opts.actorId,
      { from: lead.stageId, to: stage.id, lostReasonId, lostNote },
      tx
    );
  });
  return { ok: true };
}

export type ConvertResult =
  | { ok: true; studentId: string; studentCode: string | null; password: string; fullName: string }
  | { ok: false; error: string; status: number; planLimit?: boolean };

/** Lidni o'quvchiga aylantirish (parol faqat shu javobda qaytadi). Bir lid ikki marta aylantirilmaydi. */
export async function convertToStudent(centerId: string, leadId: string, actorId: string | null): Promise<ConvertResult> {
  await ensureLeadConfig(centerId);
  const lead = await prisma.lead.findFirst({ where: { id: leadId, centerId } });
  if (!lead) return { ok: false, error: 'Lid topilmadi', status: 404 };
  if (lead.convertedStudentId) return { ok: false, error: "Bu lid allaqachon o'quvchiga aylantirilgan", status: 409 };
  if (lead.archivedAt) return { ok: false, error: 'Arxivdagi lidni avval tiklang', status: 409 };
  const blocked = await limitBlock(centerId, 'students');
  if (blocked) return { ok: false, error: blocked, status: 402, planLimit: true };
  const exists = await prisma.user.findUnique({ where: { phone: lead.phone }, select: { id: true } });
  if (exists) return { ok: false, error: 'Bu telefon raqam bilan foydalanuvchi allaqachon mavjud', status: 409 };
  const password = generatePassword();
  const passwordHash = await hashPassword(password);
  const stage = await stageForStatus(centerId, 'ENROLLED');
  try {
    const student = await prisma.$transaction(async (tx) => {
      const now = new Date();
      // Parallel ikki bosish: lid satri bo'yicha shartli yangilash faqat birinchisiga o'tadi
      const claim = await tx.lead.updateMany({ where: { id: lead.id, centerId, convertedStudentId: null }, data: { convertedAt: now } });
      if (claim.count === 0) throw new Error('ALREADY');
      const u = await tx.user.create({
        data: { centerId, branchId: lead.branchId, fullName: lead.fullName, phone: lead.phone, passwordHash, role: 'STUDENT' },
        select: { id: true },
      });
      await tx.lead.update({
        where: { id: lead.id },
        data: { convertedStudentId: u.id, status: 'ENROLLED', stageId: stage?.id ?? lead.stageId, lostReasonId: null, lostNote: null },
      });
      await tx.trialLesson.updateMany({
        where: { leadId: lead.id, centerId, status: { not: 'CANCELLED' }, studentId: null },
        data: { studentId: u.id, convertedAt: now },
      });
      await logActivity(centerId, lead.id, 'CONVERT', "O'quvchiga aylantirildi", actorId, { studentId: u.id }, tx);
      return u;
    });
    await ensureStudentCodesSafe(centerId, [student.id]);
    const code = (await prisma.user.findUnique({ where: { id: student.id }, select: { studentCode: true } }))?.studentCode ?? null;
    return { ok: true, studentId: student.id, studentCode: code, password, fullName: lead.fullName };
  } catch (e) {
    if (e instanceof Error && e.message === 'ALREADY') return { ok: false, error: "Bu lid allaqachon o'quvchiga aylantirilgan", status: 409 };
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { ok: false, error: 'Bu telefon raqam bilan foydalanuvchi allaqachon mavjud', status: 409 };
    throw e;
  }
}

/** Kanban, filtrlar va sozlamalar uchun markaz ma'lumotnomalari */
export async function leadMeta(centerId: string) {
  await ensureLeadConfig(centerId);
  const [stages, sources, reasons, managers] = await Promise.all([
    prisma.leadStage.findMany({ where: { centerId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
    prisma.leadSourceDef.findMany({ where: { centerId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
    prisma.leadLostReason.findMany({ where: { centerId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
    prisma.user.findMany({
      where: { centerId, isActive: true, role: { in: ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER'] } },
      select: { id: true, fullName: true, role: true },
      orderBy: { fullName: 'asc' },
    }),
  ]);
  return { stages, sources, reasons, managers };
}

/** Javobga yuboriladigan lid shakli (ichki maydonlarsiz) */
export const LEAD_INCLUDE = {
  branch: { select: { id: true, name: true } },
  stage: { select: { id: true, name: true, color: true, baseStatus: true } },
} satisfies Prisma.LeadInclude;
