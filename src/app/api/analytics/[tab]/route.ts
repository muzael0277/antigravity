import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { branchInCenter } from '@/lib/tenant';
import { localDateString, tashkentNow } from '@/lib/dates';
import {
  DRILL_PAGE_SIZE,
  METRIC_BY_KEY,
  PRESET_LABELS,
  TAB_LABELS,
  isAnalyticsTab,
  parseDrillFilter,
  parsePage,
  previousRange,
  resolveRange,
  tabAccess,
  type AnalyticsTab,
} from '@/lib/analytics-core';
import { drill, makeCtx, tabExtras, tabMetrics } from '@/lib/analytics-service';

const PAIRS: [string, string][] = [
  ['students', 'view'],
  ['finance', 'view'],
  ['leads', 'view'],
  ['attendance', 'view'],
  ['groups', 'view'],
  ['kpi', 'view'],
];

/**
 * Tahlil markazi. `GET /api/analytics/meta` — ko'rinadigan tablar va filiallar.
 * `GET /api/analytics/<tab>?preset=&from=&to=&branchId=` — KPI'lar.
 * `...&drill=<metrika>[&dim=&value=&page=]` — shu KPI'ning aynan shu filtrlardagi ro'yxati.
 * Faqat o'qiydi. Markaz sessiyadan; filial markazga tegishliligi tekshiriladi.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ tab: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  const centerId = user.centerId;

  const granted = new Set<string>();
  await Promise.all(
    PAIRS.map(async ([s, a]) => {
      if (await can(user, s as never, a as never)) granted.add(`${s}:${a}`);
    })
  );
  const has = (s: string, a: string) => granted.has(`${s}:${a}`);
  const tabs = tabAccess(user.role, has);

  const { tab } = await params;
  if (tab === 'meta') {
    if (tabs.length === 0) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    const branches = await prisma.branch.findMany({ where: { centerId }, orderBy: { name: 'asc' }, select: { id: true, name: true } });
    return NextResponse.json({
      tabs: tabs.map((t) => ({ key: t, label: TAB_LABELS[t] })),
      branches,
      presets: Object.entries(PRESET_LABELS).map(([key, label]) => ({ key, label })),
      today: localDateString(tashkentNow()),
    });
  }

  if (!isAnalyticsTab(tab)) return NextResponse.json({ error: 'Tab topilmadi' }, { status: 404 });
  if (!tabs.includes(tab as AnalyticsTab)) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const today = localDateString(tashkentNow());
  const r = resolveRange({ preset: sp.get('preset'), from: sp.get('from'), to: sp.get('to') }, today);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  const { range, preset } = r.data;

  const rawBranch = sp.get('branchId');
  let branchId: string | null = null;
  if (rawBranch) {
    if (!(await branchInCenter(rawBranch, centerId))) return NextResponse.json({ error: 'Filial topilmadi' }, { status: 404 });
    branchId = rawBranch;
  }
  const ctx = makeCtx(centerId, branchId, today);

  const drillKey = sp.get('drill');
  if (drillKey) {
    const def = METRIC_BY_KEY.get(drillKey);
    if (!def || def.tab !== tab) return NextResponse.json({ error: 'Metrika topilmadi' }, { status: 404 });
    const f = parseDrillFilter(sp.get('dim'), sp.get('value'));
    if (!f.ok) return NextResponse.json({ error: f.error }, { status: 400 });
    const page = parsePage(sp.get('page'));
    const res = await drill(ctx, drillKey, range, f.data);
    const total = res.rows.length;
    return NextResponse.json({
      metric: { key: def.key, label: def.label, definition: def.definition, unit: def.unit, kind: def.kind },
      range,
      branchId,
      filter: f.data,
      total,
      summary: res.summary,
      page,
      pageSize: DRILL_PAGE_SIZE,
      rows: res.rows.slice(page * DRILL_PAGE_SIZE, (page + 1) * DRILL_PAGE_SIZE),
    });
  }

  const perms = { leads: has('leads', 'view'), finance: has('finance', 'view'), teachers: has('attendance', 'view') || has('groups', 'view') };
  const [metrics, extras] = await Promise.all([tabMetrics(ctx, tab as AnalyticsTab, range), tabExtras(ctx, tab as AnalyticsTab, range, perms)]);
  return NextResponse.json({ tab, preset, range, previousRange: previousRange(range), branchId, metrics, extras });
}
