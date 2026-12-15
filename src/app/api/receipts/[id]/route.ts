import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { receiptForPrint } from '@/lib/receipts';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'finance', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const { id } = await params;
  const receipt = await receiptForPrint(id, user.centerId);
  if (!receipt) return NextResponse.json({ error: 'Chek topilmadi' }, { status: 404 });
  return NextResponse.json({ receipt });
}

// Chop etildi deb belgilash (necha marta chiqqani saqlanadi)
export async function POST(_req: NextRequest, { params }: Ctx) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'finance', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const { id } = await params;
  const res = await prisma.receipt.updateMany({
    where: { id, centerId: user.centerId },
    data: { printCount: { increment: 1 }, lastPrintedAt: new Date() },
  });
  if (res.count === 0) return NextResponse.json({ error: 'Chek topilmadi' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
