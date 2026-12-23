import { NextRequest, NextResponse, after } from 'next/server';
import { notifyOrder } from '@/lib/notify';
import type { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { deleteCenterUpload, saveCenterUpload } from '@/lib/uploads';
import { userInCenter } from '@/lib/tenant';

const STAFF_ROLES: Role[] = [
  'ADMIN',
  'MANAGER',
  'RECEPTION',
  'MARKETER',
  'ACCOUNTANT',
  'TEACHER',
];

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!(await can(user, 'orders', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const canManage = await can(user, 'orders', 'edit');
  const centerId = user.centerId;

  const [orders, staff] = await Promise.all([
    prisma.directorOrder.findMany({
      where: canManage
        ? { centerId }
        : {
            centerId,
            OR: [
              { targetRole: null, targetUserId: null },
              { targetRole: user.role },
              { targetUserId: user.id },
            ],
          },
      orderBy: { createdAt: 'desc' },
      include: {
        createdBy: { select: { id: true, fullName: true, role: true } },
        targetUser: { select: { id: true, fullName: true, role: true } },
        acks: {
          include: {
            user: { select: { id: true, fullName: true, role: true } },
          },
        },
      },
    }),
    canManage
      ? prisma.user.findMany({
          where: { centerId, role: { in: STAFF_ROLES }, isActive: true },
          orderBy: { fullName: 'asc' },
          select: { id: true, fullName: true, role: true },
        })
      : Promise.resolve([]),
  ]);

  return NextResponse.json({
    canManage,
    currentUserId: user.id,
    staff,
    orders: orders.map((o) => ({
      ...o,
      isAcknowledged: o.acks.some((a) => a.userId === user.id),
    })),
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'orders', 'create'))) {
      return NextResponse.json(
        { error: "Sizda buyruq chiqarish huquqi yo'q" },
        { status: 403 }
      );
    }

    const formData = await req.formData();
    const title = String(formData.get('title') || '').trim();
    const bodyText = String(formData.get('body') || '').trim();
    const rawRole = String(formData.get('targetRole') || '').trim();
    const rawUserId = String(formData.get('targetUserId') || '').trim();
    const file = formData.get('file');

    if (!title || !bodyText) {
      return NextResponse.json(
        { error: 'Buyruq sarlavhasi va matnini kiriting' },
        { status: 400 }
      );
    }

    const targetRole = STAFF_ROLES.includes(rawRole as Role)
      ? (rawRole as Role)
      : null;
    const targetUserId = rawUserId || null;

    if (targetUserId && !(await userInCenter(targetUserId, user.centerId))) {
      return NextResponse.json({ error: 'Xodim topilmadi' }, { status: 400 });
    }

    const sameOrder = await prisma.directorOrder.findFirst({
      where: {
        centerId: user.centerId,
        title: { equals: title, mode: 'insensitive' },
        body: bodyText,
      },
      select: { id: true },
    });
    if (sameOrder) {
      return NextResponse.json(
        { error: 'Aynan shu sarlavha va matnli buyruq allaqachon chiqarilgan' },
        { status: 409 }
      );
    }

    let attachment: {
      attachmentName?: string;
      attachmentPath?: string;
      attachmentSize?: number;
    } = {};

    if (file instanceof File && file.size > 0) {
      try {
        const saved = await saveCenterUpload(user.centerId, file);
        attachment = {
          attachmentName: saved.fileName,
          attachmentPath: saved.filePath,
          attachmentSize: saved.fileSize,
        };
      } catch (err) {
        if (err instanceof Error && err.message === 'FILE_TOO_LARGE') {
          return NextResponse.json(
            { error: 'Biriktirma fayl hajmi 5 MB dan oshmasligi kerak' },
            { status: 400 }
          );
        }
        throw err;
      }
    }

    const order = await prisma.directorOrder.create({
      data: {
        centerId: user.centerId,
        createdById: user.id,
        title,
        body: bodyText,
        targetRole: targetUserId ? null : targetRole,
        targetUserId,
        ...attachment,
      },
      include: {
        createdBy: { select: { id: true, fullName: true, role: true } },
        targetUser: { select: { id: true, fullName: true, role: true } },
        acks: {
          include: {
            user: { select: { id: true, fullName: true, role: true } },
          },
        },
      },
    });

    after(() =>
      notifyOrder({
        centerId: order.centerId,
        createdById: order.createdById,
        title: order.title,
        body: order.body,
        targetRole: order.targetRole,
        targetUserId: order.targetUserId,
        attachmentName: order.attachmentName,
        attachmentPath: order.attachmentPath,
      })
    );

    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    console.error('Orders POST error:', error);
    return NextResponse.json(
      { error: 'Buyruq yaratishda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'orders', 'view'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const payload = await req.json();
    const { orderId } = payload;

    // Buyruq matnini tahrirlash (faqat buyruq chiqarish huquqi borlar)
    if (payload.action === 'edit') {
      if (!(await can(user, 'orders', 'edit'))) {
        return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
      }
      const title = String(payload.title || '').trim().slice(0, 200);
      const bodyText = String(payload.body || '').trim().slice(0, 10000);
      if (!title || !bodyText) {
        return NextResponse.json(
          { error: 'Buyruq sarlavhasi va matnini kiriting' },
          { status: 400 }
        );
      }
      const rawRole = String(payload.targetRole || '').trim();
      const targetRole = STAFF_ROLES.includes(rawRole as Role) ? (rawRole as Role) : null;
      const targetUserId = payload.targetUserId ? String(payload.targetUserId) : null;
      if (targetUserId && !(await userInCenter(targetUserId, user.centerId))) {
        return NextResponse.json({ error: 'Xodim topilmadi' }, { status: 400 });
      }
      const existing = await prisma.directorOrder.findFirst({
        where: { id: String(orderId || ''), centerId: user.centerId },
        select: { id: true },
      });
      if (!existing) {
        return NextResponse.json({ error: 'Buyruq topilmadi' }, { status: 404 });
      }
      const sameOrder = await prisma.directorOrder.findFirst({
        where: {
          centerId: user.centerId,
          id: { not: existing.id },
          title: { equals: title, mode: 'insensitive' },
          body: bodyText,
        },
        select: { id: true },
      });
      if (sameOrder) {
        return NextResponse.json(
          { error: 'Aynan shu sarlavha va matnli boshqa buyruq mavjud' },
          { status: 409 }
        );
      }
      const updated = await prisma.directorOrder.update({
        where: { id: existing.id },
        data: { title, body: bodyText, targetRole, targetUserId },
      });
      return NextResponse.json({ order: updated });
    }

    if (!orderId) {
      return NextResponse.json({ error: 'orderId kerak' }, { status: 400 });
    }

    const order = await prisma.directorOrder.findFirst({
      where: { id: String(orderId), centerId: user.centerId },
      select: { id: true },
    });
    if (!order) {
      return NextResponse.json({ error: 'Buyruq topilmadi' }, { status: 404 });
    }

    await prisma.orderAck.upsert({
      where: { orderId_userId: { orderId: order.id, userId: user.id } },
      update: {},
      create: {
        centerId: user.centerId,
        orderId: order.id,
        userId: user.id,
      },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Orders PATCH error:', error);
    return NextResponse.json(
      { error: 'Tasdiqlashda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'orders', 'archive'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const id = new URL(req.url).searchParams.get('id') || '';
    const order = await prisma.directorOrder.findFirst({
      where: { id, centerId: user.centerId },
      select: { id: true, attachmentPath: true },
    });
    if (!order) {
      return NextResponse.json({ error: 'Buyruq topilmadi' }, { status: 404 });
    }
    await prisma.directorOrder.delete({ where: { id: order.id } });
    await deleteCenterUpload(user.centerId, order.attachmentPath);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Orders DELETE error:', error);
    return NextResponse.json({ error: "Buyruqni o'chirishda xatolik" }, { status: 500 });
  }
}
