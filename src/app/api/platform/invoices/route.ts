import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { effectivePlan, getPlan } from '@/lib/plans';

/** Platforma egasi: markazlar tariflari va to'lov so'rovlari */
export async function GET() {
  const { error } = await requirePlatformAdmin();
  if (error) return error;
  const [invoices, centers] = await Promise.all([
    prisma.subscriptionInvoice.findMany({
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 200,
      select: {
        id: true,
        plan: true,
        months: true,
        amount: true,
        status: true,
        note: true,
        createdAt: true,
        paidAt: true,
        center: { select: { id: true, name: true, phone: true } },
      },
    }),
    prisma.center.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: { id: true, name: true, phone: true, plan: true, planExpiresAt: true, trialEndsAt: true, createdAt: true },
    }),
  ]);
  return NextResponse.json({
    invoices,
    centers: centers.map((c) => {
      const eff = effectivePlan(c);
      return { id: c.id, name: c.name, phone: c.phone, createdAt: c.createdAt, plan: getPlan(eff.key).name, source: eff.source, until: eff.until };
    }),
  });
}
