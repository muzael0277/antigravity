import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  const branches = await prisma.branch.findMany({
    where: { centerId: user.centerId },
    orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }],
    include: {
      _count: {
        select: { users: true, groups: true, rooms: true },
      },
    },
  });

  return NextResponse.json({ branches });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!hasPermission(user.role, 'branches:manage')) {
      return NextResponse.json(
        { error: "Sizda filial qo'shish huquqi yo'q" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const name = String(body.name || '').trim();
    const address = body.address ? String(body.address).trim() : null;
    const phone = body.phone ? String(body.phone).trim() : null;

    if (!name || name.length < 2) {
      return NextResponse.json(
        { error: 'Filial nomini kiriting' },
        { status: 400 }
      );
    }

    const branch = await prisma.branch.create({
      data: {
        centerId: user.centerId,
        name,
        address,
        phone,
        isMain: false,
      },
      include: {
        _count: {
          select: { users: true, groups: true, rooms: true },
        },
      },
    });

    return NextResponse.json({ branch }, { status: 201 });
  } catch (error) {
    console.error('Create branch error:', error);
    return NextResponse.json(
      { error: 'Filial yaratishda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}
