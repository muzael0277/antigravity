import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { botForCenter, escapeHtml, notifyUsers } from './telegram';
import { tashkentYmd } from './billing';
import {
  isClosed,
  needsReminder,
  nextDueDate,
  reminderText,
  taskStats,
  type TaskInput,
  type TaskStatus,
} from './staff-task-core';

/**
 * Phase 12 — xodim vazifalari servisi. Markaz doim sessiyadan. Ko'rinish:
 * `manage` (kpi:manage) — markazdagi hamma vazifa; boshqalar — o'ziga tayinlangan, o'zi yaratgan yoki ishtirokchi bo'lgani.
 */
export interface TaskActor {
  id: string;
  role: string;
  centerId: string;
  manage: boolean;
}

const STAFF_ROLES = ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT', 'TEACHER'] as const;

export function visibleWhere(a: TaskActor): Prisma.StaffTaskWhereInput {
  if (a.manage) return { centerId: a.centerId };
  return {
    centerId: a.centerId,
    OR: [{ assigneeId: a.id }, { createdById: a.id }, { participants: { some: { userId: a.id } } }],
  };
}

const taskInclude = {
  assignee: { select: { id: true, fullName: true, role: true } },
  participants: { select: { userId: true, user: { select: { fullName: true } } } },
} satisfies Prisma.StaffTaskInclude;

export async function loadTask(a: TaskActor, id: string) {
  return prisma.staffTask.findFirst({ where: { id, ...visibleWhere(a) }, include: taskInclude });
}
export type LoadedTask = NonNullable<Awaited<ReturnType<typeof loadTask>>>;

/** Bog'langan yozuvlar va xodimlar aynan shu markazga tegishlimi */
export async function validateRefs(
  centerId: string,
  r: { assigneeId?: string | null; participantIds?: string[]; leadId?: string | null; studentId?: string | null; groupId?: string | null }
): Promise<string | null> {
  const staffIds = [...new Set([...(r.assigneeId ? [r.assigneeId] : []), ...(r.participantIds ?? [])])];
  if (staffIds.length) {
    const n = await prisma.user.count({ where: { id: { in: staffIds }, centerId, isActive: true, role: { in: [...STAFF_ROLES] } } });
    if (n !== staffIds.length) return "Mas'ul yoki ishtirokchi markaz xodimi emas";
  }
  if (r.leadId && !(await prisma.lead.findFirst({ where: { id: r.leadId, centerId }, select: { id: true } }))) return 'Lid topilmadi';
  if (r.studentId && !(await prisma.user.findFirst({ where: { id: r.studentId, centerId, role: 'STUDENT' }, select: { id: true } }))) return "O'quvchi topilmadi";
  if (r.groupId && !(await prisma.group.findFirst({ where: { id: r.groupId, centerId }, select: { id: true } }))) return 'Guruh topilmadi';
  return null;
}

export const canEditFields = (a: TaskActor, t: { createdById: string }) => a.manage || t.createdById === a.id;
export const canWork = (a: TaskActor, t: { assigneeId: string; createdById: string; participants: { userId: string }[] }) =>
  a.manage || t.assigneeId === a.id || t.createdById === a.id || t.participants.some((p) => p.userId === a.id);

const safe = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    console.error('Task notify error:', e);
  }
};

export async function createTask(a: TaskActor, input: TaskInput) {
  const assigneeId = input.assigneeId || a.id;
  const participantIds = input.participantIds.filter((x) => x !== assigneeId);
  const task = await prisma.$transaction(async (tx) => {
    const t = await tx.staffTask.create({
      data: {
        centerId: a.centerId,
        title: input.title,
        description: input.description,
        priority: input.priority,
        dueDate: input.dueDate,
        assigneeId,
        createdById: a.id,
        leadId: input.leadId,
        studentId: input.studentId,
        groupId: input.groupId,
        recurrence: input.recurrence,
        recurrenceEnd: input.recurrence === 'NONE' ? null : input.recurrenceEnd,
        participants: { create: participantIds.map((userId) => ({ userId })) },
      },
      select: { id: true },
    });
    await tx.staffTaskEvent.create({ data: { taskId: t.id, userId: a.id, type: 'CREATED', toStatus: 'TODO' } });
    return t;
  });
  const notify = [assigneeId, ...participantIds].filter((x) => x !== a.id);
  if (notify.length) await safe(() => notifyUsers(notify, `📝 Yangi vazifa: <b>${escapeHtml(input.title)}</b>${input.dueDate ? `\nMuddat: ${input.dueDate}` : ''}`));
  return task.id;
}

/** Maydonlarni yangilash (nom, tavsif, ustuvorlik, muddat, mas'ul, ishtirokchilar, bog'lanishlar, takrorlanish) */
export async function updateTask(a: TaskActor, t: LoadedTask, patch: Partial<TaskInput>) {
  const data: Prisma.StaffTaskUncheckedUpdateInput = {};
  const changed: string[] = [];
  const set = <K extends keyof TaskInput>(k: K, col: keyof Prisma.StaffTaskUncheckedUpdateInput = k as never) => {
    if (patch[k] !== undefined && patch[k] !== (t as never as Record<string, unknown>)[col as string]) {
      (data as Record<string, unknown>)[col as string] = patch[k];
      changed.push(String(k));
    }
  };
  set('title'); set('description'); set('priority'); set('dueDate'); set('leadId'); set('studentId'); set('groupId');
  set('recurrence'); set('recurrenceEnd');
  const reassigned = patch.assigneeId && patch.assigneeId !== t.assigneeId;
  if (reassigned) { data.assigneeId = patch.assigneeId!; changed.push('assigneeId'); }
  if (data.recurrence === 'NONE') data.recurrenceEnd = null;
  await prisma.$transaction(async (tx) => {
    if (Object.keys(data).length) await tx.staffTask.update({ where: { id: t.id }, data });
    if (patch.participantIds) {
      const assignee = (patch.assigneeId as string | undefined) ?? t.assigneeId;
      const want = patch.participantIds.filter((x) => x !== assignee);
      await tx.staffTaskParticipant.deleteMany({ where: { taskId: t.id, userId: { notIn: want } } });
      await tx.staffTaskParticipant.createMany({ data: want.map((userId) => ({ taskId: t.id, userId })), skipDuplicates: true });
      changed.push('participantIds');
    }
    if (changed.length) {
      await tx.staffTaskEvent.create({
        data: { taskId: t.id, userId: a.id, type: reassigned ? 'ASSIGNED' : 'UPDATED', note: changed.join(', ').slice(0, 200) },
      });
    }
  });
  if (reassigned && patch.assigneeId !== a.id) {
    await safe(() => notifyUsers([patch.assigneeId!], `📝 Sizga vazifa tayinlandi: <b>${escapeHtml(patch.title ?? t.title)}</b>`));
  }
  return changed;
}

/**
 * Holatni o'zgartirish. DONE: completedAt/By yoziladi; takrorlanuvchi bo'lsa keyingi nusxa yaratiladi
 * (parentTaskId bilan bir marta — qayta bosish dublikat qilmaydi). Qayta ochilsa completedAt tozalanadi.
 */
export async function setStatus(a: TaskActor, t: LoadedTask, to: TaskStatus, note?: string | null) {
  if (t.status === to) return { changed: false, nextId: null as string | null };
  const today = tashkentYmd(new Date());
  let nextId: string | null = null;
  let applied = false;
  await prisma.$transaction(async (tx) => {
    const upd = await tx.staffTask.updateMany({
      where: { id: t.id, status: t.status },
      data: {
        status: to,
        completedAt: to === 'DONE' ? new Date() : null,
        completedById: to === 'DONE' ? a.id : null,
      },
    });
    if (upd.count === 0) return; // parallel o'zgarish
    applied = true;
    await tx.staffTaskEvent.create({
      data: {
        taskId: t.id, userId: a.id,
        type: isClosed(t.status) && !isClosed(to) ? 'REOPENED' : 'STATUS',
        fromStatus: t.status, toStatus: to, note: note?.slice(0, 500) || null,
      },
    });
    if (to === 'DONE' && t.recurrence !== 'NONE' && t.dueDate) {
      const exists = await tx.staffTask.findFirst({ where: { parentTaskId: t.id }, select: { id: true } });
      const nd = nextDueDate(t.dueDate, t.recurrence, t.recurrenceEnd, today);
      if (!exists && nd) {
        const n = await tx.staffTask.create({
          data: {
            centerId: t.centerId, title: t.title, description: t.description, priority: t.priority,
            dueDate: nd, assigneeId: t.assigneeId, createdById: t.createdById,
            leadId: t.leadId, studentId: t.studentId, groupId: t.groupId,
            recurrence: t.recurrence, recurrenceEnd: t.recurrenceEnd, parentTaskId: t.id,
            participants: { create: t.participants.map((p) => ({ userId: p.userId })) },
          },
          select: { id: true },
        });
        await tx.staffTaskEvent.create({ data: { taskId: n.id, userId: a.id, type: 'CREATED', toStatus: 'TODO', note: 'Takrorlanuvchi vazifa' } });
        nextId = n.id;
      }
    }
  });
  if (!applied) return { changed: false, nextId: null as string | null };
  if (to === 'DONE' && t.createdById !== a.id) {
    await safe(() => notifyUsers([t.createdById], `✅ Vazifa bajarildi: <b>${escapeHtml(t.title)}</b>`));
  }
  return { changed: true, nextId };
}

export async function addComment(a: TaskActor, t: LoadedTask, body: string) {
  const c = await prisma.staffTaskComment.create({ data: { taskId: t.id, userId: a.id, body: body.slice(0, 2000) }, select: { id: true } });
  const targets = [t.assigneeId, t.createdById, ...t.participants.map((p) => p.userId)].filter((x) => x !== a.id);
  if (targets.length) await safe(() => notifyUsers(targets, `💬 Vazifaga izoh: <b>${escapeHtml(t.title)}</b>\n${escapeHtml(body.slice(0, 300))}`));
  return c.id;
}

/** Vazifa to'liq ko'rinishi: izohlar, fayllar, tarix, bog'langan yozuv nomlari */
export async function taskDetail(t: LoadedTask) {
  const [comments, attachments, events, lead, student, group] = await Promise.all([
    prisma.staffTaskComment.findMany({ where: { taskId: t.id }, orderBy: { createdAt: 'asc' }, include: { user: { select: { fullName: true } } } }),
    prisma.staffTaskAttachment.findMany({ where: { taskId: t.id }, orderBy: { createdAt: 'asc' } }),
    prisma.staffTaskEvent.findMany({ where: { taskId: t.id }, orderBy: { createdAt: 'asc' } }),
    t.leadId ? prisma.lead.findFirst({ where: { id: t.leadId, centerId: t.centerId }, select: { id: true, fullName: true } }) : null,
    t.studentId ? prisma.user.findFirst({ where: { id: t.studentId, centerId: t.centerId }, select: { id: true, fullName: true, studentCode: true } }) : null,
    t.groupId ? prisma.group.findFirst({ where: { id: t.groupId, centerId: t.centerId }, select: { id: true, name: true } }) : null,
  ]);
  const userIds = [...new Set(events.map((e) => e.userId))];
  const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds }, centerId: t.centerId }, select: { id: true, fullName: true } }) : [];
  const nameOf = new Map(users.map((u) => [u.id, u.fullName]));
  return {
    comments: comments.map((c) => ({ id: c.id, body: c.body, createdAt: c.createdAt, userId: c.userId, userName: c.user.fullName })),
    attachments: attachments.map((x) => ({ id: x.id, fileName: x.fileName, fileSize: x.fileSize, mimeType: x.mimeType, createdAt: x.createdAt })),
    events: events.map((e) => ({ id: e.id, type: e.type, fromStatus: e.fromStatus, toStatus: e.toStatus, note: e.note, createdAt: e.createdAt, userName: nameOf.get(e.userId) ?? '—' })),
    links: { lead, student, group },
  };
}

/**
 * Eslatmalar (cron): muddati bugun/ertaga/o'tgan faol vazifalar — mas'ul va ishtirokchilarga Telegram.
 * Bot bo'lmasa hech narsa yuborilmaydi va belgilanmaydi (keyin bot ulansa eslatiladi).
 */
export async function runTaskReminders(now = new Date()) {
  const today = tashkentYmd(now);
  const tomorrow = tashkentYmd(new Date(now.getTime() + 86400000));
  const tasks = await prisma.staffTask.findMany({
    where: {
      status: { notIn: ['DONE', 'CANCELLED'] },
      dueDate: { not: null, lte: tomorrow },
      OR: [{ lastReminderOn: null }, { lastReminderOn: { not: today } }],
    },
    include: { participants: { select: { userId: true } } },
    take: 2000,
  });
  const res = { checked: tasks.length, sent: 0, noBot: 0 };
  const hasBot = new Map<string, boolean>();
  for (const t of tasks) {
    const kind = needsReminder(t, today);
    if (!kind) continue;
    if (!hasBot.has(t.centerId)) hasBot.set(t.centerId, !!(await botForCenter(t.centerId)));
    if (!hasBot.get(t.centerId)) { res.noBot++; continue; }
    const claim = await prisma.staffTask.updateMany({
      where: { id: t.id, OR: [{ lastReminderOn: null }, { lastReminderOn: { not: today } }] },
      data: { lastReminderOn: today },
    });
    if (claim.count === 0) continue;
    await safe(() => notifyUsers([t.assigneeId, ...t.participants.map((p) => p.userId)], escapeHtml(reminderText(kind, t.title))));
    res.sent++;
  }
  return res;
}

/** KPI uchun: oy ichida xodimlar bo'yicha vazifa statistikasi (oy = muddat yoki bajarilgan sana shu oyda) */
export async function monthTaskStats(centerId: string, month: string, userIds: string[]) {
  const today = tashkentYmd(new Date());
  const rows = await prisma.staffTask.findMany({
    where: {
      centerId,
      assigneeId: { in: userIds },
      OR: [{ dueDate: { startsWith: month } }, { completedAt: { gte: new Date(`${month}-01T00:00:00+05:00`) } }],
    },
    select: { assigneeId: true, status: true, dueDate: true, completedAt: true },
  });
  const by = new Map<string, { status: string; dueDate: string | null; completedYmd: string | null }[]>();
  for (const r of rows) {
    const done = r.completedAt ? tashkentYmd(r.completedAt) : null;
    if (r.status === 'DONE' && !(done && done.startsWith(month)) && !(r.dueDate && r.dueDate.startsWith(month))) continue;
    if (r.status !== 'DONE' && !(r.dueDate && r.dueDate.startsWith(month))) continue;
    const arr = by.get(r.assigneeId) ?? [];
    arr.push({ status: r.status, dueDate: r.dueDate, completedYmd: done });
    by.set(r.assigneeId, arr);
  }
  return new Map([...by].map(([id, list]) => [id, taskStats(list, today)]));
}
