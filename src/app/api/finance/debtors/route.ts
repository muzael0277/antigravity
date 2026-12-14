import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { CONTACT_STATUSES, type ContactStatus } from '@/lib/billing';
import { listDebtors } from '@/lib/billing-service';
import { cleanText } from '@/lib/validate';

/** Qarzdorlar ro'yxati: ?q=&groupId=&teacherId= */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!(await can(user, 'debtors', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const { searchParams } = new URL(req.url);
  const centerId = user.centerId;
  const [result, groups, teachers] = await Promise.all([
    listDebtors(centerId, {
      q: searchParams.get('q') || undefined,
      groupId: searchParams.get('groupId') || undefined,
      teacherId: searchParams.get('teacherId') || undefined,
    }),
    prisma.group.findMany({
      where: { centerId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, isActive: true },
    }),
    prisma.user.findMany({
      where: { centerId, role: 'TEACHER' },
      orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true },
    }),
  ]);
  return NextResponse.json({ ...result, groups, teachers });
}

/** Bog'lanish holati va izohni saqlash */
export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'debtors', 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const body = await req.json();
    const studentId = String(body.studentId || '');
    const contactStatus = CONTACT_STATUSES.includes(body.contactStatus)
      ? (body.contactStatus as ContactStatus)
      : null;
    if (!studentId || !contactStatus) {
      return NextResponse.json({ error: "O'quvchi va holatni tanlang" }, { status: 400 });
    }
    const student = await prisma.user.findFirst({
      where: { id: studentId, centerId: user.centerId, role: 'STUDENT' },
      select: { id: true, fullName: true },
    });
    if (!student) {
      return NextResponse.json({ error: "O'quvchi topilmadi" }, { status: 404 });
    }
    const note = cleanText(body.note, 1000);
    const old = await prisma.debtorNote.findUnique({
      where: { centerId_studentId: { centerId: user.centerId, studentId } },
      select: { contactStatus: true, note: true },
    });
    const saved = await prisma.debtorNote.upsert({
      where: { centerId_studentId: { centerId: user.centerId, studentId } },
      update: { contactStatus, note, updatedById: user.id },
      create: { centerId: user.centerId, studentId, contactStatus, note, updatedById: user.id },
    });
    audit(user, {
      section: 'debtors',
      action: old ? 'UPDATE' : 'CREATE',
      entityType: 'DebtorNote',
      entityId: saved.id,
      summary: `Qarzdor izohi: ${student.fullName} (${contactStatus})`,
      before: old,
      after: { contactStatus, note },
    });
    return NextResponse.json({ note: saved });
  } catch (error) {
    console.error('Debtor note error:', error);
    return NextResponse.json({ error: 'Saqlashda xatolik' }, { status: 500 });
  }
}
