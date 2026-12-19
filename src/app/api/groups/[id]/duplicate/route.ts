import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { roomInCenter, userInCenter } from '@/lib/tenant';
import { limitBlock } from '@/lib/plan-service';
import { checkGroupScheduleRules, GROUP_SCHEDULE_SELECT, toScheduleGroup } from '@/lib/group-schedule-service';
import { parseGroupDates, parseWeeklySchedule, summarizeSchedule } from '@/lib/group-schedule';

/**
 * Guruhni nusxalash: kurs, o'qituvchi, yordamchi, xona, jadval, sig'im va narx ko'chiriladi;
 * o'quvchilar, to'lovlar, davomat KO'CHIRILMAYDI. Yangi guruh "Rejalashtirilgan" holatida yaratiladi.
 * Body (hammasi ixtiyoriy): name, teacherId, roomId, schedule, startDate, endDate.
 */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'groups', 'create'))) {
      return NextResponse.json({ error: "Sizda guruh yaratish huquqi yo'q" }, { status: 403 });
    }

    const { id } = await context.params;
    const src = await prisma.group.findFirst({
      where: { id, centerId: user.centerId },
      select: {
        ...GROUP_SCHEDULE_SELECT,
        courseId: true,
        capacity: true,
        pricingType: true,
        price: true,
        packageLessons: true,
      },
    });
    if (!src) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });

    const body = await req.json().catch(() => ({}));
    const name = String(body.name || `${src.name} (nusxa)`).trim().slice(0, 120);
    const teacherId = body.teacherId ? String(body.teacherId) : src.teacherId;
    const roomId = body.roomId !== undefined ? (body.roomId ? String(body.roomId) : null) : src.roomId;
    if (!name) return NextResponse.json({ error: 'Guruh nomini kiriting' }, { status: 400 });

    if (!(await userInCenter(teacherId, user.centerId, 'TEACHER'))) {
      return NextResponse.json({ error: "O'qituvchi topilmadi" }, { status: 400 });
    }
    if (roomId && !(await roomInCenter(roomId, user.centerId))) {
      return NextResponse.json({ error: 'Xona topilmadi' }, { status: 400 });
    }

    const base = toScheduleGroup(src);
    let schedule = base.schedule;
    if (body.schedule !== undefined && body.schedule !== null) {
      const parsed = parseWeeklySchedule(body.schedule);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      schedule = parsed.data;
    }
    const dates = parseGroupDates(body.startDate ?? null, body.endDate ?? null);
    if (!dates.ok) return NextResponse.json({ error: dates.error }, { status: 400 });

    const blocked = await limitBlock(user.centerId, 'groups');
    if (blocked) return NextResponse.json({ error: blocked, planLimit: true }, { status: 402 });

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
    if (ruleError) return NextResponse.json({ error: ruleError }, { status: 409 });

    const summary = summarizeSchedule(schedule);
    const created = await prisma.group.create({
      data: {
        centerId: user.centerId,
        branchId: src.branchId,
        courseId: src.courseId,
        teacherId,
        assistantTeacherId: src.assistantTeacherId && src.assistantTeacherId !== teacherId ? src.assistantTeacherId : null,
        roomId,
        name,
        ...summary,
        scheduleJson: schedule as unknown as Prisma.InputJsonValue,
        startDate: dates.data.startDate,
        endDate: dates.data.endDate,
        capacity: src.capacity,
        academicStatus: 'PLANNED',
        pricingType: src.pricingType,
        price: src.price,
        packageLessons: src.packageLessons,
      },
      select: { id: true, name: true },
    });
    audit(user, {
      section: 'groups',
      action: 'CREATE',
      entityType: 'Group',
      entityId: created.id,
      summary: `Guruh nusxalandi: ${src.name} → ${created.name}`,
      after: { sourceGroupId: id, name, teacherId, roomId, startDate: dates.data.startDate, endDate: dates.data.endDate },
    });
    return NextResponse.json({ group: created }, { status: 201 });
  } catch (error) {
    console.error('Duplicate group error:', error);
    return NextResponse.json({ error: 'Guruhni nusxalashda xatolik' }, { status: 500 });
  }
}
