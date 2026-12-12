import { NextRequest, NextResponse } from 'next/server';
import type { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { saveCenterUpload } from '@/lib/uploads';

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
  if (!hasPermission(user.role, 'chat:use')) {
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
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: {
        sender: { select: { id: true, fullName: true, role: true } },
      },
    }),
  ]);

  return NextResponse.json({
    currentUserId: user.id,
    staff,
    messages,
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!hasPermission(user.role, 'chat:use')) {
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
