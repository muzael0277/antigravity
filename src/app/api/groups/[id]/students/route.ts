import { NextRequest, NextResponse } from 'next/server';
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

    if (!hasPermission(user.role, 'groups:manage')) {
      return NextResponse.json(
        { error: "Sizda guruhga o'quvchi qo'shish huquqi yo'q" },
        { status: 403 }
      );
    }

    const { id: groupId } = await context.params;
    const body = await req.json();
    const studentId = String(body.studentId || '');

    if (!studentId) {
      return NextResponse.json({ error: "O'quvchini tanlang" }, { status: 400 });
    }

    // Guruh va o'quvchi aynan shu markazga (centerId) tegishli ekanligini tekshirish
    const [group, student] = await Promise.all([
      prisma.group.findFirst({
        where: { id: groupId, centerId: user.centerId },
      }),
      prisma.user.findFirst({
        where: { id: studentId, centerId: user.centerId, role: 'STUDENT' },
      }),
    ]);

    if (!group || !student) {
      return NextResponse.json(
        { error: "Guruh yoki o'quvchi topilmadi" },
        { status: 404 }
      );
    }

    const already = await prisma.groupStudent.findUnique({
      where: { groupId_studentId: { groupId, studentId } },
      select: { id: true },
    });
    if (already) {
      return NextResponse.json({ error: "Bu o'quvchi allaqachon shu guruhda" }, { status: 409 });
    }

    const enrollment = await prisma.groupStudent.create({
      data: {
        centerId: user.centerId,
        groupId,
        studentId,
      },
      include: {
        student: { select: { id: true, fullName: true, phone: true } },
      },
    });

    return NextResponse.json({ enrollment }, { status: 201 });
  } catch (error) {
    console.error('Enroll student error:', error);
    return NextResponse.json(
      { error: "O'quvchini guruhga qo'shishda xatolik yuz berdi" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!hasPermission(user.role, 'groups:manage')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const { id: groupId } = await context.params;
    const { searchParams } = new URL(req.url);
    const studentId = searchParams.get('studentId');

    if (!studentId) {
      return NextResponse.json({ error: 'studentId kerak' }, { status: 400 });
    }

    await prisma.groupStudent.deleteMany({
      where: {
        groupId,
        studentId,
        centerId: user.centerId,
      },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Remove student error:', error);
    return NextResponse.json(
      { error: "O'quvchini chiqarishda xatolik" },
      { status: 500 }
    );
  }
}
