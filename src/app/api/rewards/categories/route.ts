import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { fail, guarded, requireGamify } from '@/lib/gamify-http';

export async function GET() {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const cats = await prisma.rewardCategory.findMany({ where: { centerId: a.g.centerId }, orderBy: [{ position: 'asc' }, { name: 'asc' }], select: { id: true, name: true } });
    return NextResponse.json({ categories: cats });
  });
}

export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    if (!a.g.manage) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : '';
    if (!name) return fail('Kategoriya nomini kiriting', 400);
    if (await prisma.rewardCategory.findFirst({ where: { centerId: a.g.centerId, name: { equals: name, mode: 'insensitive' } }, select: { id: true } })) return fail('Bunday kategoriya bor', 409);
    const c = await prisma.rewardCategory.create({ data: { centerId: a.g.centerId, name }, select: { id: true } });
    audit(a.g.user, { section: 'kpi', action: 'CREATE', entityType: 'RewardCategory', entityId: c.id, summary: `Sovg'a kategoriyasi: ${name}` });
    return NextResponse.json({ id: c.id }, { status: 201 });
  });
}
