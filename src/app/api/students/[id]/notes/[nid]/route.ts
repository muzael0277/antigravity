import { NextRequest, NextResponse } from 'next/server';
import type { StudentNote } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { parseNoteText } from '@/lib/student-profile';
import {
  auditStudentEvent,
  fail,
  readBody,
  requireManage,
  requireStudent,
  serverError,
  type StudentCtx,
} from '@/lib/student-http';

type Params = { params: Promise<{ id: string; nid: string }> };

/**
 * Izohni topadi va huquqni tekshiradi: o'zgartirish `students edit` talab qiladi, bundan tashqari faqat izoh
 * muallifi yoki `students archive` huquqi borlar (boshqa xodimning izohini) o'zgartira/o'chira oladi.
 */
async function resolveNote(
  context: Params
): Promise<{ ctx: StudentCtx; note: StudentNote } | { res: NextResponse }> {
  const r = await requireStudent(context.params, [['students', 'edit']]);
  if ('res' in r) return r;
  const denied = await requireManage(r.ctx.user, 'edit');
  if (denied) return { res: denied };
  const { nid } = await context.params;
  const note = await prisma.studentNote.findFirst({
    where: { id: nid, centerId: r.ctx.centerId, studentId: r.ctx.student.id },
  });
  if (!note) return { res: fail('Izoh topilmadi', 404) };
  if (note.authorId !== r.ctx.user.id && !r.ctx.access.can('students', 'archive')) {
    return { res: fail("Faqat izoh muallifi yoki arxivlash huquqi borlar o'zgartira oladi", 403) };
  }
  return { ctx: r.ctx, note };
}

/** Izoh matnini tahrirlash yoki mahkamlash. Body: { text?, pinned? } */
export async function PATCH(req: NextRequest, context: Params) {
  try {
    const found = await resolveNote(context);
    if ('res' in found) return found.res;
    const { ctx, note } = found;

    const body = await readBody(req);
    if (!body) return fail("So'rov noto'g'ri", 400);
    const data: { text?: string; pinned?: boolean } = {};
    if (body.text !== undefined) {
      const text = parseNoteText(body.text);
      if (!text.ok) return fail(text.error, 400);
      data.text = text.data;
    }
    if (body.pinned !== undefined) data.pinned = body.pinned === true;
    if (Object.keys(data).length === 0) return fail("O'zgartirish uchun maydon yuborilmadi", 400);

    const updated = await prisma.studentNote.update({
      where: { id: note.id },
      data,
      select: { id: true, authorId: true, authorName: true, text: true, pinned: true, createdAt: true, updatedAt: true },
    });
    auditStudentEvent(ctx.user, ctx.student.id, `Izoh o'zgartirildi: ${ctx.student.fullName}`, {
      noteChanged: Object.keys(data).join(','),
    });
    return NextResponse.json({ note: updated });
  } catch (error) {
    return serverError('Student note update', error);
  }
}

export async function DELETE(_req: NextRequest, context: Params) {
  try {
    const found = await resolveNote(context);
    if ('res' in found) return found.res;
    const { ctx, note } = found;
    await prisma.studentNote.delete({ where: { id: note.id } });
    auditStudentEvent(ctx.user, ctx.student.id, `Izoh o'chirildi: ${ctx.student.fullName}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError('Student note delete', error);
  }
}
