import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { CONTACT_STATUSES } from '@/lib/billing';
import { todayYmd } from '@/lib/billing-service';
import { isAgingKey, parseContactInput } from '@/lib/debt-aging';
import { listDebtorsCrm, logContact } from '@/lib/debt-collection-service';

/**
 * Qarzdorlar ro'yxati (CRM): ?q=&groupId=&teacherId=&status=&responsibleId=(id|NONE)&bucket=&followUp=due|broken
 * Eski maydonlar (rows, count, totalDebt, groups, teachers) saqlangan; yangilari qo'shilgan.
 */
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
  const status = searchParams.get('status') || undefined;
  if (status && !CONTACT_STATUSES.includes(status as (typeof CONTACT_STATUSES)[number])) {
    return NextResponse.json({ error: "Bog'lanish holati noto'g'ri" }, { status: 400 });
  }
  const bucket = searchParams.get('bucket') || undefined;
  if (bucket && !isAgingKey(bucket)) {
    return NextResponse.json({ error: "Qarz yoshi oralig'i noto'g'ri" }, { status: 400 });
  }
  const followUp = searchParams.get('followUp') || undefined;
  if (followUp && followUp !== 'due' && followUp !== 'broken') {
    return NextResponse.json({ error: "Filtr noto'g'ri" }, { status: 400 });
  }
  const [result, groups, teachers] = await Promise.all([
    listDebtorsCrm(centerId, {
      q: searchParams.get('q') || undefined,
      groupId: searchParams.get('groupId') || undefined,
      teacherId: searchParams.get('teacherId') || undefined,
      status,
      responsibleId: searchParams.get('responsibleId') || undefined,
      bucket: bucket && isAgingKey(bucket) ? bucket : undefined,
      followUp: followUp as 'due' | 'broken' | undefined,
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

/**
 * Bog'lanishni saqlash (eski mijozlar bilan mos: studentId + contactStatus + note).
 * Har saqlash tarixga yangi qator qo'shadi; yangi maydonlar: channel, promisedDate, promisedAmount, nextContactAt, responsibleId.
 */
export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'debtors', 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const studentId = String(body.studentId || '');
    if (!studentId) {
      return NextResponse.json({ error: "O'quvchini tanlang" }, { status: 400 });
    }
    const parsed = parseContactInput(body, CONTACT_STATUSES, todayYmd());
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const res = await logContact(user.centerId, user.id, studentId, parsed.data);
    if (res === null) return NextResponse.json({ error: "O'quvchi topilmadi" }, { status: 404 });
    if (res === 'BAD_RESPONSIBLE') return NextResponse.json({ error: "Mas'ul xodim noto'g'ri" }, { status: 400 });
    audit(user, {
      section: 'debtors',
      action: res.before ? 'UPDATE' : 'CREATE',
      entityType: 'DebtorNote',
      entityId: res.note.id,
      summary: `Qarzdor bilan bog'lanish: ${res.student.fullName} (${res.note.contactStatus})`,
      before: res.before
        ? { contactStatus: res.before.contactStatus, note: res.before.note, responsibleId: res.before.responsibleId }
        : null,
      after: {
        contactStatus: res.note.contactStatus,
        note: res.note.note,
        channel: parsed.data.channel,
        promisedDate: res.note.promisedDate,
        nextContactAt: res.note.nextContactAt,
        responsibleId: res.note.responsibleId,
      },
    });
    return NextResponse.json({ note: res.note, contact: res.contact });
  } catch (error) {
    console.error('Debtor note error:', error);
    return NextResponse.json({ error: 'Saqlashda xatolik' }, { status: 500 });
  }
}
