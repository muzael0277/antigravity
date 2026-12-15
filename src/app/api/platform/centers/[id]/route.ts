import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { extendPlan, isAllowedMonths, isPaidPlan, isPlatformAdminContact } from '@/lib/plans';
import { centerStatus, deleteDateFrom, DELETE_WAIT_DAYS, purgeConfirmed } from '@/lib/platform-core';
import { centerHasPlatformAdmin, logPlatform } from '@/lib/platform-service';

type Ctx = { params: Promise<{ id: string }> };

const fmt = (d: Date) => d.toISOString().slice(0, 10);

/** Bitta markaz: foydalanuvchilar ro'yxati va platforma amallari tarixi */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const { error } = await requirePlatformAdmin();
  if (error) return error;
  const { id } = await params;
  const center = await prisma.center.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!center) return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  const [users, logs] = await Promise.all([
    prisma.user.findMany({
      where: { centerId: id },
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
      take: 2000,
      select: {
        id: true,
        fullName: true,
        role: true,
        phone: true,
        email: true,
        isActive: true,
        lastSeenAt: true,
        createdAt: true,
        branch: { select: { name: true } },
      },
    }),
    prisma.platformLog.findMany({ where: { centerId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
  ]);
  return NextResponse.json({
    center,
    users: users.map((u) => ({ ...u, platformAdmin: isPlatformAdminContact(u) })),
    logs,
  });
}

/** Markazni bloklash / ochish / o'chirishga qo'yish / tiklash / tarif berish */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { user, error } = await requirePlatformAdmin();
  if (error) return error;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || '');
  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 300) || null : null;

  const center = await prisma.center.findUnique({
    where: { id },
    select: { id: true, name: true, blockedAt: true, deleteAfter: true, plan: true, planExpiresAt: true, trialEndsAt: true },
  });
  if (!center) return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  const now = new Date();

  if (action === 'block' || action === 'scheduleDelete') {
    if (await centerHasPlatformAdmin(id)) {
      return NextResponse.json(
        { error: "Bu markazda platforma egasi bor (o'zingizning markazingiz). Uni bloklab yoki o'chirib bo'lmaydi." },
        { status: 400 }
      );
    }
  }

  if (action === 'block') {
    await prisma.center.update({ where: { id }, data: { blockedAt: center.blockedAt ?? now, blockedReason: reason } });
    await logPlatform(user, { action: 'BLOCK', centerId: id, centerName: center.name, summary: `Bloklandi${reason ? `: ${reason}` : ''}` });
  } else if (action === 'unblock') {
    if (center.deleteAfter) {
      return NextResponse.json({ error: "Markaz o'chirishga qo'yilgan. Avval «Tiklash» ni bosing." }, { status: 400 });
    }
    await prisma.center.update({ where: { id }, data: { blockedAt: null, blockedReason: null } });
    await logPlatform(user, { action: 'UNBLOCK', centerId: id, centerName: center.name, summary: 'Blok olib tashlandi' });
  } else if (action === 'scheduleDelete') {
    const deleteAfter = deleteDateFrom(now);
    await prisma.center.update({
      where: { id },
      data: { blockedAt: center.blockedAt ?? now, blockedReason: reason, deleteAfter },
    });
    await logPlatform(user, {
      action: 'SCHEDULE_DELETE',
      centerId: id,
      centerName: center.name,
      summary: `O'chirishga qo'yildi (${DELETE_WAIT_DAYS} kun, ${fmt(deleteAfter)} dan keyin)${reason ? `: ${reason}` : ''}`,
    });
  } else if (action === 'restore') {
    await prisma.center.update({ where: { id }, data: { blockedAt: null, blockedReason: null, deleteAfter: null } });
    await logPlatform(user, { action: 'RESTORE', centerId: id, centerName: center.name, summary: 'Tiklandi (blok va o\'chirish bekor qilindi)' });
  } else if (action === 'setPlan') {
    const plan = body?.plan;
    const months = Number(body?.months);
    if (plan === 'FREE') {
      await prisma.center.update({ where: { id }, data: { plan: 'FREE', planExpiresAt: null, trialEndsAt: null } });
      await logPlatform(user, { action: 'SET_PLAN', centerId: id, centerName: center.name, summary: 'Tarif: Bepul' });
    } else if (isPaidPlan(plan) && isAllowedMonths(months)) {
      const planExpiresAt = extendPlan(center, plan, months, now);
      await prisma.center.update({ where: { id }, data: { plan, planExpiresAt } });
      await logPlatform(user, {
        action: 'SET_PLAN',
        centerId: id,
        centerName: center.name,
        summary: `Tarif: ${plan}, ${months} oy (${fmt(planExpiresAt)} gacha), to'lovsiz`,
      });
    } else {
      return NextResponse.json({ error: "Tarif yoki muddat noto'g'ri" }, { status: 400 });
    }
  } else {
    return NextResponse.json({ error: "Amal noto'g'ri" }, { status: 400 });
  }

  const fresh = await prisma.center.findUnique({ where: { id }, select: { blockedAt: true, deleteAfter: true } });
  return NextResponse.json({ ok: true, status: fresh ? centerStatus(fresh, now) : null });
}

/** Butunlay o'chirish: faqat o'chirishga qo'yilganiga 30 kun bo'lgan markaz, slug yozib tasdiqlanadi */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const { user, error } = await requirePlatformAdmin();
  if (error) return error;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const center = await prisma.center.findUnique({
    where: { id },
    select: { id: true, name: true, slug: true, blockedAt: true, deleteAfter: true, _count: { select: { users: true } } },
  });
  if (!center) return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  if (centerStatus(center) !== 'DELETE_READY') {
    return NextResponse.json(
      { error: `Butunlay o'chirish faqat o'chirishga qo'yilganidan ${DELETE_WAIT_DAYS} kun o'tgach mumkin` },
      { status: 400 }
    );
  }
  if (await centerHasPlatformAdmin(id)) {
    return NextResponse.json({ error: "Bu markazda platforma egasi bor, uni o'chirib bo'lmaydi" }, { status: 400 });
  }
  if (!purgeConfirmed(center.slug, body?.confirm)) {
    return NextResponse.json({ error: `Tasdiqlash uchun markaz kodini aynan yozing: ${center.slug}` }, { status: 400 });
  }
  await logPlatform(user, {
    action: 'DELETE',
    centerId: id,
    centerName: center.name,
    summary: `Butunlay o'chirildi (${center.slug}, ${center._count.users} foydalanuvchi)`,
  });
  await prisma.center.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
