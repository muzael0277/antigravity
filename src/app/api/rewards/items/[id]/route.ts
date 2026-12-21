import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { parseItemInput } from '@/lib/gamify-core';
import { fail, guarded, requireGamify } from '@/lib/gamify-http';

/** Sovg'ani tahrirlash (narx, miqdor, kategoriya, filiallar, faollik). So'rovlardagi narx o'zgarmaydi (so'rov paytidagi narx saqlanadi). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const { g } = a;
    if (!g.manage) return fail("Huquq yo'q", 403);
    const item = await prisma.rewardItem.findFirst({ where: { id, centerId: g.centerId }, select: { id: true, name: true } });
    if (!item) return fail("Sovg'a topilmadi", 404);
    const p = parseItemInput((await req.json().catch(() => ({}))) as Record<string, unknown>, { partial: true });
    if (!p.ok) return fail(p.error, 400);
    const v = p.value;
    if (Object.keys(v).length === 0) return fail("O'zgarish yo'q", 400);
    if (v.categoryId && !(await prisma.rewardCategory.findFirst({ where: { id: v.categoryId, centerId: g.centerId }, select: { id: true } }))) return fail('Kategoriya topilmadi', 400);
    if (v.branchIds?.length && (await prisma.branch.count({ where: { id: { in: v.branchIds }, centerId: g.centerId } })) !== v.branchIds.length) return fail('Filial topilmadi', 400);
    await prisma.rewardItem.update({ where: { id }, data: v });
    audit(g.user, { section: 'kpi', action: 'UPDATE', entityType: 'RewardItem', entityId: id, summary: `Sovg'a tahrirlandi: ${item.name}` });
    return NextResponse.json({ ok: true });
  });
}
