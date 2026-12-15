import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { ensureReceipt, receiptForPrint } from '@/lib/receipts';
import type { ReceiptSnapshot } from '@/lib/receipt-core';

// Cheklar tarixi: raqam yoki o'quvchi ismi bo'yicha qidirish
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
    include: { payment: { select: { refundedAmount: true } } },
  });

  return NextResponse.json({
    receipts: rows.map((r) => {
      const d = r.data as unknown as ReceiptSnapshot;
      return {
        id: r.id,
        number: r.number,
        studentName: d.studentName,
        amount: d.amount,
        method: d.method,
        forMonth: d.forMonth,
        paidAt: d.paidAt,
        cashierName: d.cashierName ?? null,
        printCount: r.printCount,
        refundedAmount: r.payment?.refundedAmount ?? 0,
        paymentDeleted: !r.paymentId,
      };
    }),
  });
}

// To'lov uchun chek (yo'q bo'lsa yaratiladi): eski to'lovlarni ham chop etish mumkin
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'finance', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const paymentId = String(body?.paymentId || '');
  if (!paymentId) return NextResponse.json({ error: "To'lov ko'rsatilmagan" }, { status: 400 });

  const receipt = await ensureReceipt(paymentId, user.centerId, { id: user.id, fullName: user.fullName });
  if (!receipt) return NextResponse.json({ error: "To'lov topilmadi" }, { status: 404 });
  return NextResponse.json({ receipt: await receiptForPrint(receipt.id, user.centerId) });
}
