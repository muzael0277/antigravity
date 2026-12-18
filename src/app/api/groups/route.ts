import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { branchInCenter, courseInCenter, roomInCenter, userInCenter } from '@/lib/tenant';
import { checkGroupRules } from '@/lib/group-rules';
import { parseGroupPricing } from '@/lib/billing';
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
      ? { centerId: user.centerId, teacherId: user.id }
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
          },
        },
        teacher: { select: { id: true, fullName: true } },
        room: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        students: {
          include: {
            student: { select: { id: true, fullName: true, phone: true } },
          },
        },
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
    const daysOfWeek = String(body.daysOfWeek || 'Du-Chor-Ju');
    const startTime = String(body.startTime || '14:00');
    const endTime = String(body.endTime || '16:00');

    if (!name || !courseId || !teacherId || !branchId) {
      return NextResponse.json(
        { error: "Guruh nomi, kurs, o'qituvchi va filialni tanlang" },
        { status: 400 }
      );
    }

    const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!timeRe.test(startTime) || !timeRe.test(endTime) || startTime >= endTime) {
      return NextResponse.json(
        { error: "Dars vaqtini to'g'ri kiriting (boshlanish < tugash)" },
        { status: 400 }
      );
    }

    const [okBranch, okCourse, okTeacher, okRoom] = await Promise.all([
      branchInCenter(branchId, user.centerId),
      courseInCenter(courseId, user.centerId),
      userInCenter(teacherId, user.centerId, 'TEACHER'),
      roomId ? roomInCenter(roomId, user.centerId) : Promise.resolve(true),
    ]);
    if (!okBranch || !okCourse || !okTeacher || !okRoom) {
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

    const ruleError = await checkGroupRules({
      centerId: user.centerId,
      name,
      teacherId,
      roomId,
      daysOfWeek,
      startTime,
      endTime,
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
          ...pricing.data,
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
            },
          },
          teacher: { select: { id: true, fullName: true } },
          room: { select: { id: true, name: true } },
          branch: { select: { id: true, name: true } },
          students: {
            include: {
              student: { select: { id: true, fullName: true, phone: true } },
            },
          },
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
      after: { name, courseId, teacherId, roomId: roomId || null, branchId, daysOfWeek, startTime, endTime, ...pricing.data },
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
