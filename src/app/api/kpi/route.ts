import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { isMonthString, localMonthString, monthRangeUtc, tashkentNow } from '@/lib/dates';
import { userInCenter } from '@/lib/tenant';
import { monthTaskStats } from '@/lib/staff-task-service';

const STAFF_ROLES = [
  'ADMIN',
  'MANAGER',
  'RECEPTION',
  'MARKETER',
  'ACCOUNTANT',
  'TEACHER',
] as const;

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!(await can(user, 'kpi', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const rawMonth = searchParams.get('month');
  const month = isMonthString(rawMonth)
    ? rawMonth
    : localMonthString(tashkentNow());
  const { start, end } = monthRangeUtc(month);
  const canManage = await can(user, 'kpi', 'create');
  const centerId = user.centerId;

  const staff = await prisma.user.findMany({
    where: canManage
      ? { centerId, role: { in: [...STAFF_ROLES] }, isActive: true }
      : { id: user.id, centerId },
    orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
    select: {
      id: true,
      fullName: true,
      role: true,
      phone: true,
      branch: { select: { name: true } },
      kpiRecords: {
        where: { month },
        take: 1,
      },
      teachingGroups: {
        select: {
          id: true,
          _count: { select: { students: true } },
          lessonSessions: {
            where: { lessonDate: { startsWith: month } },
            select: {
              id: true,
              attendances: { select: { score: true, status: true } },
            },
          },
        },
      },
    },
  });

  // Marketer / Reception uchun markazdagi oylik lid va to'lov statistikasi
  const [leadsTotal, leadsEnrolled, paymentsCount] = await Promise.all([
    prisma.lead.count({
      where: { centerId, createdAt: { gte: start, lt: end } },
    }),
    prisma.lead.count({
      where: { centerId, status: 'ENROLLED', createdAt: { gte: start, lt: end } },
    }),
    prisma.payment.count({
      where: { centerId, forMonth: month, voidedAt: null },
    }),
  ]);

  const taskStatsByUser = await monthTaskStats(centerId, month, staff.map((s) => s.id));

  const items = staff.map((s) => {
    const rec = s.kpiRecords[0] || null;
    let autoSummary = '';

    if (s.role === 'TEACHER') {
      const groupsCount = s.teachingGroups.length;
      const lessonsCount = s.teachingGroups.reduce(
        (sum, g) => sum + g.lessonSessions.length,
        0
      );
      const allAtt = s.teachingGroups.flatMap((g) =>
        g.lessonSessions.flatMap((l) => l.attendances)
      );
      const scored = allAtt.filter((a) => a.score !== null);
      const avg =
        scored.length > 0
          ? (scored.reduce((sum, a) => sum + (a.score || 0), 0) / scored.length).toFixed(1)
          : '—';
      autoSummary = `${groupsCount} guruh • ${lessonsCount} dars • O'rtacha ball: ${avg}`;
    } else if (s.role === 'MARKETER') {
      const conv = leadsTotal > 0 ? Math.round((leadsEnrolled / leadsTotal) * 100) : 0;
      autoSummary = `Oylik lidlar: ${leadsTotal} • O'quvchi bo'lgani: ${leadsEnrolled} (${conv}%)`;
    } else if (s.role === 'RECEPTION' || s.role === 'ACCOUNTANT') {
      autoSummary = `Oylik to'lovlar soni: ${paymentsCount} ta`;
    } else {
      autoSummary = 'Markaz boshqaruvi';
    }
    const ts = taskStatsByUser.get(s.id);
    if (ts && ts.total > 0) {
      autoSummary += ` • Vazifalar: ${ts.done}/${ts.total} bajarildi${ts.onTimePercent !== null ? ` (muddatida ${ts.onTimePercent}%)` : ''}${ts.overdue ? `, ${ts.overdue} ta kechikkan` : ''}`;
    }

    return {
      userId: s.id,
      fullName: s.fullName,
      role: s.role,
      phone: s.phone,
      branchName: s.branch?.name || null,
      autoSummary,
      tasks: taskStatsByUser.get(s.id) ?? null,
      kpi: rec
        ? {
            id: rec.id,
            score: rec.score,
            bonusAmount: rec.bonusAmount,
            targetNote: rec.targetNote,
            comment: rec.comment,
          }
        : null,
    };
  });

  return NextResponse.json({ month, canManage, items });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'kpi', 'create'))) {
      return NextResponse.json(
        { error: "Sizda KPI belgilash huquqi yo'q" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const targetUserId = String(body.userId || '');
    const month = isMonthString(body.month)
      ? body.month
      : localMonthString(tashkentNow());
    const score = Math.min(100, Math.max(0, Math.round(Number(body.score || 0)) || 0));
    const bonusAmount = Math.min(2_000_000_000, Math.max(0, Math.round(Number(body.bonusAmount || 0)) || 0));
    const targetNote = body.targetNote ? String(body.targetNote).trim() : null;
    const comment = body.comment ? String(body.comment).trim() : null;

    if (!targetUserId || !(await userInCenter(targetUserId, user.centerId))) {
      return NextResponse.json({ error: 'Xodim topilmadi' }, { status: 404 });
    }

    const record = await prisma.kpiRecord.upsert({
      where: { userId_month: { userId: targetUserId, month } },
      update: {
        score,
        bonusAmount,
        targetNote,
        comment,
        createdById: user.id,
      },
      create: {
        centerId: user.centerId,
        userId: targetUserId,
        createdById: user.id,
        month,
        score,
        bonusAmount,
        targetNote,
        comment,
      },
    });

    return NextResponse.json({ record });
  } catch (error) {
    console.error('KPI POST error:', error);
    return NextResponse.json(
      { error: 'KPI saqlashda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}
