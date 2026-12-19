import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { can } from '@/lib/permissions';
import { parsePolicyInput, readPolicy } from '@/lib/billing-cycles';

/**
 * Hisob-kitob sozlamalari: kelmagan darslarni hisoblash (`billAbsentLessons`) va hisoblash siyosati
 * (`policy`: birinchi davr, bayram kunlari, uzrli kelmaslik, imtiyozli kunlar).
 */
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
    select: { billAbsentLessons: true, billingStartedAt: true, billingPolicy: true },
  });
  return NextResponse.json({
    billAbsentLessons: center?.billAbsentLessons ?? true,
    billingStartedAt: center?.billingStartedAt ?? null,
    policy: readPolicy(center?.billingPolicy),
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
    const body = (await req.json()) as Record<string, unknown>;
    const policyKeys = ['firstPeriod', 'holidayRule', 'excusedBilled', 'graceDays'];
    const hasPolicy = policyKeys.some((k) => body[k] !== undefined);
    const hasAbsent = body.billAbsentLessons !== undefined;
    if (!hasPolicy && !hasAbsent) {
      return NextResponse.json({ error: "O'zgartiriladigan qiymat yo'q" }, { status: 400 });
    }
    if (hasAbsent && typeof body.billAbsentLessons !== 'boolean') {
      return NextResponse.json({ error: "Noto'g'ri qiymat" }, { status: 400 });
    }
    const old = await prisma.center.findUnique({
      where: { id: user.centerId },
      select: { billAbsentLessons: true, billingPolicy: true },
    });
    const data: Prisma.CenterUpdateInput = {};
    if (hasAbsent) data.billAbsentLessons = body.billAbsentLessons as boolean;
    let policy = readPolicy(old?.billingPolicy);
    if (hasPolicy) {
      const parsed = parsePolicyInput(body, policy);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      policy = parsed.data;
      data.billingPolicy = policy as unknown as Prisma.InputJsonValue;
    }
    const center = await prisma.center.update({
      where: { id: user.centerId },
      data,
      select: { billAbsentLessons: true },
    });
    audit(user, {
      section: 'settings',
      action: 'UPDATE',
      entityType: 'Center',
      entityId: user.centerId,
      summary: "Hisob-kitob sozlamasi o'zgartirildi",
      before: { billAbsentLessons: old?.billAbsentLessons, policy: readPolicy(old?.billingPolicy) },
      after: { billAbsentLessons: center.billAbsentLessons, policy },
    });
    return NextResponse.json({ billAbsentLessons: center.billAbsentLessons, policy });
  } catch (error) {
    console.error('Billing settings error:', error);
    return NextResponse.json({ error: 'Saqlashda xatolik' }, { status: 500 });
  }
}
