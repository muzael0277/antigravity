import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { validateGamificationInput } from '@/lib/gamify-core';
import { getConfig } from '@/lib/gamify-service';
import { fail, guarded, requireGamify } from '@/lib/gamify-http';

export async function GET() {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    return NextResponse.json({ config: await getConfig(a.g.centerId), canEdit: a.g.manage });
  });
}

/** Ball → tanga almashtirish kursi (faqat rahbar). Mavjud balanslar o'zgarmaydi; yangi almashtirishlar yangi kurs bo'yicha. */
export async function PUT(req: NextRequest) {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    if (!a.g.manage) return fail("Huquq yo'q", 403);
    const v = validateGamificationInput(await req.json().catch(() => null));
    if (!v.ok) return fail(v.error, 400);
    await prisma.center.update({ where: { id: a.g.centerId }, data: { gamification: v.value as never } });
    audit(a.g.user, { section: 'kpi', action: 'UPDATE', entityType: 'Center', entityId: a.g.centerId, summary: `Ball→tanga kursi: ${v.value.pointsPerCoin}:1` });
    return NextResponse.json({ config: v.value });
  });
}
