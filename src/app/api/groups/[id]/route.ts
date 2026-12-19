import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { courseInCenter, roomInCenter, userInCenter } from '@/lib/tenant';
import { checkGroupScheduleRules, memberCount } from '@/lib/group-schedule-service';
import {
  effectiveSchedule,
  parseCapacity,
  parseGroupDates,
  parseWeeklySchedule,
  scheduleFromLegacy,
  summarizeSchedule,
  type WeeklySchedule,
} from '@/lib/group-schedule';
import type { Prisma } from '@prisma/client';
import { parseGroupPricing } from '@/lib/billing';
import { parseCycleInput } from '@/lib/billing-cycles';
import { groupPriceWarnings, type PricingSnapshot } from '@/lib/pricing-rules';
import { priceConfirmResponse } from '@/lib/price-guard';
import { priceChangeReason, recordPriceChanges } from '@/lib/price-history';

const groupInclude = {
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
} as const;

/** Guruhni tahrirlash yoki arxivlash (isActive) */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'groups', 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const { id } = await context.params;
    const group = await prisma.group.findFirst({
      where: { id, centerId: user.centerId },
      select: {
        id: true,
        name: true,
        courseId: true,
        teacherId: true,
        roomId: true,
        daysOfWeek: true,
        startTime: true,
        endTime: true,
        isActive: true,
        pricingType: true,
        price: true,
        packageLessons: true,
        scheduleJson: true,
        startDate: true,
        endDate: true,
        capacity: true,
        assistantTeacherId: true,
        academicStatus: true,
      },
    });
    if (!group) {
      return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
    }

    const body = await req.json();
    const data: {
      name?: string;
      courseId?: string;
      teacherId?: string;
      roomId?: string | null;
      daysOfWeek?: string;
      startTime?: string;
      endTime?: string;
      isActive?: boolean;
      pricingType?: 'MONTHLY' | 'PER_LESSON' | 'PACKAGE' | null;
      price?: number | null;
      packageLessons?: number | null;
      billingCycle?: string | null;
      cycleLength?: number | null;
      billingDay?: number | null;
      scheduleJson?: Prisma.InputJsonValue;
      startDate?: string | null;
      endDate?: string | null;
      capacity?: number | null;
      assistantTeacherId?: string | null;
      academicStatus?: 'PLANNED' | 'ACTIVE';
      graduatedOn?: string | null;
    } = {};

    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) return NextResponse.json({ error: 'Guruh nomini kiriting' }, { status: 400 });
      data.name = name.slice(0, 120);
    }
    if (body.courseId !== undefined) {
      const courseId = String(body.courseId);
      if (!(await courseInCenter(courseId, user.centerId))) {
        return NextResponse.json({ error: 'Kurs topilmadi' }, { status: 400 });
      }
      data.courseId = courseId;
    }
    if (body.teacherId !== undefined) {
      const teacherId = String(body.teacherId);
      if (!(await userInCenter(teacherId, user.centerId, 'TEACHER'))) {
        return NextResponse.json({ error: "O'qituvchi topilmadi" }, { status: 400 });
      }
      data.teacherId = teacherId;
    }
    if (body.roomId !== undefined) {
      const roomId = body.roomId ? String(body.roomId) : null;
      if (roomId && !(await roomInCenter(roomId, user.centerId))) {
        return NextResponse.json({ error: 'Xona topilmadi' }, { status: 400 });
      }
      data.roomId = roomId;
    }
    // Jadval: yangi format (`schedule`) yoki eski format (kunlar va/yoki bitta vaqt)
    const currentSchedule: WeeklySchedule = effectiveSchedule(group);
    let nextSchedule: WeeklySchedule = currentSchedule;
    if (body.schedule !== undefined && body.schedule !== null) {
      const parsed = parseWeeklySchedule(body.schedule);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      nextSchedule = parsed.data;
    } else if (body.daysOfWeek !== undefined || body.startTime !== undefined || body.endTime !== undefined) {
      const parsed = parseWeeklySchedule(
        scheduleFromLegacy(
          String(body.daysOfWeek ?? group.daysOfWeek),
          String(body.startTime ?? group.startTime),
          String(body.endTime ?? group.endTime)
        )
      );
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      nextSchedule = parsed.data;
    }
    if (nextSchedule !== currentSchedule) {
      const summary = summarizeSchedule(nextSchedule);
      data.scheduleJson = nextSchedule as unknown as Prisma.InputJsonValue;
      data.daysOfWeek = summary.daysOfWeek;
      data.startTime = summary.startTime;
      data.endTime = summary.endTime;
    }
    if (body.startDate !== undefined || body.endDate !== undefined) {
      const d = parseGroupDates(
        body.startDate !== undefined ? body.startDate : group.startDate,
        body.endDate !== undefined ? body.endDate : group.endDate
      );
      if (!d.ok) return NextResponse.json({ error: d.error }, { status: 400 });
      data.startDate = d.data.startDate;
      data.endDate = d.data.endDate;
    }
    if (body.capacity !== undefined) {
      const cap = parseCapacity(body.capacity);
      if (!cap.ok) return NextResponse.json({ error: cap.error }, { status: 400 });
      if (cap.data !== null) {
        const count = await memberCount(group.id);
        if (cap.data < count) {
          return NextResponse.json(
            { error: `Guruhda hozir ${count} ta o'quvchi bor — sig'im bundan kam bo'lmasin` },
            { status: 409 }
          );
        }
      }
      data.capacity = cap.data;
    }
    if (body.assistantTeacherId !== undefined) {
      const assistantId = body.assistantTeacherId ? String(body.assistantTeacherId) : null;
      if (assistantId) {
        if (assistantId === (data.teacherId ?? group.teacherId)) {
          return NextResponse.json({ error: "Yordamchi o'qituvchi asosiy o'qituvchidan boshqa bo'lsin" }, { status: 400 });
        }
        if (!(await userInCenter(assistantId, user.centerId, 'TEACHER'))) {
          return NextResponse.json({ error: "Yordamchi o'qituvchi topilmadi" }, { status: 400 });
        }
      }
      data.assistantTeacherId = assistantId;
    }
    if (body.academicStatus !== undefined) {
      if (body.academicStatus !== 'PLANNED' && body.academicStatus !== 'ACTIVE') {
        return NextResponse.json(
          { error: "Holat faqat 'Rejalashtirilgan' yoki 'Davom etmoqda' bo'lishi mumkin; bitirish alohida amal" },
          { status: 400 }
        );
      }
      data.academicStatus = body.academicStatus;
      if (group.academicStatus === 'GRADUATED') {
        data.graduatedOn = null;
        // Bitirishda qo'yilgan tugash sanasi qayta ochilganda dars kunlarini to'sib qo'ymasin
        if (body.endDate === undefined) data.endDate = null;
      }
    }
    if (body.isActive !== undefined) data.isActive = Boolean(body.isActive);
    // Narxni guruhda qayta belgilash (faqat keyingi hisoblarga ta'sir qiladi)
    if (body.pricingType !== undefined || body.price !== undefined || body.packageLessons !== undefined) {
      const pricing = parseGroupPricing(body);
      if (!pricing.ok) return NextResponse.json({ error: pricing.error }, { status: 400 });
      if (body.pricingType !== undefined) data.pricingType = pricing.data.pricingType;
      if (body.price !== undefined) data.price = pricing.data.price;
      if (body.packageLessons !== undefined) data.packageLessons = pricing.data.packageLessons;
    }

    // Hisoblash davri (faqat keyingi hisoblarga ta'sir qiladi; avval hisoblangan davrlar takrorlanmaydi)
    if (body.billingCycle !== undefined || body.cycleLength !== undefined || body.billingDay !== undefined) {
      const cycle = parseCycleInput(body);
      if (!cycle.ok) return NextResponse.json({ error: cycle.error }, { status: 400 });
      data.billingCycle = cycle.data.billingCycle;
      data.cycleLength = cycle.data.cycleLength;
      data.billingDay = cycle.data.billingDay;
    }

    // Faol guruh uchun nom takrorlanishi va jadval to'qnashuvini tekshirish
    const willBeActive = data.isActive ?? group.isActive;
    const merged = {
      name: data.name ?? group.name,
      teacherId: data.teacherId ?? group.teacherId,
      roomId: data.roomId !== undefined ? data.roomId : group.roomId,
      schedule: nextSchedule,
      startDate: data.startDate !== undefined ? data.startDate : group.startDate,
      endDate: data.endDate !== undefined ? data.endDate : group.endDate,
    };
    // Nom takrorlanishi har doim tekshiriladi; jadval to'qnashuvi faqat faol guruh uchun
    if (willBeActive || data.name !== undefined) {
      const ruleError = await checkGroupScheduleRules({
        centerId: user.centerId,
        excludeId: group.id,
        ...merged,
        checkSchedule: willBeActive,
      });
      if (ruleError) {
        return NextResponse.json({ error: ruleError }, { status: 409 });
      }
    }

    // Narx, narx turi yoki kurs o'zgarganda: shubhali narx (0, "260" ← 260 000, 10 barobar farq)
    // aniq tasdiqlanmaguncha saqlanmaydi. Narx o'zgarmasa eski narx uchun qayta so'ralmaydi.
    const prevPricing: PricingSnapshot = {
      pricingType: group.pricingType,
      price: group.price,
      packageLessons: group.packageLessons,
    };
    const courseChanged = data.courseId !== undefined && data.courseId !== group.courseId;
    if (courseChanged || data.pricingType !== undefined || data.price !== undefined) {
      const course = await prisma.course.findFirst({
        where: { id: data.courseId ?? group.courseId, centerId: user.centerId },
        select: {
          pricingType: true,
          monthlyFee: true,
          lessonPrice: true,
          packagePrice: true,
          packageLessons: true,
        },
      });
      if (course) {
        const confirm = priceConfirmResponse(
          groupPriceWarnings({
            course,
            next: {
              pricingType: data.pricingType !== undefined ? data.pricingType : group.pricingType,
              price: data.price !== undefined ? data.price : group.price,
              packageLessons: data.packageLessons !== undefined ? data.packageLessons : group.packageLessons,
            },
            prev: { pricingType: group.pricingType, price: group.price, packageLessons: group.packageLessons },
            courseChanged,
          }),
          body
        );
        if (confirm) return confirm;
      }
    }

    const beforeRow = await prisma.group.findUnique({ where: { id: group.id } });
    // Narx tarixi: faqat so'rovda kelgan narx maydonlari solishtiriladi
    const changedPricing: PricingSnapshot = {};
    if (data.pricingType !== undefined) changedPricing.pricingType = data.pricingType;
    if (data.price !== undefined) changedPricing.price = data.price;
    if (data.packageLessons !== undefined) changedPricing.packageLessons = data.packageLessons;
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.group.update({
        where: { id: group.id },
        data,
        include: groupInclude,
      });
      await recordPriceChanges(tx, {
        centerId: user.centerId!,
        entityType: 'GROUP',
        entityId: group.id,
        entityName: row.name,
        before: prevPricing,
        after: changedPricing,
        reason: priceChangeReason(body),
        actor: user,
      });
      return row;
    });
    audit(user, {
      section: 'groups',
      action: 'UPDATE',
      entityType: 'Group',
      entityId: group.id,
      summary: `Guruh o'zgartirildi: ${updated.name}`,
      before: beforeRow,
      after: data,
    });
    return NextResponse.json({ group: updated });
  } catch (error) {
    console.error('Update group error:', error);
    return NextResponse.json({ error: 'Guruhni yangilashda xatolik' }, { status: 500 });
  }
}

/** Guruhni butunlay o'chirish (davomat va vazifalari ham o'chadi) */
export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'groups', 'archive'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const { id } = await context.params;
    const old = await prisma.group.findFirst({ where: { id, centerId: user.centerId } });
    const { count } = await prisma.group.deleteMany({ where: { id, centerId: user.centerId } });
    if (count === 0) {
      return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
    }
    audit(user, {
      section: 'groups',
      action: 'DELETE',
      entityType: 'Group',
      entityId: id,
      summary: `Guruh o'chirildi: ${old?.name ?? id}`,
      before: old,
      ignore: ['id', 'centerId'],
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Delete group error:', error);
    return NextResponse.json({ error: "Guruhni o'chirishda xatolik" }, { status: 500 });
  }
}
