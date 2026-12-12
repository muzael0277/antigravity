import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    const centerId = user.centerId;
    const body = await req.json();
    const action = body.action;

    if (!action || typeof action !== 'object') {
      return NextResponse.json({ error: "Noto'g'ri amal" }, { status: 400 });
    }

    // 1. Onlayn testni bazaga saqlash
    if (action.type === 'CREATE_QUIZ') {
      if (!hasPermission(user.role, 'assignments:manage')) {
        return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
      }
      const groupId = String(action.groupId || '');
      const title = String(action.title || '').trim();
      const questions = Array.isArray(action.questions) ? action.questions : [];

      if (!groupId || !title || questions.length === 0) {
        return NextResponse.json(
          { error: 'Guruh, sarlavha va savollar kerak' },
          { status: 400 }
        );
      }

      const group = await prisma.group.findFirst({
        where: {
          id: groupId,
          centerId,
          ...(user.role === 'TEACHER' ? { teacherId: user.id } : {}),
        },
        select: { id: true },
      });
      if (!group) {
        return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
      }

      const created = await prisma.assignment.create({
        data: {
          centerId,
          groupId: group.id,
          teacherId: user.id,
          type: 'QUIZ',
          title,
          description: action.description ? String(action.description).trim() : null,
          timeLimitMin: Number(action.timeLimitMin) > 0 ? Number(action.timeLimitMin) : 15,
          questions: {
            create: questions.map(
              (
                q: {
                  questionText?: string;
                  optionA?: string;
                  optionB?: string;
                  optionC?: string;
                  optionD?: string;
                  correctOption?: string;
                },
                idx: number
              ) => ({
                centerId,
                orderIndex: idx,
                questionText: String(q.questionText || '').trim(),
                optionA: String(q.optionA || '').trim() || 'A',
                optionB: String(q.optionB || '').trim() || 'B',
                optionC: String(q.optionC || '').trim() || 'C',
                optionD: String(q.optionD || '').trim() || 'D',
                correctOption: ['A', 'B', 'C', 'D'].includes(
                  String(q.correctOption || '').toUpperCase()
                )
                  ? String(q.correctOption).toUpperCase()
                  : 'A',
              })
            ),
          },
        },
        select: { id: true, title: true },
      });

      return NextResponse.json({
        ok: true,
        message: `"${created.title}" onlayn testi guruhga muvaffaqiyatli joylandi!`,
        redirect: '/dashboard/assignments',
      });
    }

    // 2. Direktor buyrug'ini yuborish
    if (action.type === 'CREATE_ORDER') {
      if (!hasPermission(user.role, 'orders:manage')) {
        return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
      }
      const title = String(action.title || '').trim();
      const orderBody = String(action.body || '').trim();
      if (!title || !orderBody) {
        return NextResponse.json(
          { error: 'Sarlavha va matn kerak' },
          { status: 400 }
        );
      }

      const order = await prisma.directorOrder.create({
        data: {
          centerId,
          createdById: user.id,
          title,
          body: orderBody,
        },
        select: { id: true, title: true },
      });

      return NextResponse.json({
        ok: true,
        message: `"${order.title}" buyrug'i barcha xodimlarga yuborildi!`,
        redirect: '/dashboard/orders',
      });
    }

    return NextResponse.json({ error: "Noma'lum amal" }, { status: 400 });
  } catch (error) {
    console.error('AI execute error:', error);
    return NextResponse.json(
      { error: 'Amalni bajarishda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}
