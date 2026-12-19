import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { UploadError, deleteCenterUpload, fileResponse, readCenterUpload } from '@/lib/uploads';
import { auditStudentEvent, fail, requireManage, requireStudent, serverError } from '@/lib/student-http';

type Params = { params: Promise<{ id: string; did: string }> };

/**
 * Hujjatni olish (`students view`): yuklangan fayl bo'lsa yuklab olinadi (attachment), shartnoma bo'lsa
 * saqlangan matn JSON sifatida qaytadi (chop etish uchun). Hujjat ID'si doim markaz va o'quvchi bilan tekshiriladi.
 */
export async function GET(_req: NextRequest, context: Params) {
  try {
    const r = await requireStudent(context.params, [['students', 'view']]);
    if ('res' in r) return r.res;
    const { centerId, student } = r.ctx;
    const { did } = await context.params;

    const doc = await prisma.studentDocument.findFirst({
      where: { id: did, centerId, studentId: student.id },
    });
    if (!doc) return fail('Hujjat topilmadi', 404);

    if (doc.filePath) {
      const buf = await readCenterUpload(centerId, doc.filePath);
      return fileResponse(buf, doc.fileName ?? doc.title, doc.mimeType);
    }
    return NextResponse.json(
      {
        document: {
          id: doc.id,
          kind: doc.kind,
          title: doc.title,
          number: doc.number,
          content: doc.content ?? '',
          createdByName: doc.createdByName,
          createdAt: doc.createdAt,
        },
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    if (error instanceof UploadError) return fail('Fayl topilmadi', 404);
    return serverError('Student document get', error);
  }
}

/**
 * Hujjatni o'chirish (`students edit`). Shartnoma raqamli rasmiy hujjat: uni o'chirish uchun qo'shimcha
 * `students archive` huquqi kerak (raqamlar ketma-ketligida bo'shliq qoladi, jurnalga yoziladi).
 */
export async function DELETE(_req: NextRequest, context: Params) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, access, student } = r.ctx;
    const denied = await requireManage(user, 'edit');
    if (denied) return denied;
    const { did } = await context.params;

    const doc = await prisma.studentDocument.findFirst({
      where: { id: did, centerId, studentId: student.id },
      select: { id: true, kind: true, title: true, number: true, filePath: true },
    });
    if (!doc) return fail('Hujjat topilmadi', 404);
    if (doc.kind === 'CONTRACT' && !access.can('students', 'archive')) {
      return fail("Shartnomani o'chirish huquqingiz yo'q", 403);
    }

    await prisma.studentDocument.delete({ where: { id: doc.id } });
    await deleteCenterUpload(centerId, doc.filePath);
    auditStudentEvent(
      user,
      student.id,
      `Hujjat o'chirildi: ${doc.number ?? doc.title} — ${student.fullName}`,
      { documentKind: doc.kind, documentDeleted: doc.number ?? doc.title }
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError('Student document delete', error);
  }
}
