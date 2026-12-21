import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { parseBadgeInput } from '@/lib/gamify-core';
import { fail, guarded, requireGamify, staffOnly } from '@/lib/gamify-http';

export async function GET() {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const defs = await prisma.badgeDef.findMany({ where: { centerId: a.g.centerId, ...(a.g.manage ? {} : { isActive: true }) }, orderBy: { createdAt: 'asc' }, include: { _count: { select: { awarded: true } } } });
    return NextResponse.json({ badges: defs.map((d) => ({ id: d.id, name: d.name, description: d.description, icon: d.icon, metric: d.metric, threshold: d.threshold, isActive: d.isActive, awarded: d._count.awarded })), canEdit: a.g.manage });
  });
}

export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    if (!staffOnly(a.g) || !a.g.manage) return fail("Huquq yo'q", 403);
    const p = parseBadgeInput((await req.json().catch(() => ({}))) as Record<string, unknown>);
    if (!p.ok) return fail(p.error, 400);
    const d = await prisma.badgeDef.create({ data: { centerId: a.g.centerId, ...p.value }, select: { id: true } });
    audit(a.g.user, { section: 'kpi', action: 'CREATE', entityType: 'BadgeDef', entityId: d.id, summary: `Nishon yaratildi: ${p.value.name}` });
    return NextResponse.json({ id: d.id }, { status: 201 });
  });
}
