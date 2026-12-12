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

  const courses = await prisma.course.findMany({
    where: { centerId: user.centerId },
    orderBy: { createdAt: 'desc' },
    include: {
      branch: { select: { id: true, name: true } },
      _count: { select: { groups: true } },
    },
  });

  return NextResponse.json({ courses });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!hasPermission(user.role, 'groups:manage')) {
      return NextResponse.json(
        { error: "Sizda kurs yaratish huquqi yo'q" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const name = String(body.name || '').trim();
    const description = body.description ? String(body.description).trim() : null;
    const monthlyFee = Number(body.monthlyFee || 0);
    const durationMonths = Number(body.durationMonths || 3);
    const branchId = body.branchId ? String(body.branchId) : user.branchId;

    if (!name || name.length < 2) {
      return NextResponse.json({ error: 'Kurs nomini kiriting' }, { status: 400 });
    }

    if (monthlyFee < 0) {
      return NextResponse.json({ error: "Narx manfiy bo'lishi mumkin emas" }, { status: 400 });
    }

    if (branchId && !(await branchInCenter(branchId, user.centerId))) {
      return NextResponse.json({ error: 'Tanlangan filial topilmadi' }, { status: 400 });
    }

    const course = await prisma.course.create({
      data: {
        centerId: user.centerId,
        branchId: branchId || null,
        name,
        description,
        monthlyFee,
        durationMonths: durationMonths > 0 ? durationMonths : 3,
      },
      include: {
        branch: { select: { id: true, name: true } },
        _count: { select: { groups: true } },
      },
    });

    return NextResponse.json({ course }, { status: 201 });
  } catch (error) {
    console.error('Create course error:', error);
    return NextResponse.json(
      { error: 'Kurs yaratishda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}
