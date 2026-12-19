/**
 * Phase 8 — "Sinov darslari" (Trial Lessons) Prisma servisi.
 *
 * Arxitektura qarori (yagona haqiqat manbai va orqaga moslik):
 * - `trial_lessons` — sinov darslarining asosiy haqiqat manbai (bir lidga bir nechta sinov, davomat natijasi,
 *   o'qituvchi, kurs, izoh, bekor qilish va konversiya tarixi).
 * - `Lead.trialAt` va `Lead.trialGroupId` o'chirilmagan: har o'zgarishda `syncLeadPrimaryTrial` orqali asosiy
 *   (eng yaqin `SCHEDULED`, bo'lmasa oxirgi `ATTENDED`/`ABSENT`) sinov bilan avtomatik sinxronlanadi.
 * - Eski lidlardagi `Lead.trialAt` qiymatlari `ensureLegacyTrials(centerId)` orqali idempotent (advisory lock bilan)
 *   `trial_lessons` ga ko'chiriladi; eski `PATCH /api/leads { trialAt }` mijozi `syncTrialsFromLegacyLeadPatch`
 *   orqali yangi jadvalni ham yangilaydi.
 * - Sinov o'quvchisi uchun konversiyadan oldin `User` (`STUDENT`) va `Attendance` yaratilmaydi; natija
 *   `trial_lessons` da saqlanadi (agar guruhning shu kungi `LessonSession` darsi bo'lsa `lessonSessionId` bog'lanadi).
 * - Konversiya `convertToStudent` ni qayta ishlatadi; band telefon bo'lsa dublikat hisob hech qachon yaratilmaydi;
 *   ixtiyoriy guruhga qo'shish (`GroupStudent`) sig'im va to'qnashuvni tekshiradi, lekin moliyaviy jadvallarga
 *   (`Charge`/`Payment`) tegmaydi.
 */
import { Prisma } from '@prisma/client';
import type { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { formatDateTimeTashkent } from '@/lib/dates';
import { branchInCenter } from '@/lib/tenant';
import { enrollGuard, loadCalendar } from '@/lib/group-schedule-service';
import { phoneTail, samePhone } from '@/lib/lead-core';
import {
  convertToStudent,
  ensureLeadConfig,
  logActivity,
  moveStage,
  stageForStatus,
  type Tx,
} from '@/lib/lead-service';
import {
  TRIAL_STATUS_LABELS,
  buildTrialWarnings,
  conversionStateOf,
  countTrialTabs,
  followUpUrgency,
  isTrialTab,
  matchesTrialTab,
  parseTashkentDateRange,
  pickPrimaryTrialForLead,
  tashkentDayStartUtc,
  tashkentYmd,
  type CreateTrialInput,
  type TrialResultInput,
  type TrialTab,
  type TrialTabRow,
  type UpdateTrialInput,
} from '@/lib/trial-core';

const STAFF_RESPONSIBLE_ROLES: Role[] = ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER'];

export const TRIAL_INCLUDE = {
  lead: {
    select: {
      id: true,
      fullName: true,
      phone: true,
      courseName: true,
      status: true,
      stageId: true,
      lostReasonId: true,
      lostNote: true,
      responsibleId: true,
      followUpAt: true,
      followUpNote: true,
      convertedStudentId: true,
      convertedAt: true,
      archivedAt: true,
      branchId: true,
      stage: { select: { id: true, name: true, color: true, baseStatus: true } },
    },
  },
  student: {
    select: { id: true, fullName: true, phone: true, studentCode: true, studentStatus: true, isActive: true },
  },
  group: {
    select: {
      id: true,
      name: true,
      branchId: true,
      courseId: true,
      teacherId: true,
      assistantTeacherId: true,
      daysOfWeek: true,
      startTime: true,
      endTime: true,
      capacity: true,
      isActive: true,
      academicStatus: true,
      course: { select: { id: true, name: true } },
      teacher: { select: { id: true, fullName: true } },
      _count: { select: { students: true } },
    },
  },
  teacher: { select: { id: true, fullName: true } },
  responsible: { select: { id: true, fullName: true } },
  branch: { select: { id: true, name: true } },
  lessonSession: { select: { id: true, lessonDate: true, topic: true } },
} satisfies Prisma.TrialLessonInclude;

export type TrialRecord = Prisma.TrialLessonGetPayload<{ include: typeof TRIAL_INCLUDE }>;

export type ServiceError = { ok: false; error: string; status: number; extra?: Record<string, unknown> };

function toTabRow(t: TrialRecord): TrialTabRow {
  return {
    status: t.status,
    scheduledAt: t.scheduledAt,
    studentId: t.studentId,
    leadConvertedStudentId: t.lead.convertedStudentId,
    leadStatus: t.lead.status,
  };
}

export function serializeTrial(t: TrialRecord, now: Date) {
  const tabRow = toTabRow(t);
  const effFollowUp = t.followUpAt ?? t.lead.followUpAt;
  const effFollowUpNote = t.followUpAt ? t.followUpNote : t.lead.followUpNote;
  return {
    id: t.id,
    leadId: t.leadId,
    branchId: t.branchId ?? t.group?.branchId ?? t.lead.branchId ?? null,
    branch: t.branch ?? null,
    groupId: t.groupId,
    group: t.group
      ? {
          id: t.group.id,
          name: t.group.name,
          daysOfWeek: t.group.daysOfWeek,
          startTime: t.group.startTime,
          endTime: t.group.endTime,
          capacity: t.group.capacity,
          memberCount: t.group._count.students,
          isActive: t.group.isActive,
          academicStatus: t.group.academicStatus,
          courseName: t.group.course.name,
          teacherName: t.group.teacher.fullName,
        }
      : null,
    teacherId: t.teacherId ?? t.group?.teacherId ?? null,
    teacher: t.teacher ?? t.group?.teacher ?? null,
    courseName: t.courseName ?? t.group?.course.name ?? t.lead.courseName ?? null,
    scheduledAt: t.scheduledAt.toISOString(),
    scheduledDateYmd: tashkentYmd(t.scheduledAt),
    status: t.status,
    resultNote: t.resultNote,
    lessonSession: t.lessonSession,
    responsibleId: t.responsibleId ?? t.lead.responsibleId ?? null,
    responsible: t.responsible ?? null,
    followUpAt: effFollowUp ? effFollowUp.toISOString() : null,
    followUpNote: effFollowUpNote ?? null,
    followUpUrgency: followUpUrgency(effFollowUp, now),
    studentId: t.studentId ?? t.lead.convertedStudentId ?? null,
    student: t.student ?? null,
    convertedAt: (t.convertedAt ?? t.lead.convertedAt)?.toISOString() ?? null,
    conversionState: conversionStateOf(tabRow),
    lead: {
      id: t.lead.id,
      fullName: t.lead.fullName,
      phone: t.lead.phone,
      courseName: t.lead.courseName,
      status: t.lead.status,
      stageId: t.lead.stageId,
      stage: t.lead.stage,
      lostReasonId: t.lead.lostReasonId,
      lostNote: t.lead.lostNote,
      convertedStudentId: t.lead.convertedStudentId,
      archivedAt: t.lead.archivedAt ? t.lead.archivedAt.toISOString() : null,
    },
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

function teacherScopeWhere(user: { id: string; role: Role }): Prisma.TrialLessonWhereInput {
  if (user.role !== 'TEACHER') return {};
  return {
    OR: [
      { teacherId: user.id },
      { group: { OR: [{ teacherId: user.id }, { assistantTeacherId: user.id }] } },
    ],
  };
}

// ---------------------------------------------------------------------------
// Idempotent ensure/backfill va Lead <-> TrialLesson sinxroni
// ---------------------------------------------------------------------------

/**
 * Eski lidlardagi `Lead.trialAt` yozuvlarini `trial_lessons` ga xavfsiz va idempotent ko'chiradi,
 * hamda konversiya bo'lgan lidlarning sinov yozuvlariga `studentId` ni bog'laydi.
 */
export async function ensureLegacyTrials(centerId: string): Promise<void> {
  const pending = await prisma.lead.count({
    where: {
      centerId,
      OR: [
        { trialAt: { not: null }, trialLessons: { none: {} } },
        {
          convertedStudentId: { not: null },
          trialLessons: { some: { studentId: null, status: { not: 'CANCELLED' } } },
        },
      ],
    },
  });
  if (pending === 0) return;

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'trials-ensure:' + centerId}))`;

    const legacyLeads = await tx.lead.findMany({
      where: { centerId, trialAt: { not: null }, trialLessons: { none: {} } },
      select: {
        id: true,
        branchId: true,
        courseName: true,
        trialAt: true,
        trialGroupId: true,
        responsibleId: true,
        followUpAt: true,
        followUpNote: true,
        convertedStudentId: true,
        convertedAt: true,
      },
    });

    if (legacyLeads.length > 0) {
      const groupIds = [...new Set(legacyLeads.map((l) => l.trialGroupId).filter((g): g is string => !!g))];
      const groups = groupIds.length
        ? await tx.group.findMany({
            where: { centerId, id: { in: groupIds } },
            select: { id: true, branchId: true, teacherId: true, course: { select: { name: true } } },
          })
        : [];
      const groupMap = new Map(groups.map((g) => [g.id, g]));

      await tx.trialLesson.createMany({
        data: legacyLeads.map((l) => {
          const g = l.trialGroupId ? groupMap.get(l.trialGroupId) : undefined;
          return {
            centerId,
            branchId: g?.branchId ?? l.branchId ?? null,
            leadId: l.id,
            groupId: g?.id ?? null,
            teacherId: g?.teacherId ?? null,
            courseName: l.courseName ?? g?.course.name ?? null,
            scheduledAt: l.trialAt!,
            status: 'SCHEDULED',
            responsibleId: l.responsibleId ?? null,
            followUpAt: l.followUpAt ?? null,
            followUpNote: l.followUpNote ?? null,
            studentId: l.convertedStudentId ?? null,
            convertedAt: l.convertedAt ?? null,
          };
        }),
      });
    }

    const convertedWithUnlinked = await tx.lead.findMany({
      where: {
        centerId,
        convertedStudentId: { not: null },
        trialLessons: { some: { studentId: null, status: { not: 'CANCELLED' } } },
      },
      select: { id: true, convertedStudentId: true, convertedAt: true },
    });
    for (const l of convertedWithUnlinked) {
      await tx.trialLesson.updateMany({
        where: { centerId, leadId: l.id, studentId: null, status: { not: 'CANCELLED' } },
        data: { studentId: l.convertedStudentId, convertedAt: l.convertedAt ?? new Date() },
      });
    }
  });
}

export async function syncLeadPrimaryTrial(tx: Tx, centerId: string, leadId: string): Promise<void> {
  const rows = await tx.trialLesson.findMany({
    where: { centerId, leadId },
    select: { id: true, status: true, scheduledAt: true, groupId: true },
  });
  const primary = pickPrimaryTrialForLead(rows);
  await tx.lead.update({
    where: { id: leadId },
    data: {
      trialAt: primary ? primary.scheduledAt : null,
      trialGroupId: primary ? primary.groupId : null,
    },
  });
}

/**
 * Eski `PATCH /api/leads { trialAt, trialGroupId }` mijozi uchun sinxronlash:
 * `trialAt: null` bo'lsa rejalashtirilgan (`SCHEDULED`) sinovni bekor qiladi (tarix saqlanadi);
 * vaqt berilsa mavjud `SCHEDULED` sinovni yangilaydi yoki yangisini yaratadi.
 */
export async function syncTrialsFromLegacyLeadPatch(params: {
  centerId: string;
  leadId: string;
  trialAt: Date | null;
  trialGroupId: string | null;
  actorId: string | null;
}): Promise<void> {
  const { centerId, leadId, trialAt, trialGroupId, actorId } = params;
  await ensureLegacyTrials(centerId);
  await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findFirst({
      where: { id: leadId, centerId },
      select: {
        id: true,
        branchId: true,
        courseName: true,
        responsibleId: true,
        followUpAt: true,
        followUpNote: true,
        convertedStudentId: true,
        convertedAt: true,
      },
    });
    if (!lead) return;

    if (trialAt === null) {
      await tx.trialLesson.updateMany({
        where: { centerId, leadId, status: 'SCHEDULED' },
        data: { status: 'CANCELLED' },
      });
      return;
    }

    const group = trialGroupId
      ? await tx.group.findFirst({
          where: { id: trialGroupId, centerId },
          select: { id: true, branchId: true, teacherId: true, course: { select: { name: true } } },
        })
      : null;

    const existing = await tx.trialLesson.findFirst({
      where: { centerId, leadId, status: 'SCHEDULED' },
      orderBy: { scheduledAt: 'desc' },
      select: { id: true },
    });

    if (existing) {
      await tx.trialLesson.update({
        where: { id: existing.id },
        data: {
          scheduledAt: trialAt,
          groupId: group?.id ?? null,
          ...(group
            ? {
                teacherId: group.teacherId,
                branchId: group.branchId,
                courseName: lead.courseName ?? group.course.name,
              }
            : {}),
        },
      });
    } else {
      await tx.trialLesson.create({
        data: {
          centerId,
          branchId: group?.branchId ?? lead.branchId ?? null,
          leadId,
          groupId: group?.id ?? null,
          teacherId: group?.teacherId ?? null,
          courseName: lead.courseName ?? group?.course.name ?? null,
          scheduledAt: trialAt,
          status: 'SCHEDULED',
          responsibleId: lead.responsibleId ?? null,
          followUpAt: lead.followUpAt ?? null,
          followUpNote: lead.followUpNote ?? null,
          studentId: lead.convertedStudentId ?? null,
          convertedAt: lead.convertedAt ?? null,
          createdById: actorId,
        },
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Phase 4 jadval/sig'im ogohlantirishlari
// ---------------------------------------------------------------------------

export async function computeTrialWarnings(params: {
  centerId: string;
  scheduledAt: Date;
  groupId: string | null;
  teacherId: string | null;
  excludeTrialId?: string;
}): Promise<string[]> {
  const { centerId, scheduledAt, groupId, excludeTrialId } = params;
  const ymd = tashkentYmd(scheduledAt);
  if (!ymd) return [];
  const dayStart = tashkentDayStartUtc(ymd);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);

  const [calendar, groupRow] = await Promise.all([
    loadCalendar(centerId, ymd, ymd),
    groupId
      ? prisma.group.findFirst({
          where: { id: groupId, centerId },
          select: {
            id: true,
            name: true,
            teacherId: true,
            isActive: true,
            academicStatus: true,
            capacity: true,
            _count: { select: { students: true } },
          },
        })
      : Promise.resolve(null),
  ]);

  const effectiveTeacherId = params.teacherId ?? groupRow?.teacherId ?? null;

  const [otherGroupTrials, otherTeacherTrials] = await Promise.all([
    groupRow
      ? prisma.trialLesson.count({
          where: {
            centerId,
            groupId: groupRow.id,
            status: 'SCHEDULED',
            scheduledAt: { gte: dayStart, lt: dayEnd },
            ...(excludeTrialId ? { id: { not: excludeTrialId } } : {}),
          },
        })
      : Promise.resolve(0),
    effectiveTeacherId
      ? prisma.trialLesson.findMany({
          where: {
            centerId,
            teacherId: effectiveTeacherId,
            status: 'SCHEDULED',
            scheduledAt: { gte: dayStart, lt: dayEnd },
            ...(excludeTrialId ? { id: { not: excludeTrialId } } : {}),
          },
          select: { id: true, scheduledAt: true, lead: { select: { fullName: true } } },
        })
      : Promise.resolve([]),
  ]);

  return buildTrialWarnings({
    scheduledAt,
    group: groupRow
      ? {
          id: groupRow.id,
          name: groupRow.name,
          isActive: groupRow.isActive,
          academicStatus: groupRow.academicStatus,
          capacity: groupRow.capacity,
          memberCount: groupRow._count.students,
          otherTrialsOnDay: otherGroupTrials,
        }
      : null,
    teacherId: effectiveTeacherId,
    occurrencesOnDay: calendar.occurrences.map((o) => ({
      groupId: o.groupId,
      groupName: o.groupName,
      teacherId: o.teacherId,
      assistantTeacherId: o.assistantTeacherId,
      roomId: o.roomId,
      start: o.start,
      end: o.end,
      status: o.status,
      holidayName: o.note ?? undefined,
    })),
    conflictsOnDay: calendar.conflicts,
    otherTeacherTrialsOnDay: otherTeacherTrials.map((t) => ({
      id: t.id,
      leadName: t.lead.fullName,
      scheduledAt: t.scheduledAt,
    })),
  });
}

// ---------------------------------------------------------------------------
// Ro'yxat, hisoblagichlar va ma'lumotnomalar
// ---------------------------------------------------------------------------

export interface ListTrialsParams {
  centerId: string;
  actor: { id: string; role: Role };
  tab?: string | null;
  q?: string | null;
  groupId?: string | null;
  teacherId?: string | null;
  responsibleId?: string | null;
  branchId?: string | null;
  from?: string | null;
  to?: string | null;
  leadId?: string | null;
  now?: Date;
}

export async function listTrials(params: ListTrialsParams) {
  const { centerId, actor } = params;
  const now = params.now ?? new Date();
  await ensureLeadConfig(centerId);
  await ensureLegacyTrials(centerId);

  const range = parseTashkentDateRange(params.from, params.to);
  if (!range.ok) return { ok: false as const, error: range.error, status: 400 };

  const isTeacher = actor.role === 'TEACHER';

  if (params.leadId) {
    const lead = await prisma.lead.findFirst({ where: { id: params.leadId, centerId }, select: { id: true } });
    if (!lead) return { ok: false as const, error: 'Lid topilmadi', status: 404 };
    const rows = await prisma.trialLesson.findMany({
      where: { centerId, leadId: params.leadId, ...teacherScopeWhere(actor) },
      orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }],
      include: TRIAL_INCLUDE,
    });
    return {
      ok: true as const,
      trials: rows.map((r) => serializeTrial(r, now)),
      counts: countTrialTabs(rows.map(toTabRow), now),
    };
  }

  const where: Prisma.TrialLessonWhereInput = {
    centerId,
    lead: { archivedAt: null },
    ...teacherScopeWhere(actor),
  };

  if (params.branchId) where.branchId = params.branchId;
  if (params.groupId) where.groupId = params.groupId === 'none' ? null : params.groupId;
  if (params.teacherId) where.teacherId = params.teacherId === 'none' ? null : params.teacherId;
  if (params.responsibleId) where.responsibleId = params.responsibleId === 'none' ? null : params.responsibleId;
  if (range.data.gte || range.data.lt) {
    where.scheduledAt = {
      ...(range.data.gte ? { gte: range.data.gte } : {}),
      ...(range.data.lt ? { lt: range.data.lt } : {}),
    };
  }

  const q = (params.q ?? '').trim().slice(0, 80);
  if (q) {
    const digits = q.replace(/\D/g, '');
    where.AND = [
      {
        OR: [
          { lead: { fullName: { contains: q, mode: 'insensitive' } } },
          { student: { fullName: { contains: q, mode: 'insensitive' } } },
          { student: { studentCode: { contains: q.replace(/\s+/g, ''), mode: 'insensitive' } } },
          { courseName: { contains: q, mode: 'insensitive' } },
          { group: { name: { contains: q, mode: 'insensitive' } } },
          { resultNote: { contains: q, mode: 'insensitive' } },
          ...(digits.length >= 3 ? [{ lead: { phone: { contains: digits.slice(-9) } } }] : []),
        ],
      },
    ];
  }

  const [rows, groups, teachers, managers, branches, courses, reasons, leads] = await Promise.all([
    prisma.trialLesson.findMany({
      where,
      orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'desc' }],
      take: 2000,
      include: TRIAL_INCLUDE,
    }),
    prisma.group.findMany({
      where: isTeacher
        ? { centerId, OR: [{ teacherId: actor.id }, { assistantTeacherId: actor.id }] }
        : { centerId },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        branchId: true,
        teacherId: true,
        daysOfWeek: true,
        startTime: true,
        endTime: true,
        capacity: true,
        isActive: true,
        academicStatus: true,
        course: { select: { id: true, name: true } },
        teacher: { select: { id: true, fullName: true } },
        _count: { select: { students: true } },
      },
    }),
    prisma.user.findMany({
      where: isTeacher ? { centerId, id: actor.id, role: 'TEACHER' } : { centerId, role: 'TEACHER', isActive: true },
      orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true },
    }),
    isTeacher
      ? Promise.resolve([])
      : prisma.user.findMany({
          where: { centerId, isActive: true, role: { in: STAFF_RESPONSIBLE_ROLES } },
          orderBy: { fullName: 'asc' },
          select: { id: true, fullName: true, role: true },
        }),
    prisma.branch.findMany({
      where: { centerId },
      orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true },
    }),
    prisma.course.findMany({
      where: { centerId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
    isTeacher
      ? Promise.resolve([])
      : prisma.leadLostReason.findMany({
          where: { centerId, isActive: true },
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, name: true },
        }),
    isTeacher
      ? Promise.resolve([])
      : prisma.lead.findMany({
          where: { centerId, archivedAt: null, convertedStudentId: null },
          orderBy: { createdAt: 'desc' },
          take: 500,
          select: {
            id: true,
            fullName: true,
            phone: true,
            courseName: true,
            branchId: true,
            responsibleId: true,
            status: true,
          },
        }),
  ]);

  // Bog'lanmagan responsible / student yozuvlari (lead orqali kelgan bo'lsa) to'ldiriladi
  const missingStudentIds = [
    ...new Set(
      rows
        .filter((r) => !r.student && r.lead.convertedStudentId)
        .map((r) => r.lead.convertedStudentId!)
    ),
  ];
  const missingRespIds = [
    ...new Set(
      rows
        .filter((r) => !r.responsible && (r.responsibleId || r.lead.responsibleId))
        .map((r) => (r.responsibleId ?? r.lead.responsibleId)!)
    ),
  ];
  const [extraStudents, extraResps] = await Promise.all([
    missingStudentIds.length
      ? prisma.user.findMany({
          where: { centerId, id: { in: missingStudentIds } },
          select: { id: true, fullName: true, phone: true, studentCode: true, studentStatus: true, isActive: true },
        })
      : Promise.resolve([]),
    missingRespIds.length
      ? prisma.user.findMany({
          where: { centerId, id: { in: missingRespIds } },
          select: { id: true, fullName: true },
        })
      : Promise.resolve([]),
  ]);
  const stuMap = new Map(extraStudents.map((s) => [s.id, s]));
  const respMap = new Map(extraResps.map((u) => [u.id, u]));

  const enriched: TrialRecord[] = rows.map((r) => ({
    ...r,
    student: r.student ?? (r.lead.convertedStudentId ? stuMap.get(r.lead.convertedStudentId) ?? null : null),
    responsible:
      r.responsible ??
      (r.responsibleId ? respMap.get(r.responsibleId) ?? null : r.lead.responsibleId ? respMap.get(r.lead.responsibleId) ?? null : null),
  }));

  const counts = countTrialTabs(enriched.map(toTabRow), now);

  const requestedTab: TrialTab | 'all' =
    params.tab === 'all' ? 'all' : isTrialTab(params.tab) ? params.tab : 'upcoming';

  const filtered =
    requestedTab === 'all'
      ? enriched.filter((r) => r.status !== 'CANCELLED')
      : enriched.filter((r) => matchesTrialTab(toTabRow(r), requestedTab, now));

  const ascTabs = requestedTab === 'upcoming' || requestedTab === 'today';
  filtered.sort((a, b) =>
    ascTabs
      ? a.scheduledAt.getTime() - b.scheduledAt.getTime()
      : b.scheduledAt.getTime() - a.scheduledAt.getTime()
  );

  return {
    ok: true as const,
    tab: requestedTab,
    counts,
    trials: filtered.map((r) => serializeTrial(r, now)),
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      branchId: g.branchId,
      teacherId: g.teacherId,
      teacherName: g.teacher.fullName,
      courseId: g.course.id,
      courseName: g.course.name,
      daysOfWeek: g.daysOfWeek,
      startTime: g.startTime,
      endTime: g.endTime,
      capacity: g.capacity,
      memberCount: g._count.students,
      isActive: g.isActive,
      academicStatus: g.academicStatus,
    })),
    teachers,
    managers,
    branches,
    courses,
    reasons,
    leads,
  };
}

export async function getTrialForCenter(centerId: string, id: string, actor: { id: string; role: Role }, now = new Date()) {
  await ensureLegacyTrials(centerId);
  const row = await prisma.trialLesson.findFirst({
    where: { id, centerId, ...teacherScopeWhere(actor) },
    include: TRIAL_INCLUDE,
  });
  if (!row) return null;
  return serializeTrial(row, now);
}

// ---------------------------------------------------------------------------
// Tekshirilgan bog'lanishlar (guruh, o'qituvchi, mas'ul, filial)
// ---------------------------------------------------------------------------

async function resolveTrialRefs(
  centerId: string,
  refs: {
    groupId?: string | null;
    teacherId?: string | null;
    branchId?: string | null;
    responsibleId?: string | null;
  }
): Promise<
  | {
      ok: true;
      group: { id: string; name: string; branchId: string; teacherId: string; courseName: string } | null;
      teacherId: string | null;
      branchId: string | null;
      responsible: { id: string; fullName: string } | null;
    }
  | ServiceError
> {
  let group: { id: string; name: string; branchId: string; teacherId: string; courseName: string } | null = null;
  if (refs.groupId) {
    const g = await prisma.group.findFirst({
      where: { id: refs.groupId, centerId },
      select: { id: true, name: true, branchId: true, teacherId: true, course: { select: { name: true } } },
    });
    if (!g) return { ok: false, error: 'Tanlangan guruh topilmadi', status: 400 };
    group = { id: g.id, name: g.name, branchId: g.branchId, teacherId: g.teacherId, courseName: g.course.name };
  }

  let teacherId: string | null = refs.teacherId ?? null;
  if (teacherId) {
    const t = await prisma.user.findFirst({
      where: { id: teacherId, centerId, role: 'TEACHER', isActive: true },
      select: { id: true },
    });
    if (!t) return { ok: false, error: "Tanlangan o'qituvchi topilmadi", status: 400 };
    teacherId = t.id;
  } else if (group) {
    teacherId = group.teacherId;
  }

  let branchId: string | null = refs.branchId ?? null;
  if (branchId) {
    if (!(await branchInCenter(branchId, centerId))) {
      return { ok: false, error: 'Tanlangan filial topilmadi', status: 400 };
    }
  } else if (group) {
    branchId = group.branchId;
  }

  let responsible: { id: string; fullName: string } | null = null;
  if (refs.responsibleId) {
    const m = await prisma.user.findFirst({
      where: { id: refs.responsibleId, centerId, isActive: true, role: { in: STAFF_RESPONSIBLE_ROLES } },
      select: { id: true, fullName: true },
    });
    if (!m) return { ok: false, error: "Mas'ul xodim topilmadi", status: 400 };
    responsible = m;
  }

  return { ok: true, group, teacherId, branchId, responsible };
}

// ---------------------------------------------------------------------------
// Sinov darsi yaratish, tahrirlash, natija, bekor qilish, rad etish va tiklash
// ---------------------------------------------------------------------------

export async function createTrial(params: {
  centerId: string;
  actorId: string;
  actorBranchId?: string | null;
  input: CreateTrialInput;
  now?: Date;
}) {
  const { centerId, actorId, input } = params;
  const now = params.now ?? new Date();
  await ensureLeadConfig(centerId);
  await ensureLegacyTrials(centerId);

  const lead = await prisma.lead.findFirst({
    where: { id: input.leadId, centerId },
    select: {
      id: true,
      fullName: true,
      branchId: true,
      courseName: true,
      status: true,
      stageId: true,
      responsibleId: true,
      followUpAt: true,
      followUpNote: true,
      convertedStudentId: true,
      convertedAt: true,
      archivedAt: true,
    },
  });
  if (!lead) return { ok: false as const, error: 'Lid topilmadi', status: 404 };
  if (lead.archivedAt) return { ok: false as const, error: 'Arxivdagi lidni avval tiklang', status: 409 };
  if (lead.convertedStudentId) {
    return { ok: false as const, error: "Bu lid allaqachon o'quvchiga aylantirilgan", status: 409 };
  }

  const refs = await resolveTrialRefs(centerId, {
    groupId: input.groupId,
    teacherId: input.teacherId,
    branchId: input.branchId,
    responsibleId: input.responsibleId,
  });
  if (!refs.ok) return refs;

  const branchId = refs.branchId ?? lead.branchId ?? params.actorBranchId ?? null;
  const courseName = input.courseName ?? refs.group?.courseName ?? lead.courseName ?? null;
  const responsibleId = refs.responsible?.id ?? lead.responsibleId ?? null;

  const created = await prisma.$transaction(async (tx) => {
    const t = await tx.trialLesson.create({
      data: {
        centerId,
        branchId,
        leadId: lead.id,
        groupId: refs.group?.id ?? null,
        teacherId: refs.teacherId,
        courseName,
        scheduledAt: input.scheduledAt,
        status: 'SCHEDULED',
        resultNote: input.resultNote,
        responsibleId,
        followUpAt: input.followUpAt ?? lead.followUpAt ?? null,
        followUpNote: input.followUpAt ? input.followUpNote : lead.followUpNote ?? null,
        createdById: actorId,
      },
    });

    const leadPatch: Prisma.LeadUncheckedUpdateInput = {};
    if (!lead.courseName && courseName) leadPatch.courseName = courseName;
    if (refs.responsible && refs.responsible.id !== lead.responsibleId) leadPatch.responsibleId = refs.responsible.id;
    if (input.followUpAt) {
      leadPatch.followUpAt = input.followUpAt;
      leadPatch.followUpNote = input.followUpNote ?? null;
    }
    if (Object.keys(leadPatch).length > 0) {
      await tx.lead.update({ where: { id: lead.id }, data: leadPatch });
    }
    await syncLeadPrimaryTrial(tx, centerId, lead.id);

    const groupSuffix = refs.group ? ` (${refs.group.name})` : courseName ? ` (${courseName})` : '';
    await logActivity(
      centerId,
      lead.id,
      'TRIAL',
      `Sinov darsiga yozildi: ${formatDateTimeTashkent(input.scheduledAt)}${groupSuffix}`,
      actorId,
      { trialId: t.id, groupId: refs.group?.id ?? null, teacherId: refs.teacherId, scheduledAt: input.scheduledAt.toISOString() },
      tx
    );
    return t;
  });

  // Lid NEW yoki CONTACTED bosqichda bo'lsa, mavjud moveStage orqali TRIAL bosqichiga o'tkaziladi
  if (lead.status === 'NEW' || lead.status === 'CONTACTED') {
    const trialStage = await stageForStatus(centerId, 'TRIAL');
    if (trialStage && trialStage.id !== lead.stageId) {
      await moveStage(centerId, lead.id, trialStage.id, { actorId });
    }
  }

  const [full, warnings] = await Promise.all([
    prisma.trialLesson.findUniqueOrThrow({ where: { id: created.id }, include: TRIAL_INCLUDE }),
    computeTrialWarnings({
      centerId,
      scheduledAt: input.scheduledAt,
      groupId: refs.group?.id ?? null,
      teacherId: refs.teacherId,
      excludeTrialId: created.id,
    }),
  ]);

  return { ok: true as const, trial: serializeTrial(full, now), warnings };
}

export async function updateTrial(params: {
  centerId: string;
  trialId: string;
  actorId: string;
  input: UpdateTrialInput;
  now?: Date;
}) {
  const { centerId, trialId, actorId, input } = params;
  const now = params.now ?? new Date();
  await ensureLegacyTrials(centerId);

  const old = await prisma.trialLesson.findFirst({
    where: { id: trialId, centerId },
    include: { lead: { select: { id: true, fullName: true, branchId: true, archivedAt: true, responsibleId: true, courseName: true } } },
  });
  if (!old) return { ok: false as const, error: 'Sinov darsi topilmadi', status: 404 };
  if (old.lead.archivedAt) return { ok: false as const, error: 'Arxivdagi lidni avval tiklang', status: 409 };
  if (old.status === 'CANCELLED') {
    return { ok: false as const, error: "Bekor qilingan sinov darsini tahrirlab bo'lmaydi", status: 409 };
  }

  const groupChanged = input.groupId !== undefined && input.groupId !== old.groupId;
  const nextGroupId = input.groupId !== undefined ? input.groupId : old.groupId;
  // Guruh o'zgarib, teacherId/branchId aniq yuborilmagan bo'lsa yangi guruh o'qituvchisi va filiali olinadi
  const explicitTeacherId =
    input.teacherId !== undefined ? input.teacherId : groupChanged ? null : old.teacherId;
  const explicitBranchId =
    input.branchId !== undefined ? input.branchId : groupChanged ? null : old.branchId;

  const refs = await resolveTrialRefs(centerId, {
    groupId: nextGroupId,
    teacherId: explicitTeacherId,
    branchId: explicitBranchId,
    responsibleId: input.responsibleId !== undefined ? input.responsibleId : undefined,
  });
  if (!refs.ok) return refs;

  const data: Prisma.TrialLessonUncheckedUpdateInput = {};
  const leadPatch: Prisma.LeadUncheckedUpdateInput = {};
  const logs: { type: string; text: string }[] = [];

  if (input.scheduledAt !== undefined) data.scheduledAt = input.scheduledAt;
  if (input.groupId !== undefined) data.groupId = refs.group?.id ?? null;
  if (input.teacherId !== undefined || groupChanged) {
    data.teacherId = refs.teacherId;
  }
  if (input.branchId !== undefined || groupChanged) {
    data.branchId = refs.branchId ?? old.lead.branchId ?? null;
  }
  if (input.courseName !== undefined) {
    data.courseName = input.courseName ?? refs.group?.courseName ?? null;
  } else if (input.groupId !== undefined && refs.group && !old.courseName) {
    data.courseName = refs.group.courseName;
  }
  if (input.resultNote !== undefined) data.resultNote = input.resultNote;

  if (input.responsibleId !== undefined) {
    data.responsibleId = refs.responsible?.id ?? null;
    leadPatch.responsibleId = refs.responsible?.id ?? null;
    if ((refs.responsible?.id ?? null) !== old.responsibleId) {
      logs.push({
        type: 'ASSIGN',
        text: refs.responsible ? `Mas'ul: ${refs.responsible.fullName}` : "Mas'ul olib tashlandi",
      });
    }
  }

  if (input.followUpAt !== undefined) {
    data.followUpAt = input.followUpAt;
    leadPatch.followUpAt = input.followUpAt;
    logs.push({
      type: 'FOLLOWUP',
      text: input.followUpAt ? `Eslatma: ${formatDateTimeTashkent(input.followUpAt)}` : 'Eslatma olib tashlandi',
    });
  }
  if (input.followUpNote !== undefined) {
    data.followUpNote = input.followUpNote;
    leadPatch.followUpNote = input.followUpNote;
  }

  if (
    (input.scheduledAt && input.scheduledAt.getTime() !== old.scheduledAt.getTime()) ||
    (input.groupId !== undefined && input.groupId !== old.groupId)
  ) {
    const dt = input.scheduledAt ?? old.scheduledAt;
    const grp = refs.group ? ` (${refs.group.name})` : '';
    logs.push({ type: 'TRIAL', text: `Sinov darsi yangilandi: ${formatDateTimeTashkent(dt)}${grp}` });
  }

  await prisma.$transaction(async (tx) => {
    if (Object.keys(data).length > 0) {
      await tx.trialLesson.update({ where: { id: old.id }, data });
    }
    if (Object.keys(leadPatch).length > 0) {
      await tx.lead.update({ where: { id: old.leadId }, data: leadPatch });
    }
    await syncLeadPrimaryTrial(tx, centerId, old.leadId);
    for (const l of logs) {
      await logActivity(centerId, old.leadId, l.type, l.text, actorId, { trialId: old.id }, tx);
    }
  });

  const finalSched = input.scheduledAt ?? old.scheduledAt;
  const finalGroup = refs.group?.id ?? null;
  const finalTeacher = refs.teacherId;

  const [full, warnings] = await Promise.all([
    prisma.trialLesson.findUniqueOrThrow({ where: { id: old.id }, include: TRIAL_INCLUDE }),
    computeTrialWarnings({
      centerId,
      scheduledAt: finalSched,
      groupId: finalGroup,
      teacherId: finalTeacher,
      excludeTrialId: old.id,
    }),
  ]);

  return { ok: true as const, trial: serializeTrial(full, now), warnings };
}

export async function markTrialResult(params: {
  centerId: string;
  trialId: string;
  actorId: string;
  input: TrialResultInput;
  now?: Date;
}) {
  const { centerId, trialId, actorId, input } = params;
  const now = params.now ?? new Date();
  await ensureLegacyTrials(centerId);

  const old = await prisma.trialLesson.findFirst({
    where: { id: trialId, centerId },
    include: { lead: { select: { id: true, fullName: true, archivedAt: true } } },
  });
  if (!old) return { ok: false as const, error: 'Sinov darsi topilmadi', status: 404 };
  if (old.lead.archivedAt) return { ok: false as const, error: 'Arxivdagi lidni avval tiklang', status: 409 };
  if (old.status === 'CANCELLED') {
    return { ok: false as const, error: "Bekor qilingan sinov darsiga natija belgilab bo'lmaydi", status: 409 };
  }

  // Mavjud LessonSession bilan bog'lash (User/Attendance yaratilmaydi: hisob-kitobga ta'sir qilmaydi)
  let lessonSessionId = old.lessonSessionId;
  if (old.groupId) {
    const lessonDate = tashkentYmd(old.scheduledAt);
    const session = await prisma.lessonSession.findUnique({
      where: { groupId_lessonDate: { groupId: old.groupId, lessonDate } },
      select: { id: true },
    });
    lessonSessionId = session?.id ?? null;
  }

  const nextNote = input.resultNote !== undefined ? input.resultNote : old.resultNote;
  const statusChanged = old.status !== input.status || old.resultNote !== nextNote;

  await prisma.$transaction(async (tx) => {
    await tx.trialLesson.update({
      where: { id: old.id },
      data: {
        status: input.status,
        resultNote: nextNote,
        lessonSessionId,
        ...(input.followUpAt !== undefined ? { followUpAt: input.followUpAt } : {}),
        ...(input.followUpNote !== undefined ? { followUpNote: input.followUpNote } : {}),
      },
    });

    const leadData: Prisma.LeadUncheckedUpdateInput = {};
    if (input.status === 'ATTENDED') leadData.lastContactAt = now;
    if (input.followUpAt !== undefined) leadData.followUpAt = input.followUpAt;
    if (input.followUpNote !== undefined) leadData.followUpNote = input.followUpNote;
    if (Object.keys(leadData).length > 0) {
      await tx.lead.update({ where: { id: old.leadId }, data: leadData });
    }
    await syncLeadPrimaryTrial(tx, centerId, old.leadId);

    if (statusChanged) {
      const label = TRIAL_STATUS_LABELS[input.status];
      const notePart = nextNote ? ` — ${nextNote}` : '';
      await logActivity(
        centerId,
        old.leadId,
        'TRIAL_RESULT',
        `Sinov darsi natijasi: ${label}${notePart}`,
        actorId,
        { trialId: old.id, status: input.status, resultNote: nextNote, lessonSessionId },
        tx
      );
    }
    if (input.followUpAt !== undefined) {
      await logActivity(
        centerId,
        old.leadId,
        'FOLLOWUP',
        input.followUpAt ? `Eslatma: ${formatDateTimeTashkent(input.followUpAt)}` : 'Eslatma olib tashlandi',
        actorId,
        { trialId: old.id },
        tx
      );
    }
  });

  const full = await prisma.trialLesson.findUniqueOrThrow({ where: { id: old.id }, include: TRIAL_INCLUDE });
  return { ok: true as const, trial: serializeTrial(full, now) };
}

export async function cancelTrial(params: {
  centerId: string;
  trialId: string;
  actorId: string;
  reason?: string | null;
  now?: Date;
}) {
  const { centerId, trialId, actorId } = params;
  const now = params.now ?? new Date();
  await ensureLegacyTrials(centerId);

  const old = await prisma.trialLesson.findFirst({
    where: { id: trialId, centerId },
    include: { lead: { select: { id: true, fullName: true, archivedAt: true, convertedStudentId: true } } },
  });
  if (!old) return { ok: false as const, error: 'Sinov darsi topilmadi', status: 404 };
  if (old.lead.archivedAt) return { ok: false as const, error: 'Arxivdagi lidni avval tiklang', status: 409 };
  if (old.status === 'CANCELLED') {
    return { ok: false as const, error: 'Bu sinov darsi allaqachon bekor qilingan', status: 409 };
  }
  if (old.studentId || old.lead.convertedStudentId) {
    return { ok: false as const, error: "O'quvchiga aylangan sinov darsini bekor qilib bo'lmaydi", status: 409 };
  }

  const reason = params.reason ? params.reason.trim().slice(0, 300) || null : null;

  await prisma.$transaction(async (tx) => {
    await tx.trialLesson.update({
      where: { id: old.id },
      data: { status: 'CANCELLED', ...(reason ? { resultNote: reason } : {}) },
    });
    await syncLeadPrimaryTrial(tx, centerId, old.leadId);
    await logActivity(
      centerId,
      old.leadId,
      'TRIAL',
      `Sinov darsi bekor qilindi${reason ? `: ${reason}` : ''}`,
      actorId,
      { trialId: old.id, cancelled: true },
      tx
    );
  });

  const full = await prisma.trialLesson.findUniqueOrThrow({ where: { id: old.id }, include: TRIAL_INCLUDE });
  return { ok: true as const, trial: serializeTrial(full, now) };
}

export async function rejectTrialLead(params: {
  centerId: string;
  trialId: string;
  actorId: string;
  lostReasonId: string | null;
  lostNote: string | null;
  now?: Date;
}) {
  const { centerId, trialId, actorId, lostReasonId, lostNote } = params;
  const now = params.now ?? new Date();
  await ensureLeadConfig(centerId);
  await ensureLegacyTrials(centerId);

  const trial = await prisma.trialLesson.findFirst({
    where: { id: trialId, centerId },
    include: { lead: { select: { id: true, convertedStudentId: true, archivedAt: true } } },
  });
  if (!trial) return { ok: false as const, error: 'Sinov darsi topilmadi', status: 404 };
  if (trial.lead.archivedAt) return { ok: false as const, error: 'Arxivdagi lidni avval tiklang', status: 409 };
  if (trial.studentId || trial.lead.convertedStudentId) {
    return { ok: false as const, error: "O'quvchiga aylangan lidni rad etib bo'lmaydi", status: 409 };
  }

  const lostStage = await stageForStatus(centerId, 'LOST');
  if (!lostStage) return { ok: false as const, error: 'Rad etilgan bosqich topilmadi', status: 400 };

  const moved = await moveStage(centerId, trial.leadId, lostStage.id, {
    lostReasonId,
    lostNote,
    actorId,
  });
  if (!moved.ok) return moved;

  const full = await prisma.trialLesson.findUniqueOrThrow({ where: { id: trial.id }, include: TRIAL_INCLUDE });
  return { ok: true as const, trial: serializeTrial(full, now) };
}

export async function reopenTrialLead(params: {
  centerId: string;
  trialId: string;
  actorId: string;
  now?: Date;
}) {
  const { centerId, trialId, actorId } = params;
  const now = params.now ?? new Date();
  await ensureLeadConfig(centerId);
  await ensureLegacyTrials(centerId);

  const trial = await prisma.trialLesson.findFirst({
    where: { id: trialId, centerId },
    include: { lead: { select: { id: true, status: true, archivedAt: true } } },
  });
  if (!trial) return { ok: false as const, error: 'Sinov darsi topilmadi', status: 404 };
  if (trial.lead.archivedAt) return { ok: false as const, error: 'Arxivdagi lidni avval tiklang', status: 409 };
  if (trial.lead.status !== 'LOST') {
    return { ok: false as const, error: 'Faqat rad etilgan lidni qayta ochish mumkin', status: 409 };
  }

  const targetStage =
    (await stageForStatus(centerId, 'TRIAL')) ??
    (await stageForStatus(centerId, 'CONTACTED')) ??
    (await stageForStatus(centerId, 'NEW'));
  if (!targetStage) return { ok: false as const, error: 'Faol bosqich topilmadi', status: 400 };

  const moved = await moveStage(centerId, trial.leadId, targetStage.id, { actorId });
  if (!moved.ok) return moved;

  const full = await prisma.trialLesson.findUniqueOrThrow({ where: { id: trial.id }, include: TRIAL_INCLUDE });
  return { ok: true as const, trial: serializeTrial(full, now) };
}

// ---------------------------------------------------------------------------
// Konversiya (dublikatsiz, parallel himoyali, ixtiyoriy guruhga qo'shish — moliyasiz)
// ---------------------------------------------------------------------------

async function precheckEnrollGroup(centerId: string, groupId: string, existingStudentId?: string) {
  const g = await prisma.group.findFirst({
    where: { id: groupId, centerId },
    select: { id: true, name: true, isActive: true, academicStatus: true, capacity: true, _count: { select: { students: true } } },
  });
  if (!g) return { ok: false as const, error: 'Tanlangan guruh topilmadi', status: 400 };
  if (!g.isActive) return { ok: false as const, error: 'Tanlangan guruh arxivda (faol emas)', status: 409 };
  if (g.academicStatus === 'GRADUATED') {
    return { ok: false as const, error: "Bitirilgan guruhga o'quvchi qo'shib bo'lmaydi", status: 409 };
  }
  if (existingStudentId) {
    const already = await prisma.groupStudent.findUnique({
      where: { groupId_studentId: { groupId, studentId: existingStudentId } },
      select: { id: true },
    });
    if (!already) {
      const guard = await enrollGuard(centerId, groupId, existingStudentId);
      if (!guard.ok) return { ok: false as const, error: guard.error, status: 409 };
    }
  } else if (g.capacity !== null && g. _count.students >= g.capacity) {
    return {
      ok: false as const,
      error: `Guruh to'lgan (${g._count.students}/${g.capacity}). Guruhsiz aylantiring yoki kutish ro'yxatiga qo'shing`,
      status: 409,
    };
  }
  return { ok: true as const, group: g };
}

async function enrollIntoGroupWithoutBillingTx(tx: Tx, centerId: string, groupId: string, studentId: string): Promise<boolean> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'trial-enroll:' + groupId}))`;
  const g = await tx.group.findFirst({
    where: { id: groupId, centerId },
    select: { id: true, isActive: true, academicStatus: true, capacity: true },
  });
  if (!g || !g.isActive || g.academicStatus === 'GRADUATED') {
    throw new Error('GROUP_CLOSED');
  }
  const already = await tx.groupStudent.findUnique({
    where: { groupId_studentId: { groupId, studentId } },
    select: { id: true },
  });
  if (already) return false;
  if (g.capacity !== null) {
    const cnt = await tx.groupStudent.count({ where: { groupId } });
    if (cnt >= g.capacity) throw new Error('GROUP_FULL');
  }
  // Ataylab Charge/Payment yozilmaydi (Phase 1–6 moliya qoidalari buzilmaydi)
  await tx.groupStudent.create({
    data: { centerId, groupId, studentId },
  });
  await tx.groupWaitlist.deleteMany({ where: { groupId, studentId } });
  return true;
}

export async function convertTrialToStudent(params: {
  centerId: string;
  trialId: string;
  actorId: string;
  enrollGroupId?: string | null;
  linkExisting?: boolean;
  now?: Date;
}) {
  const { centerId, trialId, actorId } = params;
  const now = params.now ?? new Date();
  await ensureLeadConfig(centerId);
  await ensureLegacyTrials(centerId);

  const trial = await prisma.trialLesson.findFirst({
    where: { id: trialId, centerId },
    include: {
      lead: {
        select: {
          id: true,
          fullName: true,
          phone: true,
          archivedAt: true,
          convertedStudentId: true,
          stageId: true,
        },
      },
    },
  });
  if (!trial) return { ok: false as const, error: 'Sinov darsi topilmadi', status: 404 };
  if (trial.status === 'CANCELLED') {
    return { ok: false as const, error: "Bekor qilingan sinov darsini o'quvchiga aylantirib bo'lmaydi", status: 409 };
  }
  if (trial.lead.archivedAt) {
    return { ok: false as const, error: 'Arxivdagi lidni avval tiklang', status: 409 };
  }
  if (trial.studentId || trial.lead.convertedStudentId) {
    return { ok: false as const, error: "Bu lid allaqachon o'quvchiga aylantirilgan", status: 409 };
  }

  const enrollGroupId = params.enrollGroupId ? params.enrollGroupId.trim() || null : null;

  // 1) Telefon bo'yicha mavjud foydalanuvchini tekshirish (aniq telefon VA shu markazda oxirgi 9 raqam)
  const exactUser = await prisma.user.findUnique({
    where: { phone: trial.lead.phone },
    select: { id: true, centerId: true, role: true, fullName: true, studentCode: true, studentStatus: true },
  });
  let existingUser = exactUser;
  if (!existingUser) {
    const tail = phoneTail(trial.lead.phone);
    if (tail.length >= 7) {
      const sameCenterCands = await prisma.user.findMany({
        where: { centerId, phone: { endsWith: tail.slice(-1) } },
        select: { id: true, centerId: true, role: true, fullName: true, phone: true, studentCode: true, studentStatus: true },
      });
      existingUser = sameCenterCands.find((u) => samePhone(u.phone, trial.lead.phone)) ?? null;
    }
  }

  if (existingUser) {
    // Boshqa markaz foydalanuvchisi yoki xodim/ota-ona bo'lsa: dublikat ham yaratilmaydi, bog'lanmaydi ham (409)
    if (existingUser.centerId !== centerId || existingUser.role !== 'STUDENT') {
      return { ok: false as const, error: 'Bu telefon raqam bilan foydalanuvchi allaqachon mavjud', status: 409 };
    }
    if (!params.linkExisting) {
      return {
        ok: false as const,
        error: `Bu telefon raqam bilan markazingizda o'quvchi allaqachon mavjud (${existingUser.fullName})`,
        status: 409,
        extra: {
          canLinkExisting: true,
          existingStudent: {
            id: existingUser.id,
            fullName: existingUser.fullName,
            studentCode: existingUser.studentCode,
          },
        },
      };
    }
    if (enrollGroupId && existingUser.studentStatus === 'ARCHIVED') {
      return { ok: false as const, error: "Arxivdagi o'quvchini guruhga qo'shib bo'lmaydi. Avval uni tiklang", status: 409 };
    }
    if (enrollGroupId) {
      const pre = await precheckEnrollGroup(centerId, enrollGroupId, existingUser.id);
      if (!pre.ok) return pre;
    }

    const stage = await stageForStatus(centerId, 'ENROLLED');
    try {
      let enrolled = false;
      await prisma.$transaction(async (tx) => {
        const claim = await tx.lead.updateMany({
          where: { id: trial.lead.id, centerId, convertedStudentId: null },
          data: { convertedAt: now },
        });
        if (claim.count === 0) throw new Error('ALREADY');
        await tx.lead.update({
          where: { id: trial.lead.id },
          data: {
            convertedStudentId: existingUser.id,
            status: 'ENROLLED',
            stageId: stage?.id ?? trial.lead.stageId,
            lostReasonId: null,
            lostNote: null,
          },
        });
        await tx.trialLesson.updateMany({
          where: { leadId: trial.lead.id, centerId, status: { not: 'CANCELLED' }, studentId: null },
          data: { studentId: existingUser.id, convertedAt: now },
        });
        if (enrollGroupId) {
          enrolled = await enrollIntoGroupWithoutBillingTx(tx, centerId, enrollGroupId, existingUser.id);
        }
        await logActivity(
          centerId,
          trial.lead.id,
          'CONVERT',
          `Mavjud o'quvchiga bog'landi: ${existingUser.fullName}`,
          actorId,
          { studentId: existingUser.id, linkedExisting: true, enrolledGroupId: enrolled ? enrollGroupId : null },
          tx
        );
      });

      const full = await prisma.trialLesson.findUniqueOrThrow({ where: { id: trial.id }, include: TRIAL_INCLUDE });
      return {
        ok: true as const,
        linkedExisting: true,
        studentId: existingUser.id,
        studentCode: existingUser.studentCode,
        password: null as string | null,
        fullName: existingUser.fullName,
        enrolledGroupId: enrolled ? enrollGroupId : null,
        trial: serializeTrial(full, now),
      };
    } catch (e) {
      if (e instanceof Error && e.message === 'ALREADY') {
        return { ok: false as const, error: "Bu lid allaqachon o'quvchiga aylantirilgan", status: 409 };
      }
      if (e instanceof Error && (e.message === 'GROUP_FULL' || e.message === 'GROUP_CLOSED')) {
        return { ok: false as const, error: "Tanlangan guruh to'lgan yoki yopilgan", status: 409 };
      }
      throw e;
    }
  }

  // 2) Yangi o'quvchi yaratishdan oldin guruh sig'imi tekshiriladi (xato bo'lsa ortiqcha User yaratilmasin)
  if (enrollGroupId) {
    const pre = await precheckEnrollGroup(centerId, enrollGroupId);
    if (!pre.ok) return pre;
  }

  // Mavjud convertToStudent qayta ishlatiladi (tarif limiti, parallel bosishdan himoya, studentCode, bir martalik parol)
  const conv = await convertToStudent(centerId, trial.lead.id, actorId);
  if (!conv.ok) {
    return {
      ok: false as const,
      error: conv.error,
      status: conv.status,
      ...(conv.planLimit ? { extra: { planLimit: true } } : {}),
    };
  }

  let enrolledGroupId: string | null = null;
  let enrollWarning: string | null = null;
  if (enrollGroupId) {
    try {
      const added = await prisma.$transaction((tx) =>
        enrollIntoGroupWithoutBillingTx(tx, centerId, enrollGroupId, conv.studentId)
      );
      if (added) enrolledGroupId = enrollGroupId;
    } catch (e) {
      if (e instanceof Error && (e.message === 'GROUP_FULL' || e.message === 'GROUP_CLOSED')) {
        enrollWarning = "O'quvchi yaratildi, lekin tanlangan guruh shu lahzada to'lgani sababli guruhga qo'shilmadi";
      } else {
        throw e;
      }
    }
  }

  const full = await prisma.trialLesson.findUniqueOrThrow({ where: { id: trial.id }, include: TRIAL_INCLUDE });
  return {
    ok: true as const,
    linkedExisting: false,
    studentId: conv.studentId,
    studentCode: conv.studentCode,
    password: conv.password,
    fullName: conv.fullName,
    enrolledGroupId,
    enrollWarning,
    trial: serializeTrial(full, now),
  };
}
