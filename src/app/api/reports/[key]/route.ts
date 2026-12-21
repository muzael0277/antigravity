import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { branchInCenter } from '@/lib/tenant';
import { buildWorkbookBuffer } from '@/lib/excel';
import { localDateString, tashkentNow } from '@/lib/dates';
import { PRESET_LABELS } from '@/lib/analytics-core';
import {
  REPORTS,
  REPORT_BY_KEY,
  REPORT_GROUP_LABELS,
  capRows,
  parseReportFilters,
  roleHasReports,
  safeFileName,
  toSheetRows,
  visibleReports,
  type ReportFilters,
} from '@/lib/report-core';
import { runReport } from '@/lib/report-service';

const MANAGER_ROLES = ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER'] as const;

/**
 * Hisobotlar markazi. `GET /api/reports/meta` — ko'rinadigan hisobotlar va filtr ro'yxatlari.
 * `GET /api/reports/<key>?preset=&from=&to=&branchId=&courseId=&groupId=&teacherId=&managerId=[&format=xlsx]`.
 * Faqat o'qiydi. Har bir hisobot o'z bo'limi huquqini talab qiladi; Excel/chop etish qo'shimcha ravishda
 * "Eksport va import" (reports:view) huquqini talab qiladi. Barcha id'lar sessiyadagi markazga tegishliligi tekshiriladi.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  const centerId = user.centerId;
  if (!roleHasReports(user.role)) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const pairs = [...new Set(REPORTS.map((r) => `${r.perm[0]}:${r.perm[1]}`)), 'reports:view'];
  const granted = new Set<string>();
  await Promise.all(
    pairs.map(async (p) => {
      const [s, a] = p.split(':');
      if (await can(user, s as never, a as never)) granted.add(p);
    })
  );
  const has = (s: string, a: string) => granted.has(`${s}:${a}`);
  const visible = visibleReports(has);
  const canExport = has('reports', 'view');

  const { key } = await params;
  if (key === 'meta') {
    if (visible.length === 0) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    const [branches, courses, groups, teachers, managers] = await Promise.all([
      prisma.branch.findMany({ where: { centerId }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      prisma.course.findMany({ where: { centerId }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      prisma.group.findMany({ where: { centerId }, orderBy: { name: 'asc' }, select: { id: true, name: true, courseId: true, teacherId: true, branchId: true } }),
      prisma.user.findMany({ where: { centerId, role: 'TEACHER' }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } }),
      prisma.user.findMany({ where: { centerId, isActive: true, role: { in: [...MANAGER_ROLES] } }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } }),
    ]);
    return NextResponse.json({
      reports: visible.map((r) => ({ key: r.key, label: r.label, group: r.group, groupLabel: REPORT_GROUP_LABELS[r.group], description: r.description, filters: r.filters })),
      branches,
      courses,
      groups,
      teachers,
      managers,
      presets: Object.entries(PRESET_LABELS).map(([k, label]) => ({ key: k, label })),
      canExport,
      today: localDateString(tashkentNow()),
    });
  }

  const def = REPORT_BY_KEY.get(key);
  if (!def) return NextResponse.json({ error: 'Hisobot topilmadi' }, { status: 404 });
  if (!has(def.perm[0], def.perm[1])) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const today = localDateString(tashkentNow());
  const parsed = parseReportFilters(def, (n) => sp.get(n), today);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const f: ReportFilters = parsed.data;

  // Tenant tekshiruvi: barcha id'lar shu markazga tegishli bo'lishi shart
  if (f.branchId && !(await branchInCenter(f.branchId, centerId))) return NextResponse.json({ error: 'Filial topilmadi' }, { status: 404 });
  if (f.courseId && !(await prisma.course.findFirst({ where: { id: f.courseId, centerId }, select: { id: true } }))) return NextResponse.json({ error: 'Kurs topilmadi' }, { status: 404 });
  if (f.groupId && !(await prisma.group.findFirst({ where: { id: f.groupId, centerId }, select: { id: true } }))) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
  if (f.teacherId && !(await prisma.user.findFirst({ where: { id: f.teacherId, centerId, role: 'TEACHER' }, select: { id: true } }))) return NextResponse.json({ error: "O'qituvchi topilmadi" }, { status: 404 });
  if (f.managerId && !(await prisma.user.findFirst({ where: { id: f.managerId, centerId, role: { in: [...MANAGER_ROLES] } }, select: { id: true } }))) return NextResponse.json({ error: 'Menejer topilmadi' }, { status: 404 });

  const format = sp.get('format');
  if (format && format !== 'xlsx' && format !== 'json') return NextResponse.json({ error: "Format noto'g'ri" }, { status: 400 });
  if (format === 'xlsx' && !canExport) return NextResponse.json({ error: "Eksport huquqi yo'q" }, { status: 403 });

  const res = await runReport(key, centerId, f, today);
  const capped = capRows(res.rows);
  const usesRange = def.filters.includes('range');

  if (format === 'xlsx') {
    const buf = await buildWorkbookBuffer([{ name: def.label.slice(0, 31), rows: toSheetRows(res.columns, capped.rows) }]);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${safeFileName(def.label, usesRange ? f.range : null)}"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  return NextResponse.json({
    report: { key: def.key, label: def.label, description: def.description, filters: def.filters },
    range: usesRange ? f.range : null,
    columns: res.columns,
    rows: capped.rows,
    total: capped.total,
    truncated: capped.truncated,
    summary: res.summary,
    canExport,
  });
}
