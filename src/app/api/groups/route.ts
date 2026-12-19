import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { branchInCenter, courseInCenter, roomInCenter, userInCenter } from '@/lib/tenant';
import { checkGroupScheduleRules } from '@/lib/group-schedule-service';
import {
  parseCapacity,
  parseGroupDates,
  parseWeeklySchedule,
  scheduleFromLegacy,
  summarizeSchedule,
  type Parsed,
  type WeeklySchedule,
} from '@/lib/group-schedule';
import type { Prisma } from '@prisma/client';
import { parseGroupPricing } from '@/lib/billing';
import { parseCycleInput } from '@/lib/billing-cycles';
import { limitBlock } from '@/lib/plan-service';
import { groupPriceWarnings } from '@/lib/pricing-rules';
import { priceConfirmResponse } from '@/lib/price-guard';
import { priceChangeReason, recordPriceChanges } from '@/lib/price-history';

const COURSE_PRICING_SELECT = {
  pricingType: true,
  monthlyFee: true,
  lessonPrice: true,
  packagePrice: true,
  packageLessons: true,
} as const;

/** Yangi format (`schedule`) yoki eski format (`daysOfWeek` + `startTime` + `endTime`) */
function readSchedule(body: Record<string, unknown>): Parsed<WeeklySchedule> {
  if (body.schedule !== undefined && body.schedule !== null) return parseWeeklySchedule(body.schedule);
  const daysOfWeek = String(body.daysOfWeek || 'Du-Chor-Ju');
  const startTime = String(body.startTime || '14:00');
  const endTime = String(body.endTime || '16:00');
  return parseWeeklySchedule(scheduleFromLegacy(daysOfWeek, startTime, endTime));
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  if (!(await can(user, 'groups', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const whereClause =
    user.role === 'TEACHER'
      ? { centerId: user.centerId, OR: [{ teacherId: user.id }, { assistantTeacherId: user.id }] }
      : { centerId: user.centerId };

  const [groups, courses, teachers, rooms, branches, students] = await Promise.all([
    prisma.group.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        course: {
          select: {
            id: true,
            name: true,
            monthlyFee: true,
            pricingType: true,
            lessonPrice: true,
            packagePrice: true,
            packageLessons: true,
            billingCycle: true,
            cycleLength: true,
            billingDay: true,
          },
        },
        teacher: { select: { id: true, fullName: true } },
        assistantTeacher: { select: { id: true, fullName: true } },
        room: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        students: {
          include: {
            student: { select: { id: true, fullName: true, phone: true } },
          },
        },
        _count: { select: { waitlist: true } },
      },
    }),
    prisma.course.findMany({
      where: { centerId: user.centerId },
      // Narx maydonlari: guruh formasida kursdan meros narxni ko'rsatish uchun
      select: { id: true, name: true, ...COURSE_PRICING_SELECT },
    }),
    prisma.user.findMany({
      where: { centerId: user.centerId, role: 'TEACHER', isActive: true },
      select: { id: true, fullName: true },
    }),
    prisma.room.findMany({
      where: { centerId: user.centerId },
      select: { id: true, name: true, branchId: true },
    }),
    prisma.branch.findMany({
      where: { centerId: user.centerId },
      select: { id: true, name: true },
    }),
    prisma.user.findMany({
      where: { centerId: user.centerId, role: 'STUDENT', isActive: true },
      select: { id: true, fullName: true, phone: true },
    }),
  ]);

  return NextResponse.json({
    groups,
    courses,
    teachers,
    rooms,
    branches,
    students,
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!(await can(user, 'groups', 'create'))) {
      return NextResponse.json(
        { error: "Sizda guruh yaratish huquqi yo'q" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const name = String(body.name || '').trim();
    const courseId = String(body.courseId || '');
    const teacherId = String(body.teacherId || '');
    const branchId = body.branchId ? String(body.branchId) : user.branchId;
    const roomId = body.roomId ? String(body.roomId) : null;
    const assistantTeacherId = body.assistantTeacherId ? String(body.assistantTeacherId) : null;

    if (!name || !courseId || !teacherId || !branchId) {
      return NextResponse.json(
        { error: "Guruh nomi, kurs, o'qituvchi va filialni tanlang" },
        { status: 400 }
      );
    }

    // Jadval: har bir hafta kuni uchun alohida vaqt (`schedule`) yoki eski format (kunlar + bitta vaqt)
    const sched = readSchedule(body);
    if (!sched.ok) return NextResponse.json({ error: sched.error }, { status: 400 });
    const schedule = sched.data;
    const { daysOfWeek, startTime, endTime } = summarizeSchedule(schedule);
    const dates = parseGroupDates(body.startDate, body.endDate);
    if (!dates.ok) return NextResponse.json({ error: dates.error }, { status: 400 });
    const cap = parseCapacity(body.capacity);
    if (!cap.ok) return NextResponse.json({ error: cap.error }, { status: 400 });
    const academicStatus = body.academicStatus === 'PLANNED' ? 'PLANNED' : 'ACTIVE';
    if (assistantTeacherId && assistantTeacherId === teacherId) {
      return NextResponse.json({ error: "Yordamchi o'qituvchi asosiy o'qituvchidan boshqa bo'lsin" }, { status: 400 });
    }

    const [okBranch, okCourse, okTeacher, okRoom] = await Promise.all([
      branchInCenter(branchId, user.centerId),
      courseInCenter(courseId, user.centerId),
      userInCenter(teacherId, user.centerId, 'TEACHER'),
      roomId ? roomInCenter(roomId, user.centerId) : Promise.resolve(true),
    ]);
    const okAssistant = assistantTeacherId
      ? await userInCenter(assistantTeacherId, user.centerId, 'TEACHER')
      : true;
    if (!okBranch || !okCourse || !okTeacher || !okRoom || !okAssistant) {
      return NextResponse.json(
        { error: "Tanlangan kurs, o'qituvchi, xona yoki filial topilmadi" },
        { status: 400 }
      );
    }

    const blocked = await limitBlock(user.centerId, 'groups');
    if (blocked) return NextResponse.json({ error: blocked, planLimit: true }, { status: 402 });

    const pricing = parseGroupPricing(body);
    if (!pricing.ok) {
      return NextResponse.json({ error: pricing.error }, { status: 400 });
    }
    const cycle = parseCycleInput(body);
    if (!cycle.ok) {
      return NextResponse.json({ error: cycle.error }, { status: 400 });
    }

    const ruleError = await checkGroupScheduleRules({
      centerId: user.centerId,
      name,
      teacherId,
      roomId,
      schedule,
      startDate: dates.data.startDate,
      endDate: dates.data.endDate,
      checkSchedule: true,
    });
    if (ruleError) {
      return NextResponse.json({ error: ruleError }, { status: 409 });
    }

    // Guruh narxi kursnikini bosib o'tadi: shubhali narx (0, "260" ← 260 000, 10 barobar farq)
    // aniq tasdiqlanmaguncha saqlanmaydi
    if (pricing.data.price !== null) {
      const course = await prisma.course.findFirst({
        where: { id: courseId, centerId: user.centerId },
        select: COURSE_PRICING_SELECT,
      });
      if (course) {
        const confirm = priceConfirmResponse(groupPriceWarnings({ course, next: pricing.data }), body);
        if (confirm) return confirm;
      }
    }

    // Guruh va narx tarixi bitta tranzaksiyada: biri yozilmasa ikkinchisi ham yozilmaydi
    const group = await prisma.$transaction(async (tx) => {
      const created = await tx.group.create({
        data: {
          centerId: user.centerId!,
          branchId,
          courseId,
          teacherId,
          roomId: roomId || null,
          name,
          daysOfWeek,
          startTime,
          endTime,
          scheduleJson: schedule as unknown as Prisma.InputJsonValue,
          startDate: dates.data.startDate,
          endDate: dates.data.endDate,
          capacity: cap.data,
          assistantTeacherId,
          academicStatus,
          ...pricing.data,
          ...cycle.data,
        },
        include: {
          course: {
            select: {
              id: true,
              name: true,
              monthlyFee: true,
              pricingType: true,
              lessonPrice: true,
              packagePrice: true,
              packageLessons: true,
              billingCycle: true,
              cycleLength: true,
              billingDay: true,
            },
          },
          teacher: { select: { id: true, fullName: true } },
          assistantTeacher: { select: { id: true, fullName: true } },
          room: { select: { id: true, name: true } },
          branch: { select: { id: true, name: true } },
          students: {
            include: {
              student: { select: { id: true, fullName: true, phone: true } },
            },
          },
          _count: { select: { waitlist: true } },
        },
      });
      await recordPriceChanges(tx, {
        centerId: user.centerId!,
        entityType: 'GROUP',
        entityId: created.id,
        entityName: created.name,
        before: null,
        after: pricing.data,
        reason: priceChangeReason(body) ?? 'Guruh yaratildi',
        actor: user,
      });
      return created;
    });

    audit(user, {
      section: 'groups',
      action: 'CREATE',
      entityType: 'Group',
      entityId: group.id,
      summary: `Guruh yaratildi: ${group.name}`,
      after: {
        name,
        courseId,
        teacherId,
        assistantTeacherId,
        roomId: roomId || null,
        branchId,
        schedule,
        daysOfWeek,
        startTime,
        endTime,
        ...dates.data,
        capacity: cap.data,
        academicStatus,
        ...pricing.data,
      },
    });
    return NextResponse.json({ group }, { status: 201 });
  } catch (error) {
    console.error('Create group error:', error);
    return NextResponse.json(
      { error: 'Guruh yaratishda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}
