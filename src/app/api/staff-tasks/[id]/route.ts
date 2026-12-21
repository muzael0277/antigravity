import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { isStatus, parseTaskInput } from '@/lib/staff-task-core';
import { canEditFields, canWork, setStatus, taskDetail, updateTask, validateRefs } from '@/lib/staff-task-service';
import { requireTask } from '@/lib/staff-task-http';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await requireTask(id);
  if ('res' in r) return r.res;
  const { task, actor } = r;
  const detail = await taskDetail(task);
  return NextResponse.json({
    task: {
      id: task.id, title: task.title, description: task.description, status: task.status, priority: task.priority,
      dueDate: task.dueDate, recurrence: task.recurrence, recurrenceEnd: task.recurrenceEnd, parentTaskId: task.parentTaskId,
      assignee: task.assignee, createdById: task.createdById, completedAt: task.completedAt, createdAt: task.createdAt,
      leadId: task.leadId, studentId: task.studentId, groupId: task.groupId,
      participants: task.participants.map((p) => ({ id: p.userId, fullName: p.user.fullName })),
    },
    ...detail,
    can: { edit: canEditFields(actor, task), work: canWork(actor, task) },
  });
}

/** Maydonlarni yangilash va/yoki `status` o'zgartirish. Maydonlar — yaratuvchi yoki rahbar; holat — ishtirok etuvchilar. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await requireTask(id);
  if ('res' in r) return r.res;
  const { task, actor, user } = r;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "So'rov noto'g'ri" }, { status: 400 });
  const { status, note, ...fields } = body;
  if (status === undefined && Object.keys(fields).length === 0) return NextResponse.json({ error: "O'zgarish yo'q" }, { status: 400 });
  if (status !== undefined && !isStatus(status)) return NextResponse.json({ error: "Holat noto'g'ri" }, { status: 400 });
  if (status !== undefined && !canWork(actor, task)) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  let changed: string[] = [];
  if (Object.keys(fields).length) {
    if (!canEditFields(actor, task)) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    const p = parseTaskInput(fields, { partial: true });
    if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
    if (p.value.assigneeId && p.value.assigneeId !== task.assigneeId && p.value.assigneeId !== actor.id && !actor.manage) {
      return NextResponse.json({ error: "Boshqa xodimga tayinlash huquqi yo'q" }, { status: 403 });
    }
    const bad = await validateRefs(actor.centerId, p.value);
    if (bad) return NextResponse.json({ error: bad }, { status: 400 });
    changed = await updateTask(actor, task, p.value);
  }
  let out: { changed: boolean; nextId: string | null } = { changed: false, nextId: null };
  if (status !== undefined) {
    out = await setStatus(actor, task, status, typeof note === 'string' ? note : null);
    if (out.changed) audit(user, { section: 'kpi', action: 'UPDATE', entityType: 'StaffTask', entityId: task.id, summary: `Vazifa holati: ${task.status} → ${status} (${task.title})` });
  }
  if (changed.length) audit(user, { section: 'kpi', action: 'UPDATE', entityType: 'StaffTask', entityId: task.id, summary: `Vazifa tahrirlandi: ${task.title}` });
  return NextResponse.json({ ok: true, changed, statusChanged: out.changed, nextId: out.nextId });
}
