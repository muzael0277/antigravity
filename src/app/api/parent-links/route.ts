import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  if (!hasPermission(user.role, 'users:view')) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const links = await prisma.parentStudent.findMany({
    where: { centerId: user.centerId },
    include: {
      parent: { select: { id: true, fullName: true, phone: true } },
      student: { select: { id: true, fullName: true, phone: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  return NextResponse.json({ links });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!hasPermission(user.role, 'users:create')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();
    const parentId = String(body.parentId || '');
    const studentId = String(body.studentId || '');

    if (!parentId || !studentId) {
      return NextResponse.json(
        { error: "Ota-ona va o'quvchini tanlang" },
        { status: 400 }
      );
    }

    const [parent, student] = await Promise.all([
      prisma.user.findFirst({
        where: { id: parentId, centerId: user.centerId, role: 'PARENT' },
      }),
      prisma.user.findFirst({
        where: { id: studentId, centerId: user.centerId, role: 'STUDENT' },
      }),
    ]);

    if (!parent || !student) {
      return NextResponse.json(
        { error: "Ota-ona yoki o'quvchi topilmadi" },
        { status: 404 }
      );
    }

    const already = await prisma.parentStudent.findUnique({
      where: { parentId_studentId: { parentId, studentId } },
      select: { id: true },
    });
    if (already) {
      return NextResponse.json({ error: "Bu ota-ona va o'quvchi allaqachon bog'langan" }, { status: 409 });
    }

    const link = await prisma.parentStudent.create({
      data: {
        centerId: user.centerId,
        parentId,
        studentId,
      },
      include: {
        parent: { select: { id: true, fullName: true, phone: true } },
        student: { select: { id: true, fullName: true, phone: true } },
      },
    });

    return NextResponse.json({ link }, { status: 201 });
  } catch (error) {
    console.error('Parent link error:', error);
    return NextResponse.json(
      { error: "Bog'lashda xatolik yuz berdi" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  if (!hasPermission(user.role, 'users:create')) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'id kerak' }, { status: 400 });
  }

  await prisma.parentStudent.deleteMany({
    where: { id, centerId: user.centerId },
  });

  return NextResponse.json({ ok: true });
}
