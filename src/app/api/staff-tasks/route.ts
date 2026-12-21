import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { tashkentYmd } from '@/lib/billing';
import { isOverdue, isStatus, parseTaskInput, type TaskInput } from '@/lib/staff-task-core';
import { createTask, validateRefs, visibleWhere } from '@/lib/staff-task-service';
import { requireTaskActor } from '@/lib/staff-task-http';

/** Kanban ro'yxati. Filtrlar: assigneeId, status, groupId, studentId, leadId, mine=1. */
export async function GET(req: NextRequest) {
  const a = await requireTaskActor();
  if ('res' in a) return a.res;
  const { actor } = a;
  const sp = new URL(req.url).searchParams;
  const today = tashkentYmd(new Date());
  const status = sp.get('status');
  const tasks = await prisma.staffTask.findMany({
    where: {
      ...visibleWhere(actor),
      ...(sp.get('mine') === '1' ? { assigneeId: actor.id } : {}),
      ...(sp.get('assigneeId') ? { assigneeId: sp.get('assigneeId')! } : {}),
      ...(isStatus(status) ? { status } : {}),
      ...(sp.get('groupId') ? { groupId: sp.get('groupId')! } : {}),
      ...(sp.get('studentId') ? { studentId: sp.get('studentId')! } : {}),
      ...(sp.get('leadId') ? { leadId: sp.get('leadId')! } : {}),
    },
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    take: 1000,
    include: {
      assignee: { select: { id: true, fullName: true } },
      _count: { select: { comments: true, attachments: true, participants: true } },
    },
  });
  return NextResponse.json({
    manage: actor.manage,
    today,
    tasks: tasks.map((t) => ({
      id: t.id, title: t.title, status: t.status, priority: t.priority, dueDate: t.dueDate,
      assignee: t.assignee, recurrence: t.recurrence, groupId: t.groupId, studentId: t.studentId, leadId: t.leadId,
      overdue: isOverdue(t.dueDate, t.status, today),
      comments: t._count.comments, attachments: t._count.attachments, participants: t._count.participants,
    })),
  });
}

export async function POST(req: NextRequest) {
  const a = await requireTaskActor();
  if ('res' in a) return a.res;
  const { actor, user } = a;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "So'rov noto'g'ri" }, { status: 400 });
  const p = parseTaskInput(body);
  if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
  const input = p.value as TaskInput;
  const assigneeId = input.assigneeId || actor.id;
  if (assigneeId !== actor.id && !actor.manage) {
    return NextResponse.json({ error: "Boshqa xodimga vazifa tayinlash huquqi yo'q" }, { status: 403 });
  }
  const bad = await validateRefs(actor.centerId, { ...input, assigneeId });
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });
  const id = await createTask(actor, { ...input, assigneeId });
  audit(user, { section: 'kpi', action: 'CREATE', entityType: 'StaffTask', entityId: id, summary: `Vazifa yaratildi: ${input.title}` });
  return NextResponse.json({ id }, { status: 201 });
}
