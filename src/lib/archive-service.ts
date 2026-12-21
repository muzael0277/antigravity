import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { audit, type AuditActor } from './audit';
import { changeStudentStatus } from './student-service';
import { isSmsDryRun, smsConfig } from './sms';
import {
  DEFAULT_REASONS, pickSnapshot, reviveSnapshot, SNAPSHOT_REFS, validateReasonName,
  type ArchiveType, type ReasonKind, type SnapshotType,
} from './archive-core';

export class ArchiveError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export interface ArchiveItem {
  id: string;
  type: ArchiveType;
  label: string;
  detail: string | null;
  archivedAt: string | null;
  reason: string | null;
  /** Nusxa turida — arxiv yozuvi id'si (tiklash shu bilan); bayroq turida — yozuvning o'zi */
  restoreId: string;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const LIMIT = 200;

export async function listArchive(centerId: string, type?: ArchiveType): Promise<{ items: ArchiveItem[]; counts: Record<string, number> }> {
  const want = (t: ArchiveType) => !type || type === t;
  const [students, groups, employees, leads, roles, tasks, entries] = await Promise.all([
    want('STUDENT') ? prisma.user.findMany({ where: { centerId, role: 'STUDENT', studentStatus: 'ARCHIVED' }, orderBy: { statusChangedAt: 'desc' }, take: LIMIT, select: { id: true, fullName: true, studentCode: true, statusChangedAt: true, statusReason: true } }) : [],
    want('GROUP') ? prisma.group.findMany({ where: { centerId, isActive: false }, orderBy: { updatedAt: 'desc' }, take: LIMIT, select: { id: true, name: true, updatedAt: true, course: { select: { name: true } } } }) : [],
    want('EMPLOYEE') ? prisma.user.findMany({ where: { centerId, isActive: false, role: { notIn: ['STUDENT', 'PARENT'] } }, orderBy: { updatedAt: 'desc' }, take: LIMIT, select: { id: true, fullName: true, role: true, updatedAt: true } }) : [],
    want('LEAD') ? prisma.lead.findMany({ where: { centerId, archivedAt: { not: null } }, orderBy: { archivedAt: 'desc' }, take: LIMIT, select: { id: true, fullName: true, phone: true, archivedAt: true } }) : [],
    want('ROLE') ? prisma.customRole.findMany({ where: { centerId, archivedAt: { not: null } }, orderBy: { archivedAt: 'desc' }, take: LIMIT, select: { id: true, name: true, archivedAt: true } }) : [],
    want('TASK') ? prisma.staffTask.findMany({ where: { centerId, status: 'CANCELLED' }, orderBy: { updatedAt: 'desc' }, take: LIMIT, select: { id: true, title: true, updatedAt: true } }) : [],
    prisma.archiveEntry.findMany({ where: { centerId, restoredAt: null, ...(type ? { entityType: type } : {}) }, orderBy: { createdAt: 'desc' }, take: LIMIT, select: { id: true, entityType: true, label: true, createdAt: true, archivedBy: true } }),
  ]);
  const items: ArchiveItem[] = [
    ...students.map((s): ArchiveItem => ({ id: s.id, restoreId: s.id, type: 'STUDENT', label: s.fullName, detail: s.studentCode, archivedAt: iso(s.statusChangedAt), reason: s.statusReason })),
    ...groups.map((g): ArchiveItem => ({ id: g.id, restoreId: g.id, type: 'GROUP', label: g.name, detail: g.course?.name ?? null, archivedAt: iso(g.updatedAt), reason: null })),
    ...employees.map((u): ArchiveItem => ({ id: u.id, restoreId: u.id, type: 'EMPLOYEE', label: u.fullName, detail: u.role, archivedAt: iso(u.updatedAt), reason: null })),
    ...leads.map((l): ArchiveItem => ({ id: l.id, restoreId: l.id, type: 'LEAD', label: l.fullName, detail: l.phone, archivedAt: iso(l.archivedAt), reason: null })),
    ...roles.map((r): ArchiveItem => ({ id: r.id, restoreId: r.id, type: 'ROLE', label: r.name, detail: null, archivedAt: iso(r.archivedAt), reason: null })),
    ...tasks.map((t): ArchiveItem => ({ id: t.id, restoreId: t.id, type: 'TASK', label: t.title, detail: 'Bekor qilingan', archivedAt: iso(t.updatedAt), reason: null })),
    ...entries.map((e): ArchiveItem => ({ id: e.id, restoreId: e.id, type: e.entityType as ArchiveType, label: e.label, detail: e.archivedBy ? `O'chirgan: ${e.archivedBy}` : null, archivedAt: iso(e.createdAt), reason: null })),
  ];
  const counts: Record<string, number> = {};
  for (const it of items) counts[it.type] = (counts[it.type] ?? 0) + 1;
  return { items, counts };
}

// ---------------------------------------------------------------------------
// O'chirishdan oldin nusxa saqlash
// ---------------------------------------------------------------------------

/**
 * Qattiq o'chirishni nusxa bilan bir tranzaksiyada bajaradi: o'chirish muvaffaqiyatsiz bo'lsa nusxa ham yozilmaydi,
 * nusxa yozilmasa o'chirish ham bo'lmaydi.
 */
export async function archiveThenDelete(
  actor: AuditActor,
  centerId: string,
  type: SnapshotType,
  record: Record<string, unknown> & { id: string; name: string },
  deleteOp: (tx: Prisma.TransactionClient) => Promise<unknown>,
): Promise<void> {
  const me = await prisma.user.findUnique({ where: { id: actor.id }, select: { fullName: true } });
  await prisma.$transaction(async (tx) => {
    await tx.archiveEntry.create({
      data: {
        centerId, entityType: type, entityId: record.id, label: record.name,
        snapshot: pickSnapshot(type, record) as Prisma.InputJsonValue,
        archivedById: actor.id, archivedBy: me?.fullName ?? null,
      },
    });
    await deleteOp(tx);
  });
}

// ---------------------------------------------------------------------------
// Tiklash
// ---------------------------------------------------------------------------

export async function restoreItem(actor: AuditActor, centerId: string, type: ArchiveType, id: string): Promise<{ summary: string }> {
  const done = (summary: string, entityType: string, entityId: string) => {
    audit(actor, { section: 'archive', action: 'RESTORE', entityType, entityId, summary });
    return { summary };
  };
  switch (type) {
    case 'STUDENT': {
      const r = await changeStudentStatus({ centerId, studentId: id, to: 'ACTIVE', actorId: actor.id });
      if (!r.ok) throw new ArchiveError(r.error, r.status);
      return done(`O'quvchi arxivdan tiklandi`, 'User', id);
    }
    case 'GROUP': {
      const g = await prisma.group.findFirst({ where: { id, centerId }, select: { name: true, isActive: true } });
      if (!g) throw new ArchiveError('Guruh topilmadi', 404);
      if (g.isActive) throw new ArchiveError('Guruh allaqachon faol', 409);
      const dup = await prisma.group.findFirst({ where: { centerId, isActive: true, id: { not: id }, name: { equals: g.name, mode: 'insensitive' } }, select: { id: true } });
      if (dup) throw new ArchiveError(`"${g.name}" nomli faol guruh bor. Avval nomini o'zgartiring`, 409);
      const res = await prisma.group.updateMany({ where: { id, centerId, isActive: false }, data: { isActive: true } });
      if (res.count === 0) throw new ArchiveError('Guruh allaqachon faol', 409);
      return done(`Guruh arxivdan tiklandi: ${g.name}`, 'Group', id);
    }
    case 'EMPLOYEE': {
      const u = await prisma.user.findFirst({ where: { id, centerId, role: { notIn: ['STUDENT', 'PARENT'] } }, select: { fullName: true, isActive: true } });
      if (!u) throw new ArchiveError('Xodim topilmadi', 404);
      if (u.isActive) throw new ArchiveError('Xodim allaqachon faol', 409);
      await prisma.user.updateMany({ where: { id, centerId, isActive: false }, data: { isActive: true } });
      return done(`Xodim qayta faollashtirildi: ${u.fullName}`, 'User', id);
    }
    case 'LEAD': {
      const res = await prisma.lead.updateMany({ where: { id, centerId, archivedAt: { not: null } }, data: { archivedAt: null } });
      if (res.count === 0) throw new ArchiveError('Lid topilmadi yoki arxivda emas', 404);
      return done('Lid arxivdan tiklandi', 'Lead', id);
    }
    case 'ROLE': {
      const r = await prisma.customRole.findFirst({ where: { id, centerId, archivedAt: { not: null } }, select: { name: true } });
      if (!r) throw new ArchiveError('Rol topilmadi yoki arxivda emas', 404);
      const dup = await prisma.customRole.findFirst({ where: { centerId, archivedAt: null, id: { not: id }, name: { equals: r.name, mode: 'insensitive' } }, select: { id: true } });
      if (dup) throw new ArchiveError(`"${r.name}" nomli faol rol bor`, 409);
      await prisma.customRole.updateMany({ where: { id, centerId, archivedAt: { not: null } }, data: { archivedAt: null } });
      return done(`Rol tiklandi: ${r.name}`, 'CustomRole', id);
    }
    case 'TASK': {
      const res = await prisma.staffTask.updateMany({ where: { id, centerId, status: 'CANCELLED' }, data: { status: 'TODO' } });
      if (res.count === 0) throw new ArchiveError('Vazifa topilmadi yoki bekor qilinmagan', 404);
      return done('Vazifa qayta ochildi', 'StaffTask', id);
    }
    case 'COURSE':
    case 'BRANCH':
    case 'MESSAGE_TEMPLATE':
      return restoreSnapshot(actor, centerId, type, id);
  }
}

async function restoreSnapshot(actor: AuditActor, centerId: string, type: SnapshotType, entryId: string): Promise<{ summary: string }> {
  const entry = await prisma.archiveEntry.findFirst({ where: { id: entryId, centerId, entityType: type } });
  if (!entry) throw new ArchiveError('Arxiv yozuvi topilmadi', 404);
  if (entry.restoredAt) throw new ArchiveError('Bu yozuv allaqachon tiklangan', 409);
  const data = reviveSnapshot(type, entry.snapshot);
  if (!data) throw new ArchiveError("Arxiv nusxasi buzilgan, tiklab bo'lmaydi", 422);
  for (const ref of SNAPSHOT_REFS[type]) {
    if (ref === 'branchId' && data.branchId) {
      const b = await prisma.branch.findFirst({ where: { id: String(data.branchId), centerId }, select: { id: true } });
      if (!b) data.branchId = null; // filial o'chirilgan: kurs filialsiz tiklanadi
    }
  }
  const name = String(data.name);
  try {
    await prisma.$transaction(async (tx) => {
      const claim = await tx.archiveEntry.updateMany({ where: { id: entry.id, restoredAt: null }, data: { restoredAt: new Date(), restoredById: actor.id } });
      if (claim.count === 0) throw new ArchiveError('Bu yozuv allaqachon tiklangan', 409);
      if (type === 'COURSE') await tx.course.create({ data: { ...(data as Prisma.CourseUncheckedCreateInput), centerId } });
      else if (type === 'BRANCH') await tx.branch.create({ data: { ...(data as Prisma.BranchUncheckedCreateInput), centerId, isMain: false } });
      else await tx.messageTemplate.create({ data: { ...(data as Prisma.MessageTemplateUncheckedCreateInput), centerId } });
    });
  } catch (e) {
    if (e instanceof ArchiveError) throw e;
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ArchiveError('Bu yozuv allaqachon mavjud', 409);
    throw e;
  }
  const entityType = type === 'COURSE' ? 'Course' : type === 'BRANCH' ? 'Branch' : 'MessageTemplate';
  audit(actor, { section: 'archive', action: 'RESTORE', entityType, entityId: String(data.id), summary: `Arxivdan tiklandi: ${name}` });
  return { summary: `Tiklandi: ${name}` };
}

// ---------------------------------------------------------------------------
// Sabablar katalogi
// ---------------------------------------------------------------------------

/** Katalog bo'sh bo'lsa standart sabablar bir marta yoziladi (parallel so'rovda ham takrorlanmaydi: noyob kalit) */
export async function listReasons(centerId: string, kind: ReasonKind, includeInactive: boolean) {
  const count = await prisma.reasonDef.count({ where: { centerId, kind } });
  if (count === 0) {
    await prisma.reasonDef.createMany({
      data: DEFAULT_REASONS[kind].map((name, i) => ({ centerId, kind, name, sort: i })),
      skipDuplicates: true,
    });
  }
  return prisma.reasonDef.findMany({
    where: { centerId, kind, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: [{ sort: 'asc' }, { name: 'asc' }],
    select: { id: true, kind: true, name: true, isActive: true, sort: true },
  });
}

export async function createReason(centerId: string, kind: ReasonKind, rawName: unknown) {
  const v = validateReasonName(rawName);
  if (!v.ok) throw new ArchiveError(v.error);
  const last = await prisma.reasonDef.aggregate({ where: { centerId, kind }, _max: { sort: true } });
  try {
    return await prisma.reasonDef.create({ data: { centerId, kind, name: v.name, sort: (last._max.sort ?? -1) + 1 }, select: { id: true, kind: true, name: true, isActive: true, sort: true } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ArchiveError('Bunday sabab allaqachon bor', 409);
    throw e;
  }
}

export async function updateReason(centerId: string, id: string, body: { name?: unknown; isActive?: unknown }) {
  const cur = await prisma.reasonDef.findFirst({ where: { id, centerId } });
  if (!cur) throw new ArchiveError('Sabab topilmadi', 404);
  const data: { name?: string; isActive?: boolean } = {};
  if (body.name !== undefined) {
    const v = validateReasonName(body.name);
    if (!v.ok) throw new ArchiveError(v.error);
    data.name = v.name;
  }
  if (typeof body.isActive === 'boolean') data.isActive = body.isActive;
  try {
    return await prisma.reasonDef.update({ where: { id }, data, select: { id: true, kind: true, name: true, isActive: true, sort: true } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ArchiveError('Bunday sabab allaqachon bor', 409);
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Tizim holati: xotira, vazifalar tarixi, integratsiyalar, xabarlar
// ---------------------------------------------------------------------------

export async function systemOverview(centerId: string) {
  const since7 = new Date(Date.now() - 7 * 86400000);
  const [files, jobs, jobFail, msgGroups, failed, center, sms, social, voided, refunds, counts] = await Promise.all([
    prisma.storedFile.aggregate({ where: { centerId }, _sum: { size: true }, _count: true, _max: { size: true } }),
    prisma.jobRun.findMany({ where: { OR: [{ centerId }, { centerId: null }] }, orderBy: { startedAt: 'desc' }, take: 15, select: { id: true, name: true, trigger: true, status: true, startedAt: true, durationMs: true, processed: true, failed: true } }),
    prisma.jobRun.count({ where: { OR: [{ centerId }, { centerId: null }], status: { in: ['FAILED', 'PARTIAL'] }, startedAt: { gte: since7 } } }),
    prisma.messageLog.groupBy({ by: ['channel', 'status'], where: { centerId, createdAt: { gte: since7 } }, _count: true }),
    prisma.messageLog.findMany({ where: { centerId, status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, channel: true, recipientName: true, error: true, createdAt: true } }),
    prisma.center.findUnique({ where: { id: centerId }, select: { telegramBotToken: true, telegramBotUsername: true, aiReplyTelegram: true } }),
    smsConfig(centerId),
    prisma.socialChannel.findMany({ where: { centerId }, select: { channel: true, enabled: true } }),
    prisma.payment.count({ where: { centerId, voidedAt: { not: null } } }),
    prisma.paymentRefund.count({ where: { centerId } }),
    Promise.all([
      prisma.user.count({ where: { centerId, role: 'STUDENT' } }),
      prisma.group.count({ where: { centerId } }),
      prisma.payment.count({ where: { centerId, voidedAt: null } }),
      prisma.messageLog.count({ where: { centerId } }),
      prisma.auditLog.count({ where: { centerId } }),
    ]),
  ]);
  const messages: Record<string, Record<string, number>> = {};
  for (const g of msgGroups) {
    (messages[g.channel] ??= {})[g.status] = g._count;
  }
  return {
    storage: { bytes: files._sum.size ?? 0, files: files._count, largest: files._max.size ?? 0 },
    rows: { students: counts[0], groups: counts[1], payments: counts[2], messages: counts[3], audit: counts[4] },
    jobs: { recent: jobs.map((j) => ({ ...j, startedAt: j.startedAt.toISOString() })), problems7d: jobFail },
    integrations: {
      telegramBot: { connected: !!center?.telegramBotToken, username: center?.telegramBotUsername ?? null, aiReply: !!center?.aiReplyTelegram },
      sms: { connected: !!sms, source: sms?.source ?? null, dryRun: isSmsDryRun() || !sms },
      social: social.map((s) => ({ channel: s.channel, enabled: s.enabled })),
      cron: { secretSet: !!process.env.CRON_SECRET?.trim() },
      appUrl: { set: !!process.env.APP_URL?.trim() },
    },
    messages: { since: since7.toISOString(), byChannel: messages, failed: failed.map((f) => ({ ...f, createdAt: f.createdAt.toISOString() })) },
    finance: { voidedPayments: voided, refunds },
  };
}
