import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { TAB_NEEDS, isLazyTab } from '@/lib/student-tabs';
import {
  type GroupScope,
  loadActivityTab,
  loadAttendanceTab,
  loadCommunicationsTab,
  loadGradesTab,
  loadHomeworkTab,
  loadOnlineTestsTab,
} from '@/lib/student-tabs-service';
import { fail, requireStudent, serverError } from '@/lib/student-http';

/**
 * Profil tablarining ma'lumoti (har biri alohida, tab ochilganda yuklanadi):
 * attendance, grades, homework, online-tests, communications, activity.
 * Umumiy ma'lumot, guruhlar, izohlar, hujjatlar va moliya o'z marshrutlaridan olinadi.
 * Har bir tab o'z huquqini talab qiladi (`TAB_NEEDS`): masalan faoliyat tarixi — `audit view`.
 * O'qituvchi (`TEACHER`) faqat o'zi dars beradigan guruhdagi o'quvchini ko'radi va faqat shu guruhlar
 * bo'yicha yozuvlarni oladi (mavjud davomat/topshiriq API'laridagi qoida): boshqa o'quvchi "topilmadi".
 */
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string; tab: string }> }) {
  try {
    const { tab } = await context.params;
    if (!isLazyTab(tab)) return fail("Bo'lim topilmadi", 404);

    const r = await requireStudent(context.params, TAB_NEEDS[tab]);
    if ('res' in r) return r.res;
    const { centerId, user, student } = r.ctx;

    let scope: GroupScope = null;
    if (user.role === 'TEACHER') {
      const taught = await prisma.group.findMany({ where: { centerId, teacherId: user.id }, select: { id: true } });
      const groupIds = taught.map((g) => g.id);
      const member =
        groupIds.length > 0
          ? await prisma.groupStudent.findFirst({
              where: { centerId, studentId: student.id, groupId: { in: groupIds } },
              select: { id: true },
            })
          : null;
      if (!member) return fail("O'quvchi topilmadi", 404);
      scope = groupIds;
    }

    switch (tab) {
      case 'attendance':
        return NextResponse.json(await loadAttendanceTab(centerId, student.id, scope));
      case 'grades':
        return NextResponse.json(await loadGradesTab(centerId, student.id, scope));
      case 'homework':
        return NextResponse.json(await loadHomeworkTab(centerId, student.id, scope));
      case 'online-tests':
        return NextResponse.json(await loadOnlineTestsTab(centerId, student.id, scope));
      case 'communications':
        return NextResponse.json(await loadCommunicationsTab(centerId, student.id));
      case 'activity':
        return NextResponse.json(await loadActivityTab(centerId, student.id));
    }
  } catch (error) {
    return serverError('Student tab', error);
  }
}
