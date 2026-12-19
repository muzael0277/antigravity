import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { parseNoteText } from '@/lib/student-profile';
import { auditStudentEvent, fail, readBody, requireManage, requireStudent, serverError } from '@/lib/student-http';

const MAX_NOTES_PER_STUDENT = 500;

/** Izohlar ro'yxati: mahkamlanganlar birinchi, keyin yangilari. Huquq: `students view`. */
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const r = await requireStudent(context.params, [['students', 'view']]);
    if ('res' in r) return r.res;
    const { centerId, user, access, student } = r.ctx;
    const notes = await prisma.studentNote.findMany({
      where: { centerId, studentId: student.id },
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
      take: 300,
      select: { id: true, authorId: true, authorName: true, text: true, pinned: true, createdAt: true, updatedAt: true },
    });
    // `me` va `canModerate`: UI qaysi izohni tahrirlash/o'chirish tugmasini ko'rsatishini shundan biladi
    // (server baribir har bir amalda qayta tekshiradi).
    return NextResponse.json({ notes, me: user.id, canModerate: access.can('students', 'archive') });
  } catch (error) {
    return serverError('Student notes list', error);
  }
}

/** Izoh qo'shish. Body: { text, pinned? }. Huquq: `students edit`. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, student } = r.ctx;
    const denied = await requireManage(user, 'edit');
    if (denied) return denied;

    const body = await readBody(req);
    if (!body) return fail("So'rov noto'g'ri", 400);
    const text = parseNoteText(body.text);
    if (!text.ok) return fail(text.error, 400);

    const total = await prisma.studentNote.count({ where: { centerId, studentId: student.id } });
    if (total >= MAX_NOTES_PER_STUDENT) {
      return fail(`Bitta o'quvchiga ko'pi bilan ${MAX_NOTES_PER_STUDENT} ta izoh yozish mumkin`, 409);
    }
    const note = await prisma.studentNote.create({
      data: {
        centerId,
        studentId: student.id,
        authorId: user.id,
        authorName: user.fullName,
        text: text.data,
        pinned: body.pinned === true,
      },
      select: { id: true, authorId: true, authorName: true, text: true, pinned: true, createdAt: true, updatedAt: true },
    });
    auditStudentEvent(user, student.id, `Izoh qo'shildi: ${student.fullName}`, { noteCount: total + 1 });
    return NextResponse.json({ note }, { status: 201 });
  } catch (error) {
    return serverError('Student note create', error);
  }
}
