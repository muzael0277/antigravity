import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { ensureLeadConfig } from '@/lib/lead-service';

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

/** Marketing atributsiyasi: manba, kampaniya (UTM), bosqich voronkasi va rad etish sabablari bo'yicha. `?from=YYYY-MM-DD&to=YYYY-MM-DD` */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'leads', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const centerId = user.centerId;
  await ensureLeadConfig(centerId);
  const sp = new URL(req.url).searchParams;
  const createdAt: { gte?: Date; lt?: Date } = {};
  const from = sp.get('from');
  const to = sp.get('to');
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) createdAt.gte = new Date(`${from}T00:00:00+05:00`);
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) createdAt.lt = new Date(new Date(`${to}T00:00:00+05:00`).getTime() + 86_400_000);

  const where = { centerId, archivedAt: null, ...(createdAt.gte || createdAt.lt ? { createdAt } : {}) };
  const [leads, stages, sources, reasons] = await Promise.all([
    prisma.lead.findMany({
      where,
      select: { stageId: true, sourceId: true, status: true, utmSource: true, utmCampaign: true, utmMedium: true, lostReasonId: true, convertedStudentId: true, followUpAt: true },
    }),
    prisma.leadStage.findMany({ where: { centerId }, orderBy: { position: 'asc' } }),
    prisma.leadSourceDef.findMany({ where: { centerId } }),
    prisma.leadLostReason.findMany({ where: { centerId } }),
  ]);
  const total = leads.length;
  const enrolled = leads.filter((l) => l.status === 'ENROLLED').length;
  const lost = leads.filter((l) => l.status === 'LOST').length;

  const group = <K extends string>(key: (l: (typeof leads)[number]) => K | null) => {
    const m = new Map<K, { total: number; enrolled: number }>();
    for (const l of leads) {
      const k = key(l);
      if (k === null) continue;
      const row = m.get(k) ?? { total: 0, enrolled: 0 };
      row.total += 1;
      if (l.status === 'ENROLLED') row.enrolled += 1;
      m.set(k, row);
    }
    return m;
  };
  const srcName = new Map(sources.map((s) => [s.id, s.name]));
  const bySource = [...group((l) => (l.sourceId ? srcName.get(l.sourceId) ?? 'Boshqa' : 'Boshqa'))]
    .map(([name, v]) => ({ name, ...v, conversion: pct(v.enrolled, v.total) }))
    .sort((a, b) => b.total - a.total);
  const byCampaign = [...group((l) => l.utmCampaign)]
    .map(([name, v]) => ({ name, ...v, conversion: pct(v.enrolled, v.total) }))
    .sort((a, b) => b.total - a.total);
  const byUtmSource = [...group((l) => l.utmSource)]
    .map(([name, v]) => ({ name, ...v, conversion: pct(v.enrolled, v.total) }))
    .sort((a, b) => b.total - a.total);
  const stageCount = new Map<string, number>();
  for (const l of leads) if (l.stageId) stageCount.set(l.stageId, (stageCount.get(l.stageId) ?? 0) + 1);
  const funnel = stages.map((s) => ({ id: s.id, name: s.name, color: s.color, baseStatus: s.baseStatus, count: stageCount.get(s.id) ?? 0 }));
  const reasonName = new Map(reasons.map((r) => [r.id, r.name]));
  const lostReasons = [...group((l) => (l.status === 'LOST' ? (l.lostReasonId ? reasonName.get(l.lostReasonId) ?? "Ko'rsatilmagan" : "Ko'rsatilmagan") : null))]
    .map(([name, v]) => ({ name, count: v.total }))
    .sort((a, b) => b.count - a.count);
  const dueFollowUps = leads.filter((l) => l.followUpAt && l.followUpAt.getTime() <= Date.now()).length;

  return NextResponse.json({
    total,
    enrolled,
    lost,
    conversion: pct(enrolled, total),
    dueFollowUps,
    funnel,
    bySource,
    byCampaign,
    byUtmSource,
    lostReasons,
  });
}
