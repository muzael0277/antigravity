import { NextRequest, NextResponse } from 'next/server';
import type { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { deleteCenterUpload, saveCenterUpload } from '@/lib/uploads';

const STAFF_ROLES: Role[] = [
  'ADMIN',
  'MANAGER',
  'RECEPTION',
  'MARKETER',
  'ACCOUNTANT',
  'TEACHER',
];

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!(await can(user, 'chat', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const peerId = searchParams.get('peerId') || '';
  const centerId = user.centerId;

  const [staff, messages] = await Promise.all([
    prisma.user.findMany({
      where: {
        centerId,
        role: { in: STAFF_ROLES },
        isActive: true,
        id: { not: user.id },
      },
      orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true, role: true },
    }),
    prisma.chatMessage.findMany({
      where: peerId
        ? {
            centerId,
            OR: [
              { senderId: user.id, recipientId: peerId },
              { senderId: peerId, recipientId: user.id },
            ],
          }
        : { centerId, recipientId: null },
      // Oxirgi 100 ta xabar (pastda eskidan yangiga tartiblanadi)
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        sender: { select: { id: true, fullName: true, role: true } },
      },
    }),
  ]);

  return NextResponse.json({
    currentUserId: user.id,
    staff,
    messages: messages.reverse(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'chat', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const formData = await req.formData();
    const recipientIdRaw = String(formData.get('recipientId') || '').trim();
    const recipientId = recipientIdRaw || null;
    const bodyText = String(formData.get('body') || '').trim().slice(0, 5000) || null;
    const file = formData.get('file');

    if (
      recipientId &&
      !(await prisma.user.findFirst({
        where: { id: recipientId, centerId: user.centerId, role: { in: STAFF_ROLES }, isActive: true },
        select: { id: true },
      }))
    ) {
      return NextResponse.json({ error: 'Qabul qiluvchi topilmadi' }, { status: 400 });
    }

    // Tasodifiy ikki marta yuborishning oldini olish (10 soniya ichida aynan shu matn)
    if (bodyText && !(file instanceof File && file.size > 0)) {
      const recent = await prisma.chatMessage.findFirst({
        where: {
          centerId: user.centerId,
          senderId: user.id,
          recipientId,
          body: bodyText,
          createdAt: { gte: new Date(Date.now() - 10_000) },
        },
        select: { id: true },
      });
      if (recent) {
        return NextResponse.json(
          { error: 'Bu xabar hozirgina yuborildi' },
          { status: 409 }
        );
      }
    }

    let fileData: {
      fileName?: string;
      filePath?: string;
      fileSize?: number;
      mimeType?: string;
    } = {};

    if (file instanceof File && file.size > 0) {
      try {
        fileData = await saveCenterUpload(user.centerId, file);
      } catch (err) {
        if (err instanceof Error && err.message === 'FILE_TOO_LARGE') {
          return NextResponse.json(
            { error: 'Fayl hajmi 5 MB dan oshmasligi kerak' },
            { status: 400 }
          );
        }
        throw err;
      }
    }

    if (!bodyText && !fileData.fileName) {
      return NextResponse.json(
        { error: 'Xabar matni yoki fayl yuboring' },
        { status: 400 }
      );
    }

    const message = await prisma.chatMessage.create({
      data: {
        centerId: user.centerId,
        senderId: user.id,
        recipientId,
        body: bodyText,
        ...fileData,
      },
      include: {
        sender: { select: { id: true, fullName: true, role: true } },
      },
    });

    return NextResponse.json({ message }, { status: 201 });
  } catch (error) {
    console.error('Chat POST error:', error);
    return NextResponse.json(
      { error: 'Xabar yuborishda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}

/** O'z xabarini tahrirlash */
export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'chat', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const { id, body } = await req.json();
    const bodyText = String(body || '').trim().slice(0, 5000);
    const msg = await prisma.chatMessage.findFirst({
      where: { id: String(id || ''), centerId: user.centerId, senderId: user.id },
      select: { id: true, fileName: true },
    });
    if (!msg) {
      return NextResponse.json({ error: 'Xabar topilmadi' }, { status: 404 });
    }
    if (!bodyText && !msg.fileName) {
      return NextResponse.json({ error: "Xabar matni bo'sh bo'lmasin" }, { status: 400 });
    }
    const message = await prisma.chatMessage.update({
      where: { id: msg.id },
      data: { body: bodyText || null, editedAt: new Date() },
      include: { sender: { select: { id: true, fullName: true, role: true } } },
    });
    return NextResponse.json({ message });
  } catch (error) {
    console.error('Chat PATCH error:', error);
    return NextResponse.json({ error: 'Xabarni tahrirlashda xatolik' }, { status: 500 });
  }
}

/** O'z xabarini (yoki rahbar istalgan xabarni) o'chirish */
export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'chat', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const id = new URL(req.url).searchParams.get('id') || '';
    const isAdmin = user.role === 'ADMIN';
    const msg = await prisma.chatMessage.findFirst({
      where: { id, centerId: user.centerId, ...(isAdmin ? {} : { senderId: user.id }) },
      select: { id: true, filePath: true },
    });
    if (!msg) {
      return NextResponse.json({ error: 'Xabar topilmadi' }, { status: 404 });
    }
    await prisma.chatMessage.delete({ where: { id: msg.id } });
    await deleteCenterUpload(user.centerId, msg.filePath);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Chat DELETE error:', error);
    return NextResponse.json({ error: "Xabarni o'chirishda xatolik" }, { status: 500 });
  }
}
