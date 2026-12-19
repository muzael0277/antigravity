import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { isYmd, viewRange, type CalendarView } from '@/lib/group-schedule';
import { loadCalendar } from '@/lib/group-schedule-service';
import { todayYmd } from '@/lib/billing-service';

/**
 * Kunlik / haftalik / oylik dars jadvali. Filtrlar: branchId (filial jadvali), teacherId (o'qituvchi jadvali),
 * roomId (xona jadvali), groupId. O'qituvchi roli faqat o'z darslarini ko'radi.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'groups', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const viewRaw = sp.get('view');
  const view: CalendarView = viewRaw === 'day' || viewRaw === 'month' ? viewRaw : 'week';
  const dateRaw = sp.get('date');
  const date = isYmd(dateRaw) ? dateRaw : todayYmd();
  const { from, to } = viewRange(view, date);

  const branchId = sp.get('branchId') || null;
  const teacherId = sp.get('teacherId') || null;
  const roomId = sp.get('roomId') || null;
  const groupId = sp.get('groupId') || null;

  // Filtrlar aynan shu markazga tegishli bo'lishi shart (boshqa markaz ID'si bilan so'rov rad etiladi)
  const [branches, rooms, teachers] = await Promise.all([
    prisma.branch.findMany({ where: { centerId: user.centerId }, select: { id: true, name: true } }),
    prisma.room.findMany({ where: { centerId: user.centerId }, select: { id: true, name: true, branchId: true } }),
    prisma.user.findMany({
      where: { centerId: user.centerId, role: 'TEACHER', isActive: true },
      select: { id: true, fullName: true },
    }),
  ]);
  if (
    (branchId && !branches.some((b) => b.id === branchId)) ||
    (roomId && !rooms.some((r) => r.id === roomId)) ||
    (teacherId && !teachers.some((t) => t.id === teacherId))
  ) {
    return NextResponse.json({ error: 'Filtr topilmadi' }, { status: 400 });
  }

  const { occurrences, conflicts } = await loadCalendar(
    user.centerId,
    from,
    to,
    { branchId, teacherId, roomId, groupId },
    user.role === 'TEACHER' ? { onlyTeacherId: user.id } : undefined
  );
  const holidays = await prisma.holiday.findMany({
    where: { centerId: user.centerId, date: { gte: from, lte: to } },
    select: { id: true, date: true, name: true, branchId: true },
    orderBy: { date: 'asc' },
  });

  return NextResponse.json({
    view,
    date,
    from,
    to,
    occurrences,
    conflicts,
    holidays,
    branches,
    rooms,
    teachers: user.role === 'TEACHER' ? teachers.filter((t) => t.id === user.id) : teachers,
  });
}
