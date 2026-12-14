import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { branchInCenter } from '@/lib/tenant';

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  // Ro'yxat guruh formalari uchun ham kerak: kurs yoki guruh ko'rish huquqi yetarli
  if (!(await can(user, 'courses', 'view')) && !(await can(user, 'groups', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const rooms = await prisma.room.findMany({
    where: { centerId: user.centerId },
    orderBy: { name: 'asc' },
    include: {
      branch: { select: { id: true, name: true } },
    },
  });

  return NextResponse.json({ rooms });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!(await can(user, 'courses', 'create'))) {
      return NextResponse.json(
        { error: "Sizda xona qo'shish huquqi yo'q" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const name = String(body.name || '').trim();
    const capacity = Math.min(1000, Math.round(Number(body.capacity || 15)) || 15);
    const branchId = body.branchId ? String(body.branchId) : user.branchId;

    if (!name) {
      return NextResponse.json({ error: 'Xona nomini kiriting' }, { status: 400 });
    }

    if (!branchId || !(await branchInCenter(branchId, user.centerId))) {
      return NextResponse.json({ error: 'Filialni tanlang' }, { status: 400 });
    }

    const sameRoom = await prisma.room.findFirst({
      where: { centerId: user.centerId, branchId, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (sameRoom) {
      return NextResponse.json({ error: `Bu filialda "${name}" xonasi allaqachon mavjud` }, { status: 409 });
    }

    const room = await prisma.room.create({
      data: {
        centerId: user.centerId,
        branchId,
        name,
        capacity: capacity > 0 ? capacity : 15,
      },
      include: {
        branch: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ room }, { status: 201 });
  } catch (error) {
    console.error('Create room error:', error);
    return NextResponse.json(
      { error: "Xona qo'shishda xatolik yuz berdi" },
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
    if (!(await can(user, 'courses', 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();
    const id = String(body.id || '');
    const name = String(body.name || '').trim();
    const capacity = Math.min(1000, Math.round(Number(body.capacity || 15)) || 15);
    if (!name) {
      return NextResponse.json({ error: 'Xona nomini kiriting' }, { status: 400 });
    }

    const current = await prisma.room.findFirst({
      where: { id, centerId: user.centerId },
      select: { branchId: true },
    });
    if (!current) {
      return NextResponse.json({ error: 'Xona topilmadi' }, { status: 404 });
    }
    const sameRoom = await prisma.room.findFirst({
      where: {
        centerId: user.centerId,
        branchId: current.branchId,
        id: { not: id },
        name: { equals: name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (sameRoom) {
      return NextResponse.json({ error: `Bu filialda "${name}" xonasi allaqachon mavjud` }, { status: 409 });
    }

    const { count } = await prisma.room.updateMany({
      where: { id, centerId: user.centerId },
      data: { name: name.slice(0, 80), capacity: capacity > 0 ? capacity : 15 },
    });
    if (count === 0) {
      return NextResponse.json({ error: 'Xona topilmadi' }, { status: 404 });
    }

    const room = await prisma.room.findUnique({
      where: { id },
      include: { branch: { select: { id: true, name: true } } },
    });
    return NextResponse.json({ room });
  } catch (error) {
    console.error('Update room error:', error);
    return NextResponse.json({ error: 'Xonani yangilashda xatolik' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'courses', 'archive'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const id = new URL(req.url).searchParams.get('id') || '';
    // Guruhlardagi xona maydoni avtomatik bo'shatiladi (onDelete: SetNull)
    const { count } = await prisma.room.deleteMany({ where: { id, centerId: user.centerId } });
    if (count === 0) {
      return NextResponse.json({ error: 'Xona topilmadi' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Delete room error:', error);
    return NextResponse.json({ error: "Xonani o'chirishda xatolik" }, { status: 500 });
  }
}
