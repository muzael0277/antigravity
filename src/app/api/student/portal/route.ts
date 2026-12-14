import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { getBalance } from '@/lib/billing-service';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const requestedStudentId = searchParams.get('studentId');

  // Ota-ona bo'lsa, faqat o'ziga bog'langan farzandlar ma'lumotini ko'radi
  if (user.role === 'PARENT') {
    const childrenLinks = await prisma.parentStudent.findMany({
      where: { centerId: user.centerId, parentId: user.id },
      include: {
        student: { select: { id: true, fullName: true, phone: true } },
      },
    });

    const children = childrenLinks.map((c) => c.student);
    const activeStudentId =
      requestedStudentId && children.some((c) => c.id === requestedStudentId)
        ? requestedStudentId
        : children[0]?.id;

    if (!activeStudentId) {
      return NextResponse.json({ children: [], groups: [], attendances: [] });
    }

    const [enrollments, attendances, bal] = await Promise.all([
      prisma.groupStudent.findMany({
        where: { centerId: user.centerId, studentId: activeStudentId },
        include: {
          group: {
            include: {
              course: { select: { name: true, monthlyFee: true } },
              teacher: { select: { fullName: true } },
              room: { select: { name: true } },
            },
          },
        },
      }),
      prisma.attendance.findMany({
        where: { centerId: user.centerId, studentId: activeStudentId },
        orderBy: { lesson: { lessonDate: 'desc' } },
        take: 30,
        include: {
          lesson: {
            select: {
              lessonDate: true,
              topic: true,
              homeworkText: true,
              group: { select: { name: true, course: { select: { name: true } } } },
            },
          },
        },
      }),
      getBalance(user.centerId, activeStudentId),
    ]);

    return NextResponse.json({
      children,
      activeStudentId,
      groups: enrollments.map((e) => e.group),
      attendances,
      balance: bal.balance,
    });
  }

  // O'quvchi bo'lsa, faqat o'z ma'lumotlarini ko'radi
  if (user.role === 'STUDENT') {
    const [enrollments, attendances, bal] = await Promise.all([
      prisma.groupStudent.findMany({
        where: { centerId: user.centerId, studentId: user.id },
        include: {
          group: {
            include: {
              course: { select: { name: true, monthlyFee: true } },
              teacher: { select: { fullName: true } },
              room: { select: { name: true } },
            },
          },
        },
      }),
      prisma.attendance.findMany({
        where: { centerId: user.centerId, studentId: user.id },
        orderBy: { lesson: { lessonDate: 'desc' } },
        take: 30,
        include: {
          lesson: {
            select: {
              lessonDate: true,
              topic: true,
              homeworkText: true,
              group: { select: { name: true, course: { select: { name: true } } } },
            },
          },
        },
      }),
      getBalance(user.centerId, user.id),
    ]);

    return NextResponse.json({
      groups: enrollments.map((e) => e.group),
      attendances,
      balance: bal.balance,
    });
  }

  return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
}
