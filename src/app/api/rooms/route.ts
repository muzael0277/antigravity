import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { branchInCenter } from '@/lib/tenant';

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  if (!hasPermission(user.role, 'groups:view')) {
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

    if (!hasPermission(user.role, 'groups:manage')) {
      return NextResponse.json(
        { error: "Sizda xona qo'shish huquqi yo'q" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const name = String(body.name || '').trim();
    const capacity = Number(body.capacity || 15);
    const branchId = body.branchId ? String(body.branchId) : user.branchId;

    if (!name) {
      return NextResponse.json({ error: 'Xona nomini kiriting' }, { status: 400 });
    }

    if (!branchId || !(await branchInCenter(branchId, user.centerId))) {
      return NextResponse.json({ error: 'Filialni tanlang' }, { status: 400 });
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
