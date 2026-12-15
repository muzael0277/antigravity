import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { audit } from '@/lib/audit';
import { getCenterPlan, usageSummary } from '@/lib/plan-service';
import {
  ALLOWED_MONTHS,
  FEATURES,
  LIMIT_LABELS,
  getPlans,
  invoiceAmount,
  isAllowedMonths,
  isPaidPlan,
  plansEnabled,
} from '@/lib/plans';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

/** Markaz tarifi: amaldagi tarif, foydalanish, tariflar ro'yxati va to'lov so'rovlari */
export async function GET() {
  const { user, error } = await requireMessagesUser({ adminOnly: true });
  if (error) return error;
  const centerId = user.centerId!;
  const [plan, usage, invoices] = await Promise.all([
    getCenterPlan(centerId),
    usageSummary(centerId),
    prisma.subscriptionInvoice.findMany({
      where: { centerId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, plan: true, months: true, amount: true, status: true, createdAt: true, paidAt: true },
    }),
  ]);
  return NextResponse.json({
    enabled: plansEnabled(),
    current: { key: plan.key, name: plan.def.name, source: plan.source, until: plan.until },
    usage,
    limits: plan.def.limits,
    plans: getPlans(),
    features: FEATURES,
    limitLabels: LIMIT_LABELS,
    months: ALLOWED_MONTHS,
    invoices,
    support: process.env.PLATFORM_SUPPORT_TELEGRAM?.trim() || null,
  });
}

/** Tarifni oshirish so'rovi: to'lov kutilayotgan hisob ochiladi (pul yechilmaydi) */
export async function POST(req: NextRequest) {
  const { user, error } = await requireMessagesUser({ adminOnly: true });
  if (error) return error;
  const centerId = user.centerId!;
  if (!plansEnabled()) {
    return NextResponse.json({ error: 'Tariflar hali ishga tushirilmagan' }, { status: 409 });
  }
  const rl = await checkRateLimit(`plan-invoice:${centerId}`, 10, 60 * 60 * 1000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const body = await req.json().catch(() => ({}));
  const plan = body?.plan;
  const months = Number(body?.months);
  if (!isPaidPlan(plan)) return NextResponse.json({ error: "Tarif noto'g'ri" }, { status: 400 });
  if (!isAllowedMonths(months)) return NextResponse.json({ error: "Muddat noto'g'ri" }, { status: 400 });

  const pending = await prisma.subscriptionInvoice.count({ where: { centerId, status: 'PENDING' } });
  if (pending >= 3) {
    return NextResponse.json(
      { error: "To'lov kutilayotgan so'rovlar ko'p. Avvalgisi tasdiqlanishini kuting." },
      { status: 409 }
    );
  }

  const invoice = await prisma.subscriptionInvoice.create({
    data: {
      centerId,
      plan,
      months,
      amount: invoiceAmount(plan, months),
      status: 'PENDING',
      method: 'MANUAL',
      createdById: user.id,
    },
    select: { id: true, plan: true, months: true, amount: true, status: true, createdAt: true, paidAt: true },
  });
  audit(user, {
    section: 'settings',
    action: 'CREATE',
    entityType: 'SubscriptionInvoice',
    entityId: invoice.id,
    summary: `Tarif so'rovi: ${plan}, ${months} oy, ${invoice.amount} so'm`,
  });
  return NextResponse.json({ invoice }, { status: 201 });
}
