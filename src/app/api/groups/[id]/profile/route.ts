import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { addDays, formatSchedule, occupancy } from '@/lib/group-schedule';
import { GROUP_SCHEDULE_SELECT, loadCalendar, toScheduleGroup } from '@/lib/group-schedule-service';
import { todayYmd } from '@/lib/billing-service';
import {
  GROUP_PLACEHOLDERS,
  GROUP_TABS,
  GROUP_TAB_LABELS,
  GROUP_TAB_NEEDS,
  isGroupTab,
  loadGroupAttendance,
  loadGroupDiscounts,
  loadGroupFinance,
  loadGroupGrades,
  loadGroupHistory,
  loadGroupHomework,
  loadGroupOnlineTests,
  loadGroupStudents,
  type GroupTab,
} from '@/lib/group-profile-service';

/**
 * Guruh profili. `?tab=` bo'lmasa — umumiy ma'lumot (guruh, bandlik, yaqin darslar, ko'rinadigan tablar);
 * `?tab=students|attendance|...` — shu tabning ma'lumoti. O'qituvchi faqat o'z guruhlarini ko'radi.
 */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'groups', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

    const { id } = await context.params;
    const group = await prisma.group.findFirst({
      where: {
        id,
        centerId: user.centerId,
        ...(user.role === 'TEACHER' ? { OR: [{ teacherId: user.id }, { assistantTeacherId: user.id }] } : {}),
      },
      include: {
        course: { select: { id: true, name: true } },
        teacher: { select: { id: true, fullName: true } },
        assistantTeacher: { select: { id: true, fullName: true } },
        room: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        _count: { select: { students: true, waitlist: true } },
      },
    });
    if (!group) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });

    // Ko'rinadigan tablar (server hal qiladi)
    const allowed = new Set<GroupTab>();
    for (const tab of GROUP_TABS) {
      for (const [section, action] of GROUP_TAB_NEEDS[tab]) {
        if (await can(user, section, action)) {
          allowed.add(tab);
          break;
        }
      }
    }
    const tabs = GROUP_TABS.filter((t) => allowed.has(t)).map((t) => ({ id: t, label: GROUP_TAB_LABELS[t] }));

    const tab = new URL(req.url).searchParams.get('tab');
    if (tab === null || tab === '') {
      const today = todayYmd();
      const calendar = await loadCalendar(user.centerId, today, addDays(today, 14), { groupId: id });
      const sched = toScheduleGroup(
        await prisma.group.findUniqueOrThrow({ where: { id }, select: GROUP_SCHEDULE_SELECT })
      );
      return NextResponse.json({
        group: {
          ...group,
          schedule: sched.schedule,
          scheduleText: formatSchedule(sched.schedule),
        },
        occupancy: occupancy(group._count.students, group.capacity),
        waitlistCount: group._count.waitlist,
        upcoming: calendar.occurrences.slice(0, 20),
        tabs,
      });
    }

    if (!isGroupTab(tab) || !allowed.has(tab)) {
      return NextResponse.json({ error: "Bu bo'limni ko'rish huquqi yo'q" }, { status: 403 });
    }
    const centerId = user.centerId;
    const placeholder = GROUP_PLACEHOLDERS[tab];
    if (placeholder) return NextResponse.json({ tab, placeholder });

    switch (tab) {
      case 'students':
        return NextResponse.json({ tab, ...(await loadGroupStudents(centerId, id, await can(user, 'finance', 'view'))) });
      case 'attendance':
        return NextResponse.json({ tab, ...(await loadGroupAttendance(centerId, id)) });
      case 'grades':
        return NextResponse.json({ tab, ...(await loadGroupGrades(centerId, id)) });
      case 'homework':
        return NextResponse.json({ tab, ...(await loadGroupHomework(centerId, id)) });
      case 'online-tests':
        return NextResponse.json({ tab, ...(await loadGroupOnlineTests(centerId, id)) });
      case 'discounts':
        return NextResponse.json({ tab, ...(await loadGroupDiscounts(centerId, id)) });
      case 'finance':
        return NextResponse.json({ tab, ...(await loadGroupFinance(centerId, id)) });
      case 'history':
        return NextResponse.json({ tab, ...(await loadGroupHistory(centerId, id)) });
      default:
        return NextResponse.json({ error: "Noma'lum bo'lim" }, { status: 400 });
    }
  } catch (error) {
    console.error('Group profile error:', error);
    return NextResponse.json({ error: "Guruh ma'lumotini yuklashda xatolik" }, { status: 500 });
  }
}
