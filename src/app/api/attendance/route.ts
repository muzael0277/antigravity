import { NextRequest, NextResponse, after } from 'next/server';
import { onAbsences } from '@/lib/messages';
import { AttendanceStatus, HomeworkGrade } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { isDateString, localDateString, tashkentNow } from '@/lib/dates';
import { onAttendanceSaved, todayYmd } from '@/lib/billing-service';
import { addDays } from '@/lib/billing';

/** O'qituvchi davomatni necha kun orqaga o'zgartira oladi (darsbay narxda bu hisobga ta'sir qiladi) */
const TEACHER_BACKDATE_DAYS = 14;

/** O'qituvchi o'z guruhlari va shu kuni o'zi o'rinbosar (yoki dars o'qituvchisi) bo'lgan guruhlar bilan ishlaydi */
const teacherGroups = (teacherId: string, date: string) => ({
  OR: [
    { teacherId },
    {
      exceptions: {
        some: { teacherId, OR: [{ date, type: { in: ['REPLACEMENT', 'EXTRA', 'MAKEUP'] } }, { newDate: date, type: 'RESCHEDULED' }] },
      },
    },
  ],
});

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  if (!(await can(user, 'attendance', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const groupId = searchParams.get('groupId');
  const rawDate = searchParams.get('date');
  const lessonDate = isDateString(rawDate)
    ? rawDate
    : localDateString(tashkentNow());

  const groups = await prisma.group.findMany({
    where:
      user.role === 'TEACHER'
        ? { centerId: user.centerId, isActive: true, ...teacherGroups(user.id, lessonDate) }
        : { centerId: user.centerId, isActive: true },
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      daysOfWeek: true,
      startTime: true,
      endTime: true,
      course: { select: { name: true } },
    },
  });

  if (!groupId) {
    return NextResponse.json({ groups, lesson: null, students: [] });
  }

  const group = await prisma.group.findFirst({
    where: {
      id: groupId,
      centerId: user.centerId,
      ...(user.role === 'TEACHER' ? teacherGroups(user.id, lessonDate) : {}),
    },
    include: {
      students: {
        include: {
          student: { select: { id: true, fullName: true, phone: true } },
        },
        orderBy: { student: { fullName: 'asc' } },
      },
    },
  });

  if (!group) {
    return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
  }

  const lesson = await prisma.lessonSession.findUnique({
    where: {
      groupId_lessonDate: { groupId, lessonDate },
    },
    include: {
      attendances: true,
    },
  });

  return NextResponse.json({
    groups,
    lesson,
    students: group.students.map((s) => s.student),
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!(await can(user, 'attendance', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();
    const groupId = String(body.groupId || '');
    const lessonDate = String(body.lessonDate || '');
    const topic = body.topic ? String(body.topic).trim() : null;
    const homeworkText = body.homeworkText ? String(body.homeworkText).trim() : null;
    const records = Array.isArray(body.records) ? body.records : [];

    if (!groupId || !isDateString(lessonDate)) {
      return NextResponse.json(
        { error: "Guruh va dars sanasini (YYYY-MM-DD) to'g'ri kiriting" },
        { status: 400 }
      );
    }

    const today = todayYmd();
    if (lessonDate > today) {
      return NextResponse.json({ error: "Kelajakdagi sanaga davomat qo'yib bo'lmaydi" }, { status: 400 });
    }
    if (user.role === 'TEACHER' && lessonDate < addDays(today, -TEACHER_BACKDATE_DAYS)) {
      return NextResponse.json(
        { error: `O'qituvchi ${TEACHER_BACKDATE_DAYS} kundan eski davomatni o'zgartira olmaydi. Administratorga murojaat qiling` },
        { status: 403 }
      );
    }

    const group = await prisma.group.findFirst({
      where: {
        id: groupId,
        centerId: user.centerId,
        ...(user.role === 'TEACHER' ? teacherGroups(user.id, lessonDate) : {}),
      },
      include: {
        students: { select: { studentId: true } },
      },
    });

    if (!group) {
      return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
    }

    const enrolledIds = new Set(group.students.map((s) => s.studentId));
    const centerId = user.centerId;

    // Oldingi holat — ota-onaga faqat holat o'zgarganda xabar yuboriladi
    const previous = new Map(
      (
        await prisma.attendance.findMany({
          where: { lesson: { groupId, lessonDate } },
          select: { studentId: true, status: true },
        })
      ).map((a) => [a.studentId, a.status])
    );
    const toNotify: { studentId: string; status: AttendanceStatus }[] = [];
    const saved: { studentId: string; status: AttendanceStatus; excused: boolean }[] = [];

    const savedLesson = await prisma.$transaction(async (tx) => {
      const lesson = await tx.lessonSession.upsert({
        where: {
          groupId_lessonDate: { groupId, lessonDate },
        },
        update: { topic, homeworkText },
        create: {
          centerId,
          groupId,
          lessonDate,
          topic,
          homeworkText,
        },
      });

      for (const rec of records) {
        const studentId = String(rec.studentId || '');
        if (!studentId || !enrolledIds.has(studentId)) continue;

        const status: AttendanceStatus = ['PRESENT', 'ABSENT', 'LATE'].includes(
          rec.status
        )
          ? rec.status
          : 'PRESENT';

        let score: number | null = null;
        if (rec.score !== null && rec.score !== undefined && rec.score !== '') {
          const parsed = Number(rec.score);
          if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 10) {
            score = Math.round(parsed);
          }
        }

        const homeworkGrade: HomeworkGrade | null = [
          'EXCELLENT',
          'GOOD',
          'UNSATISFACTORY',
        ].includes(rec.homeworkGrade)
          ? rec.homeworkGrade
          : null;

        const excused = status === 'ABSENT' && rec.excused === true;

        saved.push({ studentId, status, excused });
        if (status !== 'PRESENT' && previous.get(studentId) !== status) {
          toNotify.push({ studentId, status });
        }

        await tx.attendance.upsert({
          where: {
            lessonId_studentId: { lessonId: lesson.id, studentId },
          },
          update: {
            status,
            excused,
            score,
            homeworkGrade,
            comment: rec.comment ? String(rec.comment).trim() : null,
          },
          create: {
            centerId,
            lessonId: lesson.id,
            studentId,
            status,
            excused,
            score,
            homeworkGrade,
            comment: rec.comment ? String(rec.comment).trim() : null,
          },
        });
      }

      return lesson;
    });

    if (toNotify.length > 0) {
      after(() =>
        onAbsences({ centerId, groupId, groupName: group.name, lessonDate, items: toNotify })
      );
    }

    // Darsbay / paket narxli guruhlarda hisob yoziladi (xato davomatni saqlashga to'sqinlik qilmaydi,
    // yozilmay qolgan hisobni keyingi avtomatik hisoblash to'ldiradi)
    try {
      await onAttendanceSaved(centerId, groupId, lessonDate, saved);
    } catch (billingError) {
      console.error('Attendance billing error:', billingError);
    }

    return NextResponse.json({ lesson: savedLesson, ok: true });
  } catch (error) {
    console.error('Save attendance error:', error);
    return NextResponse.json(
      { error: 'Davomatni saqlashda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}
