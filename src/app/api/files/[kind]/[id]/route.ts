import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { readCenterUpload } from '@/lib/uploads';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ kind: string; id: string }> }
) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  const { kind, id } = await context.params;

  if (kind === 'order') {
    const order = await prisma.directorOrder.findFirst({
      where: { id, centerId: user.centerId },
      select: {
        attachmentName: true,
        attachmentPath: true,
      },
    });
    if (!order || !order.attachmentPath) {
      return NextResponse.json({ error: 'Fayl topilmadi' }, { status: 404 });
    }
    const buf = await readCenterUpload(order.attachmentPath);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(
          order.attachmentName || 'buyruq'
        )}"`,
      },
    });
  }

  if (kind === 'chat') {
    const msg = await prisma.chatMessage.findFirst({
      where: { id, centerId: user.centerId },
      select: {
        senderId: true,
        recipientId: true,
        fileName: true,
        filePath: true,
        mimeType: true,
      },
    });
    if (!msg || !msg.filePath) {
      return NextResponse.json({ error: 'Fayl topilmadi' }, { status: 404 });
    }
    if (
      msg.recipientId &&
      msg.senderId !== user.id &&
      msg.recipientId !== user.id
    ) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const buf = await readCenterUpload(msg.filePath);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': msg.mimeType || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(
          msg.fileName || 'fayl'
        )}"`,
      },
    });
  }

  if (kind === 'assignment') {
    const a = await prisma.assignment.findFirst({
      where: { id, centerId: user.centerId },
      select: {
        attachmentName: true,
        attachmentPath: true,
        attachmentMime: true,
      },
    });
    if (!a || !a.attachmentPath) {
      return NextResponse.json({ error: 'Fayl topilmadi' }, { status: 404 });
    }
    const buf = await readCenterUpload(a.attachmentPath);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': a.attachmentMime || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(
          a.attachmentName || 'vazifa'
        )}"`,
      },
    });
  }

  if (kind === 'submission') {
    const s = await prisma.assignmentSubmission.findFirst({
      where: { id, centerId: user.centerId },
      select: {
        studentId: true,
        fileName: true,
        filePath: true,
        mimeType: true,
      },
    });
    if (!s || !s.filePath) {
      return NextResponse.json({ error: 'Fayl topilmadi' }, { status: 404 });
    }
    if (user.role === 'STUDENT' && s.studentId !== user.id) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const buf = await readCenterUpload(s.filePath);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': s.mimeType || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(
          s.fileName || 'javob'
        )}"`,
      },
    });
  }

  return NextResponse.json({ error: "Noto'g'ri tur" }, { status: 400 });
}
