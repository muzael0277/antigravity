import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';

/** Guruh kutish ro'yxati: guruh to'lganda o'quvchilar navbatga qo'yiladi. */

async function loadGroup(id: string, centerId: string, teacherScope: string | null) {
  return prisma.group.findFirst({
    where: {
      id,
      centerId,
      ...(teacherScope ? { OR: [{ teacherId: teacherScope }, { assistantTeacherId: teacherScope }] } : {}),
    },
    select: { id: true, name: true },
  });
}

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'groups', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const { id } = await context.params;
  const group = await loadGroup(id, user.centerId, user.role === 'TEACHER' ? user.id : null);
  if (!group) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });

  const entries = await prisma.groupWaitlist.findMany({
    where: { groupId: id, centerId: user.centerId },
    orderBy: { createdAt: 'asc' },
    include: { student: { select: { id: true, fullName: true, phone: true } } },
  });
  return NextResponse.json({ entries });
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'groups', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

    const { id } = await context.params;
    const body = await req.json();
    const studentId = String(body.studentId || '');
    const note = body.note ? String(body.note).trim().slice(0, 200) : null;
    if (!studentId) return NextResponse.json({ error: "O'quvchini tanlang" }, { status: 400 });

    const [group, student] = await Promise.all([
      loadGroup(id, user.centerId, null),
      prisma.user.findFirst({
        where: { id: studentId, centerId: user.centerId, role: 'STUDENT' },
        select: { id: true, fullName: true, studentStatus: true },
      }),
    ]);
    if (!group || !student) return NextResponse.json({ error: "Guruh yoki o'quvchi topilmadi" }, { status: 404 });
    if (student.studentStatus === 'ARCHIVED') {
      return NextResponse.json({ error: "Arxivdagi o'quvchini navbatga qo'yib bo'lmaydi" }, { status: 409 });
    }

    const member = await prisma.groupStudent.findUnique({
      where: { groupId_studentId: { groupId: id, studentId } },
      select: { id: true },
    });
    if (member) return NextResponse.json({ error: "O'quvchi allaqachon shu guruhda" }, { status: 409 });

    const exists = await prisma.groupWaitlist.findUnique({
      where: { groupId_studentId: { groupId: id, studentId } },
      select: { id: true },
    });
    if (exists) return NextResponse.json({ error: "O'quvchi allaqachon kutish ro'yxatida" }, { status: 409 });

    const entry = await prisma.groupWaitlist.create({
      data: { centerId: user.centerId, groupId: id, studentId, note },
      include: { student: { select: { id: true, fullName: true, phone: true } } },
    });
    audit(user, {
      section: 'groups',
      action: 'CREATE',
      entityType: 'GroupWaitlist',
      entityId: entry.id,
      summary: `Kutish ro'yxatiga qo'shildi: ${student.fullName} → ${group.name}`,
      after: { groupId: id, studentId, note },
    });
    return NextResponse.json({ entry }, { status: 201 });
  } catch (error) {
    console.error('Waitlist add error:', error);
    return NextResponse.json({ error: "Kutish ro'yxatiga qo'shishda xatolik" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'groups', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

    const { id } = await context.params;
    const studentId = new URL(req.url).searchParams.get('studentId');
    if (!studentId) return NextResponse.json({ error: 'studentId kerak' }, { status: 400 });

    const { count } = await prisma.groupWaitlist.deleteMany({
      where: { groupId: id, studentId, centerId: user.centerId },
    });
    if (count === 0) return NextResponse.json({ error: "Kutish ro'yxatida topilmadi" }, { status: 404 });
    audit(user, {
      section: 'groups',
      action: 'DELETE',
      entityType: 'GroupWaitlist',
      entityId: `${id}:${studentId}`,
      summary: `Kutish ro'yxatidan chiqarildi: ${studentId}`,
      before: { groupId: id, studentId },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Waitlist remove error:', error);
    return NextResponse.json({ error: "Kutish ro'yxatidan chiqarishda xatolik" }, { status: 500 });
  }
}
