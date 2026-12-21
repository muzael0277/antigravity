import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { REDEMPTION_STATUSES } from '@/lib/gamify-core';
import { requestRedemption } from '@/lib/gamify-service';
import { fail, guarded, requireGamify, staffOnly } from '@/lib/gamify-http';

/** Ro'yxat: o'quvchi — o'zinikini; rahbar — hammasi (?status=); boshqa xodim — yopiq. */
export async function GET(req: NextRequest) {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const { g } = a;
    if (g.isParent || (staffOnly(g) && !g.manage)) return fail("Huquq yo'q", 403);
    const status = new URL(req.url).searchParams.get('status');
    const rows = await prisma.rewardRedemption.findMany({
      where: { centerId: g.centerId, ...(g.isStudent ? { studentId: g.user.id } : {}), ...(status && (REDEMPTION_STATUSES as readonly string[]).includes(status) ? { status } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { item: { select: { name: true } }, student: { select: { fullName: true, studentCode: true } } },
    });
    return NextResponse.json({
      redemptions: rows.map((r) => ({ id: r.id, itemName: r.item.name, coinPrice: r.coinPrice, status: r.status, note: r.note, createdAt: r.createdAt, deliveredAt: r.deliveredAt, studentName: g.manage ? r.student.fullName : undefined, studentCode: g.manage ? r.student.studentCode : undefined })),
    });
  });
}

/** O'quvchi sovg'a so'raydi (tanga darhol ushlab qolinadi) */
export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    if (!a.g.isStudent) return fail("Faqat o'quvchi so'rov yubora oladi", 403);
    const body = (await req.json().catch(() => null)) as { itemId?: unknown; note?: unknown } | null;
    if (typeof body?.itemId !== 'string' || !body.itemId) return fail("Sovg'ani tanlang", 400);
    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 200) : null;
    const r = await requestRedemption(a.g.centerId, a.g.user.id, body.itemId, note);
    return NextResponse.json(r, { status: 201 });
  });
}
