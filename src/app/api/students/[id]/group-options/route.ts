import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStudent, serverError } from '@/lib/student-http';

/**
 * O'quvchini guruhga qo'shish / ko'chirish oynalari uchun yengil ro'yxat: markazning faol guruhlari
 * (kurs, o'qituvchi, jadval, filial) va o'quvchi ularning a'zosimi (`member`). Og'ir `GET /api/groups`
 * o'rniga ishlatiladi. Huquq: `groups edit` (guruhga qo'shish huquqi bilan bir xil). Markaz doim sessiyadan olinadi.
 */
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const r = await requireStudent(context.params, [['groups', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, student } = r.ctx;

    const [groups, memberships] = await Promise.all([
      prisma.group.findMany({
        where: { centerId, isActive: true },
        orderBy: { name: 'asc' },
        take: 500,
        select: {
          id: true,
          name: true,
          daysOfWeek: true,
          startTime: true,
          endTime: true,
          branchId: true,
          branch: { select: { name: true } },
          course: { select: { name: true } },
          teacher: { select: { fullName: true } },
        },
      }),
      prisma.groupStudent.findMany({ where: { centerId, studentId: student.id }, select: { groupId: true } }),
    ]);
    const member = new Set(memberships.map((m) => m.groupId));
    return NextResponse.json(
      {
        groups: groups.map((g) => ({
          id: g.id,
          name: g.name,
          course: g.course.name,
          teacher: g.teacher.fullName,
          days: g.daysOfWeek,
          time: `${g.startTime}–${g.endTime}`,
          branchId: g.branchId,
          branchName: g.branch.name,
          member: member.has(g.id),
        })),
        archived: student.studentStatus === 'ARCHIVED',
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    return serverError('Student group options', error);
  }
}
