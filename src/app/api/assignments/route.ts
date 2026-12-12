import { NextRequest, NextResponse } from 'next/server';
import type { AssignmentType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { saveCenterUpload } from '@/lib/uploads';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'assignments:view')) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const centerId = user.centerId;
  const { searchParams } = new URL(req.url);
  const canManage = hasPermission(user.role, 'assignments:manage');

  // Teacher / Admin / Manager ko'rinishi
  if (canManage) {
    const groups = await prisma.group.findMany({
      where:
        user.role === 'TEACHER'
          ? { centerId, teacherId: user.id }
          : { centerId },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        course: { select: { name: true } },
        _count: { select: { students: true } },
      },
    });

    const assignments = await prisma.assignment.findMany({
      where:
        user.role === 'TEACHER'
          ? { centerId, group: { teacherId: user.id } }
          : { centerId },
      orderBy: { createdAt: 'desc' },
      include: {
        group: { select: { id: true, name: true, course: { select: { name: true } } } },
        teacher: { select: { id: true, fullName: true } },
        questions: { orderBy: { orderIndex: 'asc' } },
        submissions: {
          orderBy: { submittedAt: 'desc' },
          include: {
            student: { select: { id: true, fullName: true, phone: true } },
          },
        },
      },
    });

    return NextResponse.json({ canManage: true, groups, assignments });
  }

  // Student / Parent ko'rinishi
  let targetStudentId = user.id;
  if (user.role === 'PARENT') {
    const requestedId = searchParams.get('studentId');
    const links = await prisma.parentStudent.findMany({
      where: { centerId, parentId: user.id },
      select: { studentId: true },
    });
    if (links.length === 0) {
      return NextResponse.json({ canManage: false, assignments: [] });
    }
    const allowed = new Set(links.map((l) => l.studentId));
    targetStudentId =
      requestedId && allowed.has(requestedId) ? requestedId : links[0].studentId;
  }

  const enrollments = await prisma.groupStudent.findMany({
    where: { centerId, studentId: targetStudentId },
    select: { groupId: true },
  });
  const groupIds = enrollments.map((e) => e.groupId);

  const assignments = await prisma.assignment.findMany({
    where: { centerId, groupId: { in: groupIds } },
    orderBy: { createdAt: 'desc' },
    include: {
      group: { select: { id: true, name: true, course: { select: { name: true } } } },
      teacher: { select: { id: true, fullName: true } },
      questions: {
        orderBy: { orderIndex: 'asc' },
        select: {
          id: true,
          orderIndex: true,
          questionText: true,
          optionA: true,
          optionB: true,
          optionC: true,
          optionD: true,
          // Eslatma: correctOption o'quvchiga faqat topshirgandan keyin ko'rsatiladi
        },
      },
      submissions: {
        where: { studentId: targetStudentId },
        take: 1,
      },
    },
  });

  return NextResponse.json({
    canManage: false,
    isParent: user.role === 'PARENT',
    assignments: assignments.map((a) => ({
      ...a,
      mySubmission: a.submissions[0] || null,
      submissions: undefined,
    })),
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!hasPermission(user.role, 'assignments:manage')) {
      return NextResponse.json(
        { error: "Sizda vazifa yaratish huquqi yo'q" },
        { status: 403 }
      );
    }

    const formData = await req.formData();
    const groupId = String(formData.get('groupId') || '');
    const typeRaw = String(formData.get('type') || 'HOMEWORK');
    const type: AssignmentType = typeRaw === 'QUIZ' ? 'QUIZ' : 'HOMEWORK';
    const title = String(formData.get('title') || '').trim();
    const description = String(formData.get('description') || '').trim() || null;
    const dueDate = String(formData.get('dueDate') || '').trim() || null;
    const timeLimitRaw = Number(formData.get('timeLimitMin') || 0);
    const timeLimitMin =
      type === 'QUIZ' && Number.isFinite(timeLimitRaw) && timeLimitRaw > 0
        ? Math.round(timeLimitRaw)
        : null;
    const externalUrl = String(formData.get('externalUrl') || '').trim() || null;
    const questionsRaw = String(formData.get('questionsJson') || '[]');
    const file = formData.get('file');

    if (!groupId || !title) {
      return NextResponse.json(
        { error: 'Guruh va vazifa sarlavhasini kiriting' },
        { status: 400 }
      );
    }

    const group = await prisma.group.findFirst({
      where: {
        id: groupId,
        centerId: user.centerId,
        ...(user.role === 'TEACHER' ? { teacherId: user.id } : {}),
      },
      select: { id: true },
    });
    if (!group) {
      return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
    }

    interface IncomingQ {
      questionText: string;
      optionA: string;
      optionB: string;
      optionC: string;
      optionD: string;
      correctOption: string;
    }

    let parsedQuestions: IncomingQ[] = [];
    if (type === 'QUIZ') {
      try {
        const arr = JSON.parse(questionsRaw);
        if (Array.isArray(arr)) {
          parsedQuestions = arr
            .filter(
              (q) =>
                q &&
                String(q.questionText || '').trim() &&
                String(q.optionA || '').trim() &&
                String(q.optionB || '').trim()
            )
            .map((q) => ({
              questionText: String(q.questionText).trim(),
              optionA: String(q.optionA).trim(),
              optionB: String(q.optionB).trim(),
              optionC: String(q.optionC || '').trim() || '-',
              optionD: String(q.optionD || '').trim() || '-',
              correctOption: ['A', 'B', 'C', 'D'].includes(
                String(q.correctOption || '').toUpperCase()
              )
                ? String(q.correctOption).toUpperCase()
                : 'A',
            }));
        }
      } catch {
        return NextResponse.json(
          { error: "Test savollari formati noto'g'ri" },
          { status: 400 }
        );
      }

      if (parsedQuestions.length === 0) {
        return NextResponse.json(
          { error: "Onlayn test uchun kamida 1 ta savol qo'shing" },
          { status: 400 }
        );
      }
    }

    let attachment: {
      attachmentName?: string;
      attachmentPath?: string;
      attachmentSize?: number;
      attachmentMime?: string;
    } = {};

    if (file instanceof File && file.size > 0) {
      try {
        const saved = await saveCenterUpload(user.centerId, file);
        attachment = {
          attachmentName: saved.fileName,
          attachmentPath: saved.filePath,
          attachmentSize: saved.fileSize,
          attachmentMime: saved.mimeType,
        };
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

    const assignment = await prisma.assignment.create({
      data: {
        centerId: user.centerId,
        groupId: group.id,
        teacherId: user.id,
        type,
        title,
        description,
        dueDate,
        timeLimitMin,
        externalUrl,
        ...attachment,
        ...(type === 'QUIZ'
          ? {
              questions: {
                create: parsedQuestions.map((q, idx) => ({
                  centerId: user.centerId!,
                  orderIndex: idx,
                  questionText: q.questionText,
                  optionA: q.optionA,
                  optionB: q.optionB,
                  optionC: q.optionC,
                  optionD: q.optionD,
                  correctOption: q.correctOption,
                })),
              },
            }
          : {}),
      },
      include: {
        questions: { orderBy: { orderIndex: 'asc' } },
      },
    });

    return NextResponse.json({ assignment }, { status: 201 });
  } catch (error) {
    console.error('Create assignment error:', error);
    return NextResponse.json(
      { error: 'Vazifa yaratishda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'assignments:manage')) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id') || '';
  if (!id) {
    return NextResponse.json({ error: 'ID kerak' }, { status: 400 });
  }

  await prisma.assignment.deleteMany({
    where: {
      id,
      centerId: user.centerId,
      ...(user.role === 'TEACHER' ? { teacherId: user.id } : {}),
    },
  });

  return NextResponse.json({ ok: true });
}
