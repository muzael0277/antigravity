import { NextRequest, NextResponse } from 'next/server';
import type { HomeworkGrade } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!hasPermission(user.role, 'assignments:manage')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const { id: assignmentId } = await context.params;
    const body = await req.json();
    const submissionId = String(body.submissionId || '');
    const scoreRaw =
      body.score !== null && body.score !== undefined && body.score !== ''
        ? Number(body.score)
        : null;
    const score =
      scoreRaw !== null && !Number.isNaN(scoreRaw)
        ? Math.min(10, Math.max(1, Math.round(scoreRaw)))
        : null;
    const homeworkGrade: HomeworkGrade | null = [
      'EXCELLENT',
      'GOOD',
      'UNSATISFACTORY',
    ].includes(body.homeworkGrade)
      ? body.homeworkGrade
      : null;
    const teacherComment = body.teacherComment
      ? String(body.teacherComment).trim()
      : null;

    if (!submissionId) {
      return NextResponse.json({ error: 'submissionId kerak' }, { status: 400 });
    }

    const existing = await prisma.assignmentSubmission.findFirst({
      where: {
        id: submissionId,
        assignmentId,
        centerId: user.centerId,
        ...(user.role === 'TEACHER'
          ? { assignment: { group: { teacherId: user.id } } }
          : {}),
      },
      select: { id: true },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Topshiriq topilmadi' }, { status: 404 });
    }

    const updated = await prisma.assignmentSubmission.update({
      where: { id: existing.id },
      data: {
        score,
        homeworkGrade,
        teacherComment,
        gradedAt: new Date(),
      },
    });

    return NextResponse.json({ submission: updated });
  } catch (error) {
    console.error('Grade submission error:', error);
    return NextResponse.json(
      { error: 'Baholashda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}
