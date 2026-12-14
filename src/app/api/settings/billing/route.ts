import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { can } from '@/lib/permissions';

/** Hisob-kitob sozlamalari (kelmagan darslarni hisoblash) */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!(await can(user, 'finance', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const center = await prisma.center.findUnique({
    where: { id: user.centerId },
    select: { billAbsentLessons: true, billingStartedAt: true },
  });
  return NextResponse.json({
    billAbsentLessons: center?.billAbsentLessons ?? true,
    billingStartedAt: center?.billingStartedAt ?? null,
  });
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'settings', 'edit'))) {
      return NextResponse.json({ error: "Faqat admin o'zgartira oladi" }, { status: 403 });
    }
    const body = await req.json();
    if (typeof body.billAbsentLessons !== 'boolean') {
      return NextResponse.json({ error: "Noto'g'ri qiymat" }, { status: 400 });
    }
    const old = await prisma.center.findUnique({
      where: { id: user.centerId },
      select: { billAbsentLessons: true },
    });
    const center = await prisma.center.update({
      where: { id: user.centerId },
      data: { billAbsentLessons: body.billAbsentLessons },
      select: { billAbsentLessons: true },
    });
    audit(user, {
      section: 'settings',
      action: 'UPDATE',
      entityType: 'Center',
      entityId: user.centerId,
      summary: 'Hisob-kitob sozlamasi o\'zgartirildi',
      before: old,
      after: center,
    });
    return NextResponse.json(center);
  } catch (error) {
    console.error('Billing settings error:', error);
    return NextResponse.json({ error: 'Saqlashda xatolik' }, { status: 500 });
  }
}
