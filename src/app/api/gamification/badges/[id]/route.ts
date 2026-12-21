import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { parseBadgeInput } from '@/lib/gamify-core';
import { fail, guarded, requireGamify } from '@/lib/gamify-http';

/** Nishonni tahrirlash yoki faolsizlantirish (berilgan nishonlar saqlanadi) */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    if (!a.g.manage) return fail("Huquq yo'q", 403);
    const def = await prisma.badgeDef.findFirst({ where: { id, centerId: a.g.centerId } });
    if (!def) return fail('Nishon topilmadi', 404);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const data: Record<string, unknown> = {};
    if (typeof body.isActive === 'boolean') data.isActive = body.isActive;
    if (body.name !== undefined || body.metric !== undefined || body.threshold !== undefined || body.icon !== undefined || body.description !== undefined) {
      const p = parseBadgeInput({ name: def.name, description: def.description, icon: def.icon, metric: def.metric, threshold: def.threshold, ...body });
      if (!p.ok) return fail(p.error, 400);
      Object.assign(data, p.value);
    }
    if (Object.keys(data).length === 0) return fail("O'zgarish yo'q", 400);
    await prisma.badgeDef.update({ where: { id }, data });
    return NextResponse.json({ ok: true });
  });
}
