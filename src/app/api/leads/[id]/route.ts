import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { LEAD_INCLUDE } from '@/lib/lead-service';

/** Lid kartasi: ma'lumot + tarix (timeline). Faqat o'z markazi lidlari. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'leads', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const { id } = await params;
  const lead = await prisma.lead.findFirst({ where: { id, centerId: user.centerId }, include: LEAD_INCLUDE });
  if (!lead) return NextResponse.json({ error: 'Lid topilmadi' }, { status: 404 });
  const activities = await prisma.leadActivity.findMany({
    where: { leadId: id, centerId: user.centerId },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  const actorIds = [...new Set(activities.map((a) => a.actorId).filter((x): x is string => !!x))];
  const actors = actorIds.length
    ? await prisma.user.findMany({ where: { id: { in: actorIds }, centerId: user.centerId }, select: { id: true, fullName: true } })
    : [];
  const names = new Map(actors.map((a) => [a.id, a.fullName]));
  const [lostReason, group] = await Promise.all([
    lead.lostReasonId ? prisma.leadLostReason.findFirst({ where: { id: lead.lostReasonId, centerId: user.centerId }, select: { name: true } }) : null,
    lead.trialGroupId ? prisma.group.findFirst({ where: { id: lead.trialGroupId, centerId: user.centerId }, select: { id: true, name: true } }) : null,
  ]);
  return NextResponse.json({
    lead,
    lostReason: lostReason?.name ?? null,
    trialGroup: group,
    activities: activities.map((a) => ({ ...a, actorName: a.actorId ? names.get(a.actorId) ?? null : null })),
  });
}
