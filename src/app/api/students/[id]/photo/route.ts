import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { getCurrentUser } from '@/lib/auth';
import { getAccess } from '@/lib/permissions';
import { inlineMediaResponse } from '@/lib/exam-http';
import { UploadError, deleteCenterUpload, readCenterUpload, saveCenterUpload } from '@/lib/uploads';
import { MAX_PHOTO_BYTES, sniffImageMime } from '@/lib/student-photo';
import { photoUrl } from '@/lib/student-service';
import { fail, requireManage, requireStudent, serverError } from '@/lib/student-http';

type SessionUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
type Params = { params: Promise<{ id: string }> };

/**
 * Suratni kim ko'ra oladi: o'quvchining o'zi, unga bog'langan ota-ona yoki `students view` / `finance view`
 * huquqli xodim (shu markaz doirasida).
 */
async function canSeePhoto(user: SessionUser, centerId: string, studentId: string): Promise<boolean> {
  if (user.id === studentId) return true;
  if (user.role === 'PARENT') {
    const link = await prisma.parentStudent.findFirst({
      where: { centerId, parentId: user.id, studentId },
      select: { id: true },
    });
    return !!link;
  }
  const access = await getAccess(user);
  return access.can('students', 'view') || access.can('finance', 'view');
}

/** Suratni sahifada ko'rsatish (inline). Tur fayl mazmuniga qarab aniqlanadi, brauzer yuborgan turga ishonilmaydi. */
export async function GET(_req: NextRequest, context: Params) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return fail('Ruxsat berilmadi', 401);
    const { id } = await context.params;
    const student = await prisma.user.findFirst({
      where: { id, centerId: user.centerId, role: 'STUDENT' },
      select: { photoPath: true },
    });
    if (!student) return fail("O'quvchi topilmadi", 404);
    if (!(await canSeePhoto(user, user.centerId, id))) return fail("Bu amal uchun huquqingiz yo'q", 403);
    if (!student.photoPath) return fail("Surat yo'q", 404);

    const buf = await readCenterUpload(user.centerId, student.photoPath);
    const mime = sniffImageMime(buf);
    if (!mime) return fail('Surat yaroqsiz', 404);
    return inlineMediaResponse(buf, mime);
  } catch (error) {
    if (error instanceof UploadError) return fail('Surat topilmadi', 404);
    return serverError('Student photo get', error);
  }
}

/** Surat yuklash (multipart, maydon: `file`): JPG, PNG yoki WEBP, 2 MB gacha. Huquq: `students edit`. */
export async function POST(req: NextRequest, context: Params) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, student } = r.ctx;
    const denied = await requireManage(user, 'edit');
    if (denied) return denied;

    const form = await req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) return fail('Suratni tanlang', 400);
    if (file.size === 0) return fail("Fayl bo'sh", 400);
    if (file.size > MAX_PHOTO_BYTES) return fail('Surat hajmi 2 MB dan oshmasin', 413);
    const mime = sniffImageMime(new Uint8Array(await file.arrayBuffer()));
    if (!mime) return fail('Faqat JPG, PNG yoki WEBP rasm qabul qilinadi', 400);

    const saved = await saveCenterUpload(centerId, file);
    const oldPath = student.photoPath;
    try {
      await prisma.user.update({ where: { id: student.id }, data: { photoPath: saved.filePath } });
    } catch (error) {
      await deleteCenterUpload(centerId, saved.filePath);
      throw error;
    }
    await deleteCenterUpload(centerId, oldPath);

    audit(user, {
      section: 'students',
      action: 'UPDATE',
      entityType: 'Student',
      entityId: student.id,
      summary: `O'quvchi surati ${oldPath ? 'almashtirildi' : "qo'yildi"}: ${student.fullName}`,
      before: { photo: oldPath ? 'bor' : "yo'q" },
      after: { photo: 'bor', photoFile: saved.filePath },
    });
    return NextResponse.json({ photoUrl: photoUrl(student.id, saved.filePath) });
  } catch (error) {
    return serverError('Student photo upload', error);
  }
}

/** Suratni olib tashlash. Huquq: `students edit`. */
export async function DELETE(_req: NextRequest, context: Params) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, student } = r.ctx;
    const denied = await requireManage(user, 'edit');
    if (denied) return denied;
    if (!student.photoPath) return fail("Surat yo'q", 404);

    await prisma.user.update({ where: { id: student.id }, data: { photoPath: null } });
    await deleteCenterUpload(centerId, student.photoPath);
    audit(user, {
      section: 'students',
      action: 'UPDATE',
      entityType: 'Student',
      entityId: student.id,
      summary: `O'quvchi surati o'chirildi: ${student.fullName}`,
      before: { photo: 'bor' },
      after: { photo: "yo'q" },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError('Student photo delete', error);
  }
}
