import { archiveThenDelete } from '@/lib/archive-service';
import { parseCoursePricing } from '@/lib/billing';
import { parseCycleInput } from '@/lib/billing-cycles';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { branchInCenter } from '@/lib/tenant';
import { coursePriceWarnings, coursePricingSnapshot } from '@/lib/pricing-rules';
import { priceConfirmResponse } from '@/lib/price-guard';
import { priceChangeReason, recordPriceChanges } from '@/lib/price-history';

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  // Ro'yxat guruh formalari uchun ham kerak: kurs yoki guruh ko'rish huquqi yetarli
  if (!(await can(user, 'courses', 'view')) && !(await can(user, 'groups', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const courses = await prisma.course.findMany({
    where: { centerId: user.centerId },
    orderBy: { createdAt: 'desc' },
    include: {
      branch: { select: { id: true, name: true } },
      _count: { select: { groups: true } },
    },
  });

  return NextResponse.json({ courses });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!(await can(user, 'courses', 'create'))) {
      return NextResponse.json(
        { error: "Sizda kurs yaratish huquqi yo'q" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const name = String(body.name || '').trim();
    const description = body.description ? String(body.description).trim() : null;
    const monthlyFee = Math.round(Number(body.monthlyFee || 0));
    const durationMonths = Math.min(60, Math.round(Number(body.durationMonths || 3)) || 3);
    const branchId = body.branchId ? String(body.branchId) : user.branchId;

    if (!name || name.length < 2) {
      return NextResponse.json({ error: 'Kurs nomini kiriting' }, { status: 400 });
    }

    if (!Number.isFinite(monthlyFee) || monthlyFee < 0 || monthlyFee > 2_000_000_000) {
      return NextResponse.json({ error: "Oylik narxni to'g'ri kiriting" }, { status: 400 });
    }

    const pricing = parseCoursePricing(body, monthlyFee);
    if (!pricing.ok) {
      return NextResponse.json({ error: pricing.error }, { status: 400 });
    }
    const cycle = parseCycleInput(body);
    if (!cycle.ok) {
      return NextResponse.json({ error: cycle.error }, { status: 400 });
    }

    if (branchId && !(await branchInCenter(branchId, user.centerId))) {
      return NextResponse.json({ error: 'Tanlangan filial topilmadi' }, { status: 400 });
    }

    const sameCourse = await prisma.course.findFirst({
      where: { centerId: user.centerId, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (sameCourse) {
      return NextResponse.json({ error: `"${name}" nomli kurs allaqachon mavjud` }, { status: 409 });
    }

    // Shubhali narx (masalan, "260" ← 260 000) aniq tasdiqlanmaguncha saqlanmaydi
    const next = { monthlyFee, ...pricing.data };
    const confirm = priceConfirmResponse(coursePriceWarnings({ next }), body);
    if (confirm) return confirm;

    // Kurs va narx tarixi bitta tranzaksiyada
    const course = await prisma.$transaction(async (tx) => {
      const created = await tx.course.create({
        data: {
          centerId: user.centerId!,
          branchId: branchId || null,
          name,
          description,
          monthlyFee,
          durationMonths: durationMonths > 0 ? durationMonths : 3,
          ...pricing.data,
          ...cycle.data,
        },
        include: {
          branch: { select: { id: true, name: true } },
          _count: { select: { groups: true } },
        },
      });
      await recordPriceChanges(tx, {
        centerId: user.centerId!,
        entityType: 'COURSE',
        entityId: created.id,
        entityName: created.name,
        before: null,
        after: coursePricingSnapshot(next),
        reason: priceChangeReason(body) ?? 'Kurs yaratildi',
        actor: user,
      });
      return created;
    });

    audit(user, {
      section: 'courses',
      action: 'CREATE',
      entityType: 'Course',
      entityId: course.id,
      summary: `Kurs qo'shildi: ${course.name}`,
      after: course,
      ignore: ['id', 'centerId', 'createdAt', 'branch', '_count'],
    });
    return NextResponse.json({ course }, { status: 201 });
  } catch (error) {
    console.error('Create course error:', error);
    return NextResponse.json(
      { error: 'Kurs yaratishda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'courses', 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();
    const id = String(body.id || '');
    const name = String(body.name || '').trim();
    const monthlyFee = Math.round(Number(body.monthlyFee || 0));
    const durationMonths = Math.min(60, Math.round(Number(body.durationMonths || 3)) || 3);

    if (!name || name.length < 2) {
      return NextResponse.json({ error: 'Kurs nomini kiriting' }, { status: 400 });
    }
    if (!Number.isFinite(monthlyFee) || monthlyFee < 0 || monthlyFee > 2_000_000_000) {
      return NextResponse.json({ error: "Oylik narxni to'g'ri kiriting" }, { status: 400 });
    }

    const pricing = parseCoursePricing(body, monthlyFee);
    if (!pricing.ok) {
      return NextResponse.json({ error: pricing.error }, { status: 400 });
    }
    // Davr faqat yuborilganda o'zgaradi (eski mijozlar yubormasa, sozlama saqlanib qoladi)
    const cycle = body.billingCycle !== undefined ? parseCycleInput(body) : null;
    if (cycle && !cycle.ok) {
      return NextResponse.json({ error: cycle.error }, { status: 400 });
    }

    const sameCourse = await prisma.course.findFirst({
      where: {
        centerId: user.centerId,
        id: { not: id },
        name: { equals: name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (sameCourse) {
      return NextResponse.json({ error: `"${name}" nomli kurs allaqachon mavjud` }, { status: 409 });
    }

    const beforeRow = await prisma.course.findFirst({ where: { id, centerId: user.centerId } });
    if (!beforeRow) {
      return NextResponse.json({ error: 'Kurs topilmadi' }, { status: 404 });
    }

    // Narx o'zgarsa va shubhali bo'lsa (0, "260" ← 260 000, 10 barobar farq) tasdiq talab qilinadi.
    // Narx o'zgarmasa so'ralmaydi. Yangi narx faqat keyingi hisoblarga ta'sir qiladi.
    const next = { monthlyFee, ...pricing.data };
    const confirm = priceConfirmResponse(coursePriceWarnings({ next, prev: beforeRow }), body);
    if (confirm) return confirm;

    const count = await prisma.$transaction(async (tx) => {
      const { count: updatedCount } = await tx.course.updateMany({
        where: { id, centerId: user.centerId! },
        data: {
          name: name.slice(0, 120),
          description: body.description ? String(body.description).trim().slice(0, 1000) : null,
          monthlyFee,
          durationMonths: durationMonths > 0 ? durationMonths : 3,
          ...pricing.data,
          ...(cycle?.ok ? cycle.data : {}),
        },
      });
      if (updatedCount > 0) {
        await recordPriceChanges(tx, {
          centerId: user.centerId!,
          entityType: 'COURSE',
          entityId: id,
          entityName: name,
          before: beforeRow,
          after: coursePricingSnapshot(next),
          reason: priceChangeReason(body),
          actor: user,
        });
      }
      return updatedCount;
    });
    if (count === 0) {
      return NextResponse.json({ error: 'Kurs topilmadi' }, { status: 404 });
    }

    const course = await prisma.course.findUnique({
      where: { id },
      include: {
        branch: { select: { id: true, name: true } },
        _count: { select: { groups: true } },
      },
    });
    audit(user, {
      section: 'courses',
      action: 'UPDATE',
      entityType: 'Course',
      entityId: id,
      summary: `Kurs o'zgartirildi: ${course?.name ?? name}`,
      before: beforeRow,
      after: course,
      ignore: ['id', 'centerId', 'createdAt', 'branch', '_count'],
    });
    return NextResponse.json({ course });
  } catch (error) {
    console.error('Update course error:', error);
    return NextResponse.json({ error: 'Kursni yangilashda xatolik' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'courses', 'archive'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const id = new URL(req.url).searchParams.get('id') || '';
    const course = await prisma.course.findFirst({
      where: { id, centerId: user.centerId },
      include: { _count: { select: { groups: true } } },
    });
    if (!course) {
      return NextResponse.json({ error: 'Kurs topilmadi' }, { status: 404 });
    }
    if (course._count.groups > 0) {
      return NextResponse.json(
        { error: "Bu kursda guruhlar bor. Avval guruhlarni o'chiring." },
        { status: 400 }
      );
    }

    await archiveThenDelete(user, user.centerId, 'COURSE', course, (tx) => tx.course.delete({ where: { id: course.id } }));
    audit(user, {
      section: 'courses',
      action: 'DELETE',
      entityType: 'Course',
      entityId: course.id,
      summary: `Kurs o'chirildi: ${course.name}`,
      before: course,
      ignore: ['id', 'centerId', '_count'],
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Delete course error:', error);
    return NextResponse.json({ error: "Kursni o'chirishda xatolik" }, { status: 500 });
  }
}
