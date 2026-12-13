import { NextRequest, NextResponse } from 'next/server';
import type { HomeworkGrade } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { saveCenterUpload } from '@/lib/uploads';
import { safeUrl } from '@/lib/validate';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId || user.role !== 'STUDENT') {
      return NextResponse.json(
        { error: "Faqat o'quvchilar javob topshira oladi" },
        { status: 403 }
      );
    }

    const { id: assignmentId } = await context.params;
    const centerId = user.centerId;

    const assignment = await prisma.assignment.findFirst({
      where: { id: assignmentId, centerId },
      include: {
        questions: { orderBy: { orderIndex: 'asc' } },
        group: {
          include: {
            students: {
              where: { studentId: user.id },
              select: { id: true },
            },
          },
        },
      },
    });

    if (!assignment || assignment.group.students.length === 0) {
      return NextResponse.json({ error: 'Vazifa topilmadi' }, { status: 404 });
    }

    // 1. Onlayn testni avtomatik tekshirish
    if (assignment.type === 'QUIZ') {
      // Test faqat bir marta topshiriladi (natijani ko'rib qayta urinib bo'lmaydi)
      const already = await prisma.assignmentSubmission.findUnique({
        where: { assignmentId_studentId: { assignmentId, studentId: user.id } },
        select: { id: true },
      });
      if (already) {
        return NextResponse.json(
          { error: 'Bu test allaqachon topshirilgan' },
          { status: 409 }
        );
      }
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        return NextResponse.json({ error: "Javoblar formati noto'g'ri" }, { status: 400 });
      }
      const answers = (body.answers || {}) as Record<string, string>;

      let correctCount = 0;
      const totalCount = assignment.questions.length;

      for (const q of assignment.questions) {
        const picked = String(answers[q.id] || '').toUpperCase();
        if (picked && picked === q.correctOption) {
          correctCount++;
        }
      }

      // 1-10 ballik bahoga o'girish
      const score =
        totalCount > 0 ? Math.max(1, Math.round((correctCount / totalCount) * 10)) : 10;
      const pct = totalCount > 0 ? (correctCount / totalCount) * 100 : 100;
      const homeworkGrade: HomeworkGrade =
        pct >= 80 ? 'EXCELLENT' : pct >= 55 ? 'GOOD' : 'UNSATISFACTORY';

      const submission = await prisma.assignmentSubmission.upsert({
        where: {
          assignmentId_studentId: { assignmentId, studentId: user.id },
        },
        update: {
          quizAnswersJson: JSON.stringify(answers),
          quizCorrectCount: correctCount,
          quizTotalCount: totalCount,
          score,
          homeworkGrade,
          submittedAt: new Date(),
          gradedAt: new Date(),
        },
        create: {
          centerId,
          assignmentId,
          studentId: user.id,
          quizAnswersJson: JSON.stringify(answers),
          quizCorrectCount: correctCount,
          quizTotalCount: totalCount,
          score,
          homeworkGrade,
          gradedAt: new Date(),
        },
      });

      return NextResponse.json({ submission });
    }

    // 2. Uy vazifasi javobini topshirish (matn, havola, 5 MB gacha fayl)
    const formData = await req.formData();
    const answerText = String(formData.get('answerText') || '').trim() || null;
    const externalUrlRaw = String(formData.get('externalUrl') || '').trim();
    const externalUrl = safeUrl(externalUrlRaw);
    if (externalUrlRaw && !externalUrl) {
      return NextResponse.json(
        { error: "Havola noto'g'ri (http:// yoki https:// bilan boshlanishi kerak)" },
        { status: 400 }
      );
    }
    const file = formData.get('file');

    let fileData: {
      fileName?: string;
      filePath?: string;
      fileSize?: number;
      mimeType?: string;
    } = {};

    if (file instanceof File && file.size > 0) {
      try {
        fileData = await saveCenterUpload(centerId, file);
      } catch (err) {
        if (err instanceof Error && err.message === 'FILE_TOO_LARGE') {
          return NextResponse.json(
            { error: 'Fayl hajmi 5 MB dan oshmasligi kerak' },
            { status: 400 }
          );
        }
        throw err;
      }
    }

    if (!answerText && !externalUrl && !fileData.fileName) {
      return NextResponse.json(
        { error: 'Javob matni, havola yoki fayl yuklang' },
        { status: 400 }
      );
    }

    const submission = await prisma.assignmentSubmission.upsert({
      where: {
        assignmentId_studentId: { assignmentId, studentId: user.id },
      },
      update: {
        answerText,
        externalUrl,
        ...fileData,
        submittedAt: new Date(),
        // Qayta topshirilgan javob ustoz tomonidan qayta baholanadi
        score: null,
        homeworkGrade: null,
        gradedAt: null,
      },
      create: {
        centerId,
        assignmentId,
        studentId: user.id,
        answerText,
        externalUrl,
        ...fileData,
      },
    });

    return NextResponse.json({ submission });
  } catch (error) {
    console.error('Submit assignment error:', error);
    return NextResponse.json(
      { error: 'Javobni yuborishda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}
