import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { availableForBranch, parseItemInput } from '@/lib/gamify-core';
import { fail, guarded, requireGamify } from '@/lib/gamify-http';

/** Sovg'alar do'koni. Rahbar — hammasi; o'quvchi — faol va o'z filialida mavjudlari. */
export async function GET(req: NextRequest) {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const { g } = a;
    const categoryId = new URL(req.url).searchParams.get('categoryId');
    const items = await prisma.rewardItem.findMany({
      where: { centerId: g.centerId, ...(g.manage ? {} : { isActive: true }), ...(categoryId ? { categoryId } : {}) },
      orderBy: [{ coinPrice: 'asc' }, { name: 'asc' }],
      include: { category: { select: { id: true, name: true } } },
      take: 500,
    });
    let branchId: string | null = null;
    if (g.isStudent) branchId = (await prisma.user.findUnique({ where: { id: g.user.id }, select: { branchId: true } }))?.branchId ?? null;
    const visible = g.isStudent ? items.filter((i) => availableForBranch(i.branchIds, branchId)) : items;
    return NextResponse.json({
      canEdit: g.manage,
      items: visible.map((i) => ({
        id: i.id, name: i.name, description: i.description, coinPrice: i.coinPrice, stock: i.stock, isActive: i.isActive,
        category: i.category, branchIds: g.manage ? i.branchIds : undefined, imageUrl: i.imagePath ? `/api/rewards/items/${i.id}/image` : null,
      })),
    });
  });
}

export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const { g } = a;
    if (!g.manage) return fail("Huquq yo'q", 403);
    const p = parseItemInput((await req.json().catch(() => ({}))) as Record<string, unknown>);
    if (!p.ok) return fail(p.error, 400);
    const v = p.value;
    if (v.categoryId && !(await prisma.rewardCategory.findFirst({ where: { id: v.categoryId, centerId: g.centerId }, select: { id: true } }))) return fail('Kategoriya topilmadi', 400);
    if (v.branchIds?.length && (await prisma.branch.count({ where: { id: { in: v.branchIds }, centerId: g.centerId } })) !== v.branchIds.length) return fail('Filial topilmadi', 400);
    const item = await prisma.rewardItem.create({
      data: { centerId: g.centerId, name: v.name!, description: v.description ?? null, coinPrice: v.coinPrice!, stock: v.stock ?? 0, categoryId: v.categoryId ?? null, branchIds: v.branchIds ?? [], isActive: v.isActive ?? true },
      select: { id: true },
    });
    audit(g.user, { section: 'kpi', action: 'CREATE', entityType: 'RewardItem', entityId: item.id, summary: `Sovg'a qo'shildi: ${v.name}` });
    return NextResponse.json({ id: item.id }, { status: 201 });
  });
}
