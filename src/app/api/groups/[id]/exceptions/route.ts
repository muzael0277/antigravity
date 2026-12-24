import { after, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { escapeHtml, notifyUsers } from '@/lib/telegram';
import { audit } from '@/lib/audit';
import { displayDate, onScheduleChanged, onScheduleChangeRemoved } from '@/lib/messages';
import { roomInCenter, userInCenter } from '@/lib/tenant';
import { addDays, EXCEPTION_LABELS, isYmd, parseExceptionInput, type ExceptionType } from '@/lib/group-schedule';
import {
  exceptionConflicts,
  GROUP_SCHEDULE_SELECT,
  toScheduleGroup,
} from '@/lib/group-schedule-service';
import { todayYmd } from '@/lib/billing-service';

/** Bir martalik dars o'zgarishlari: bekor qilish, ko'chirish, qo'shimcha, qoplash, o'rinbosar o'qituvchi. */

const ONE_PER_DATE: ExceptionType[] = ['CANCELLED', 'RESCHEDULED', 'REPLACEMENT'];

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'groups', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const { id } = await context.params;
  const group = await prisma.group.findFirst({
    where: {
      id,
      centerId: user.centerId,
      ...(user.role === 'TEACHER' ? { OR: [{ teacherId: user.id }, { assistantTeacherId: user.id }] } : {}),
    },
    select: { id: true },
  });
  if (!group) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });

  const sp = new URL(req.url).searchParams;
  const today = todayYmd();
  const fromRaw = sp.get('from');
  const toRaw = sp.get('to');
  const from = isYmd(fromRaw) ? fromRaw : addDays(today, -90);
  const to = isYmd(toRaw) ? toRaw : addDays(today, 365);
  const rows = await prisma.lessonException.findMany({
    where: { groupId: id, centerId: user.centerId, date: { gte: from, lte: to } },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
  });
  return NextResponse.json({ exceptions: rows });
}

/** Menejer va adminlarga: kim kelmadi, o'rniga kim */
async function notifyAbsence(centerId: string, groupName: string, date: string, absentId: string, substituteId: string) {
  const users = await prisma.user.findMany({
    where: { centerId, OR: [{ role: { in: ['ADMIN', 'MANAGER'] } }, { id: { in: [absentId, substituteId] } }] },
    select: { id: true, role: true, fullName: true },
  });
  const name = (id: string) => users.find((u) => u.id === id)?.fullName ?? '—';
  await notifyUsers(
    users.filter((u) => u.role === 'ADMIN' || u.role === 'MANAGER').map((u) => u.id),
    escapeHtml(`${displayDate(date)}, ${groupName}: o'qituvchi ${name(absentId)} kelmadi, o'rniga ${name(substituteId)} tayinlandi. Tabelda belgilang.`)
  );
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'groups', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

    const { id } = await context.params;
    const row = await prisma.group.findFirst({
      where: { id, centerId: user.centerId },
      select: { ...GROUP_SCHEDULE_SELECT, academicStatus: true },
    });
    if (!row) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
    if (!row.isActive || row.academicStatus === 'GRADUATED') {
      return NextResponse.json({ error: "Faol bo'lmagan guruh jadvaliga o'zgarish kiritib bo'lmaydi" }, { status: 409 });
    }
    const group = toScheduleGroup(row);

    const body = await req.json();
    const parsed = parseExceptionInput(body, group.schedule);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const input = parsed.data;

    if (input.teacherId && !(await userInCenter(input.teacherId, user.centerId, 'TEACHER'))) {
      return NextResponse.json({ error: "O'qituvchi topilmadi" }, { status: 400 });
    }
    if (input.roomId && !(await roomInCenter(input.roomId, user.centerId))) {
      return NextResponse.json({ error: 'Xona topilmadi' }, { status: 400 });
    }

    if (ONE_PER_DATE.includes(input.type)) {
      const dup = await prisma.lessonException.findFirst({
        where: { groupId: id, date: input.date, type: { in: ONE_PER_DATE } },
        select: { type: true },
      });
      if (dup) {
        return NextResponse.json(
          { error: `Bu kunga allaqachon "${EXCEPTION_LABELS[dup.type as ExceptionType]}" belgilangan. Avval uni olib tashlang` },
          { status: 409 }
        );
      }
    }

    // O'qituvchi / xona / guruh to'qnashuvi: bekor qilishda yo'q; boshqa turlarda bloklanadi
    if (input.type !== 'CANCELLED') {
      const dates = input.type === 'RESCHEDULED' && input.newDate ? [input.newDate] : [input.date];
      const conflicts = await exceptionConflicts(
        user.centerId,
        group,
        {
          id: 'new',
          groupId: id,
          date: input.date,
          type: input.type,
          newDate: input.newDate,
          start: input.start,
          end: input.end,
          roomId: input.roomId,
          teacherId: input.teacherId,
          reason: input.reason,
        },
        dates
      );
      if (conflicts.length) {
        return NextResponse.json({ error: conflicts[0], conflicts }, { status: 409 });
      }
    }

    const created = await prisma.lessonException.create({
      data: {
        centerId: user.centerId,
        groupId: id,
        date: input.date,
        type: input.type,
        newDate: input.newDate,
        startTime: input.start,
        endTime: input.end,
        roomId: input.roomId,
        teacherId: input.teacherId,
        reason: input.reason,
        createdById: user.id,
        absentTeacherId: input.type === 'REPLACEMENT' && input.teacherId !== group.teacherId ? group.teacherId : null,
      },
    });
    audit(user, {
      section: 'groups',
      action: 'CREATE',
      entityType: 'LessonException',
      entityId: created.id,
      summary: `${EXCEPTION_LABELS[input.type]}: ${row.name}, ${input.date}${input.newDate ? ` → ${input.newDate}` : ''}`,
      after: { groupId: id, ...input },
    });
    const centerId = user.centerId;
    if (created.absentTeacherId) after(() => notifyAbsence(centerId, row.name, created.date, created.absentTeacherId!, created.teacherId!));
    const when = `${displayDate(input.date)}${input.newDate ? ` → ${displayDate(input.newDate)}` : ''}${input.start ? ` ${input.start}` : ''}`;
    after(() => onScheduleChanged({ centerId, groupId: id, groupName: row.name, changeId: created.id, summary: `${EXCEPTION_LABELS[input.type]} (${when})` }));
    return NextResponse.json({ exception: created }, { status: 201 });
  } catch (error) {
    console.error('Lesson exception create error:', error);
    return NextResponse.json({ error: "Dars o'zgarishini saqlashda xatolik" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'groups', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

    const { id } = await context.params;
    const exceptionId = new URL(req.url).searchParams.get('exceptionId');
    if (!exceptionId) return NextResponse.json({ error: 'exceptionId kerak' }, { status: 400 });

    const old = await prisma.lessonException.findFirst({
      where: { id: exceptionId, groupId: id, centerId: user.centerId },
      include: { group: { select: { name: true } } },
    });
    if (!old) return NextResponse.json({ error: "O'zgarish topilmadi" }, { status: 404 });
    await prisma.lessonException.deleteMany({ where: { id: exceptionId, centerId: user.centerId } });
    audit(user, {
      section: 'groups',
      action: 'DELETE',
      entityType: 'LessonException',
      entityId: exceptionId,
      summary: `Dars o'zgarishi olib tashlandi: ${EXCEPTION_LABELS[old.type as ExceptionType] ?? old.type}, ${old.date}`,
      before: old,
      ignore: ['id', 'centerId', 'group'],
    });
    const today = todayYmd();
    if (old.date >= today || (old.newDate && old.newDate >= today)) {
      const centerId = user.centerId;
      const when = `${displayDate(old.date)}${old.newDate ? ` → ${displayDate(old.newDate)}` : ''}`;
      const label = EXCEPTION_LABELS[old.type as ExceptionType] ?? old.type;
      const summary = `${label} (${when}) bekor qilindi, darslar odatdagi jadval bo'yicha`;
      after(() => onScheduleChangeRemoved({ centerId, groupId: id, groupName: old.group.name, changeId: old.id, summary }));
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Lesson exception delete error:', error);
    return NextResponse.json({ error: "O'zgarishni olib tashlashda xatolik" }, { status: 500 });
  }
}
