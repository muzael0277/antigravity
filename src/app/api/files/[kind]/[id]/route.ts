import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { fileResponse, readCenterUpload, UploadError } from '@/lib/uploads';
import { AUDIO_MIMES, IMAGE_MIMES, canViewExamMedia } from '@/lib/exam-service';
import { inlineMediaResponse } from '@/lib/exam-http';

const notFound = () => NextResponse.json({ error: 'Fayl topilmadi' }, { status: 404 });
const forbidden = () => NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ kind: string; id: string }> }
) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  const centerId = user.centerId;
  const { kind, id } = await context.params;

  // Ota-onaning farzandlari (vazifa / javob fayllari uchun)
  const childIds = async () =>
    user.role === 'PARENT'
      ? (
          await prisma.parentStudent.findMany({
            where: { centerId, parentId: user.id },
            select: { studentId: true },
          })
        ).map((l) => l.studentId)
      : [];

  try {
    if (kind === 'order') {
      if (!hasPermission(user.role, 'orders:view')) return forbidden();
      const order = await prisma.directorOrder.findFirst({
        where: hasPermission(user.role, 'orders:manage')
          ? { id, centerId }
          : {
              id,
              centerId,
              OR: [
                { targetRole: null, targetUserId: null },
                { targetRole: user.role },
                { targetUserId: user.id },
              ],
            },
        select: { attachmentName: true, attachmentPath: true },
      });
      if (!order?.attachmentPath) return notFound();
      const buf = await readCenterUpload(centerId, order.attachmentPath);
      return fileResponse(buf, order.attachmentName || 'buyruq');
    }

    if (kind === 'chat') {
      if (!hasPermission(user.role, 'chat:use')) return forbidden();
      const msg = await prisma.chatMessage.findFirst({
        where: { id, centerId },
        select: {
          senderId: true,
          recipientId: true,
          fileName: true,
          filePath: true,
          mimeType: true,
        },
      });
      if (!msg?.filePath) return notFound();
      if (msg.recipientId && msg.senderId !== user.id && msg.recipientId !== user.id) {
        return forbidden();
      }
      const buf = await readCenterUpload(centerId, msg.filePath);
      return fileResponse(buf, msg.fileName || 'fayl', msg.mimeType);
    }

    if (kind === 'assignment') {
      if (!hasPermission(user.role, 'assignments:view')) return forbidden();
      const a = await prisma.assignment.findFirst({
        where: { id, centerId },
        select: {
          attachmentName: true,
          attachmentPath: true,
          attachmentMime: true,
          group: { select: { teacherId: true, students: { select: { studentId: true } } } },
        },
      });
      if (!a?.attachmentPath) return notFound();
      const enrolled = new Set(a.group.students.map((s) => s.studentId));
      let allowed = false;
      if (user.role === 'TEACHER') allowed = a.group.teacherId === user.id;
      else if (user.role === 'STUDENT') allowed = enrolled.has(user.id);
      else if (user.role === 'PARENT') allowed = (await childIds()).some((c) => enrolled.has(c));
      else allowed = hasPermission(user.role, 'assignments:manage');
      if (!allowed) return forbidden();
      const buf = await readCenterUpload(centerId, a.attachmentPath);
      return fileResponse(buf, a.attachmentName || 'vazifa', a.attachmentMime);
    }

    if (kind === 'submission') {
      const s = await prisma.assignmentSubmission.findFirst({
        where: { id, centerId },
        select: {
          studentId: true,
          fileName: true,
          filePath: true,
          mimeType: true,
          assignment: { select: { group: { select: { teacherId: true } } } },
        },
      });
      if (!s?.filePath) return notFound();
      let allowed = false;
      if (user.role === 'STUDENT') allowed = s.studentId === user.id;
      else if (user.role === 'PARENT') allowed = (await childIds()).includes(s.studentId);
      else if (user.role === 'TEACHER') allowed = s.assignment.group.teacherId === user.id;
      else allowed = hasPermission(user.role, 'assignments:manage');
      if (!allowed) return forbidden();
      const buf = await readCenterUpload(centerId, s.filePath);
      return fileResponse(buf, s.fileName || 'javob', s.mimeType);
    }

    // Onlayn test: savol rasmi va Listening bo'limi audiosi (sahifada ko'rsatiladi)
    if (kind === 'quiz-image' || kind === 'quiz-audio') {
      const examUser = { id: user.id, role: user.role, centerId };
      const media =
        kind === 'quiz-image'
          ? await prisma.quizQuestion
              .findFirst({
                where: { id, centerId },
                select: { imagePath: true, imageMime: true, assignment: { select: { id: true, groupId: true } } },
              })
              .then((q) => q && { path: q.imagePath, mime: q.imageMime, assignment: q.assignment })
          : await prisma.quizSection
              .findFirst({
                where: { id, centerId },
                select: { audioPath: true, audioMime: true, assignment: { select: { id: true, groupId: true } } },
              })
              .then((x) => x && { path: x.audioPath, mime: x.audioMime, assignment: x.assignment });
      if (!media?.path) return notFound();
      if (!(await canViewExamMedia(examUser, media.assignment.id, media.assignment.groupId))) return forbidden();
      const allowedMimes = kind === 'quiz-image' ? IMAGE_MIMES : AUDIO_MIMES;
      const mime = media.mime && allowedMimes.includes(media.mime) ? media.mime : 'application/octet-stream';
      const buf = await readCenterUpload(centerId, media.path);
      return inlineMediaResponse(buf, mime);
    }

    return NextResponse.json({ error: "Noto'g'ri tur" }, { status: 400 });
  } catch (err) {
    if (err instanceof UploadError) return notFound();
    console.error('File download error:', err);
    return NextResponse.json({ error: 'Faylni olishda xatolik' }, { status: 500 });
  }
}
