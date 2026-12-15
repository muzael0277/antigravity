import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { extendPlan, isPaidPlan } from '@/lib/plans';
import { logPlatform } from '@/lib/platform-service';

/**
 * Platforma egasi to'lovni tasdiqlaydi (PAID: tarif muddati uzaytiriladi) yoki
 * so'rovni bekor qiladi (CANCELLED). Faqat PENDING hisobga ta'sir qiladi.
 */
export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, error } = await requirePlatformAdmin();
  if (error) return error;
  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  if (action !== 'pay' && action !== 'cancel') {
    return NextResponse.json({ error: "Amal noto'g'ri" }, { status: 400 });
  }
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 300) || null : null;

  const result = await prisma.$transaction(async (tx) => {
    const invoice = await tx.subscriptionInvoice.findUnique({
      where: { id },
      select: {
        id: true,
        centerId: true,
        plan: true,
        months: true,
        amount: true,
        status: true,
        center: { select: { name: true } },
      },
    });
    if (!invoice) return { error: 'Hisob topilmadi', status: 404 } as const;
    if (invoice.status !== 'PENDING') return { error: 'Hisob allaqachon yopilgan', status: 409 } as const;
    // Parallel tasdiqlashdan himoya: faqat PENDING bo'lsa yangilanadi
    const { count } = await tx.subscriptionInvoice.updateMany({
      where: { id, status: 'PENDING' },
      data:
        action === 'pay'
          ? { status: 'PAID', paidAt: new Date(), confirmedBy: user.id, note }
          : { status: 'CANCELLED', confirmedBy: user.id, note },
    });
    if (count === 0) return { error: 'Hisob allaqachon yopilgan', status: 409 } as const;
    if (action === 'cancel') return { invoice, planExpiresAt: null } as const;
    if (!isPaidPlan(invoice.plan)) return { error: "Hisobdagi tarif noto'g'ri", status: 400 } as const;
    const center = await tx.center.findUnique({
      where: { id: invoice.centerId },
      select: { plan: true, planExpiresAt: true, trialEndsAt: true },
    });
    if (!center) return { error: 'Markaz topilmadi', status: 404 } as const;
    const planExpiresAt = extendPlan(center, invoice.plan, invoice.months);
    await tx.center.update({
      where: { id: invoice.centerId },
      data: { plan: invoice.plan, planExpiresAt },
    });
    return { invoice, planExpiresAt } as const;
  });

  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
  await logPlatform(user, {
    action: action === 'pay' ? 'INVOICE_PAID' : 'INVOICE_CANCELLED',
    centerId: result.invoice.centerId,
    centerName: result.invoice.center.name,
    summary:
      action === 'pay'
        ? `To'lov tasdiqlandi: ${result.invoice.plan}, ${result.invoice.months} oy, ${result.invoice.amount.toLocaleString('ru-RU')} so'm`
        : `Tarif so'rovi bekor qilindi (${result.invoice.plan}, ${result.invoice.months} oy)`,
  });
  return NextResponse.json({ ok: true, planExpiresAt: result.planExpiresAt });
}
