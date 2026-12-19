import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { ensureReceipt, ensureRefundReceipt, receiptForPrint } from '@/lib/receipts';
import type { ReceiptSnapshot } from '@/lib/receipt-core';
import { methodsDisplay } from '@/lib/payment-methods';

// Cheklar tarixi: raqam yoki o'quvchi ismi bo'yicha qidirish (to'lov va qaytarish cheklari birga)
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'finance', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 80);
  const asNumber = /^\d{1,9}$/.test(q) ? Number(q) : null;

  const rows = await prisma.receipt.findMany({
    where: {
      centerId: user.centerId,
      ...(q
        ? {
            OR: [
              ...(asNumber !== null ? [{ number: asNumber }] : []),
              { data: { path: ['studentName'], string_contains: q } },
            ],
          }
        : {}),
    },
    orderBy: { number: 'desc' },
    take: 100,
    include: { payment: { select: { batchId: true, refundedAmount: true, voidedAt: true } } },
  });

  // Bo'lingan to'lovda qaytarilgan summa hamma qatorlar bo'yicha
  const batchIds = [...new Set(rows.map((r) => r.payment?.batchId).filter((b): b is string => !!b))];
  const batchRefunds = batchIds.length
    ? await prisma.payment.groupBy({
        by: ['batchId'],
        where: { centerId: user.centerId, batchId: { in: batchIds } },
        _sum: { refundedAmount: true },
      })
    : [];
  const refundedByBatch = new Map(batchRefunds.map((b) => [b.batchId, b._sum.refundedAmount ?? 0]));

  return NextResponse.json({
    receipts: rows.map((r) => {
      const d = r.data as unknown as ReceiptSnapshot;
      return {
        id: r.id,
        number: r.number,
        kind: d.kind === 'REFUND' ? 'REFUND' : 'PAYMENT',
        studentName: d.studentName,
        amount: d.amount,
        method: d.method,
        methods: methodsDisplay(
          d.lines && d.lines.length > 0 ? d.lines : [{ method: d.method, methodLabel: d.methodLabel }]
        ),
        forMonth: d.forMonth,
        paidAt: d.paidAt,
        cashierName: d.cashierName ?? null,
        printCount: r.printCount,
        refundedAmount: r.payment?.batchId
          ? (refundedByBatch.get(r.payment.batchId) ?? 0)
          : (r.payment?.refundedAmount ?? 0),
        paymentDeleted: !r.paymentId && !r.refundId,
        voided: !!r.payment?.voidedAt,
      };
    }),
  });
}

// To'lov (paymentId) yoki qaytarish (refundId) uchun chek: yo'q bo'lsa yaratiladi, eski yozuvlarni ham chop etish mumkin
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'finance', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const paymentId = String(body?.paymentId || '');
  const refundId = String(body?.refundId || '');
  if (!paymentId && !refundId) return NextResponse.json({ error: "To'lov ko'rsatilmagan" }, { status: 400 });

  const cashier = { id: user.id, fullName: user.fullName };
  const receipt = refundId
    ? await ensureRefundReceipt(refundId, user.centerId, cashier)
    : await ensureReceipt(paymentId, user.centerId, cashier);
  if (!receipt) {
    return NextResponse.json({ error: refundId ? 'Qaytarish topilmadi' : "To'lov topilmadi" }, { status: 404 });
  }
  return NextResponse.json({ receipt: await receiptForPrint(receipt.id, user.centerId) });
}
