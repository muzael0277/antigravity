import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { LEAD_INCLUDE } from '@/lib/lead-service';
import { TRIAL_INCLUDE, ensureLegacyTrials, serializeTrial } from '@/lib/trial-service';

/** Lid kartasi: ma'lumot + tarix (timeline). Faqat o'z markazi lidlari. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'leads', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const { id } = await params;
  await ensureLegacyTrials(user.centerId);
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
  const [lostReason, group, trialRows, groups, teachers] = await Promise.all([
    lead.lostReasonId ? prisma.leadLostReason.findFirst({ where: { id: lead.lostReasonId, centerId: user.centerId }, select: { name: true } }) : null,
    lead.trialGroupId ? prisma.group.findFirst({ where: { id: lead.trialGroupId, centerId: user.centerId }, select: { id: true, name: true } }) : null,
    prisma.trialLesson.findMany({
      where: { leadId: id, centerId: user.centerId },
      orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }],
      include: TRIAL_INCLUDE,
    }),
    prisma.group.findMany({
      where: { centerId: user.centerId, isActive: true, academicStatus: { not: 'GRADUATED' } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, teacherId: true, course: { select: { name: true } } },
    }),
    prisma.user.findMany({
      where: { centerId: user.centerId, role: 'TEACHER', isActive: true },
      orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true },
    }),
  ]);
  const now = new Date();
  return NextResponse.json({
    lead,
    lostReason: lostReason?.name ?? null,
    trialGroup: group,
    trials: trialRows.map((t) => serializeTrial(t, now)),
    groups: groups.map((g) => ({ id: g.id, name: g.name, teacherId: g.teacherId, courseName: g.course.name })),
    teachers,
    activities: activities.map((a) => ({ ...a, actorName: a.actorId ? names.get(a.actorId) ?? null : null })),
  });
}
