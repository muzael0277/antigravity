import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { effectivePlan, getPlan, isPlatformAdminContact } from '@/lib/plans';
import { centerStatus, daysSince, isInactive, latestDate } from '@/lib/platform-core';

/** Platforma egasi: barcha markazlar, foydalanuvchilar soni, oxirgi faollik va holati */
export async function GET() {
  const { error } = await requirePlatformAdmin();
  if (error) return error;

  const [centers, userGroups, auditMax, paymentMax, owners] = await Promise.all([
    prisma.center.findMany({
      orderBy: { createdAt: 'desc' },
      take: 1000,
      select: {
        id: true,
        name: true,
        slug: true,
        phone: true,
        address: true,
        createdAt: true,
        plan: true,
        planExpiresAt: true,
        trialEndsAt: true,
        blockedAt: true,
        blockedReason: true,
        deleteAfter: true,
        lastActiveAt: true,
      },
    }),
    prisma.user.groupBy({
      by: ['centerId', 'role'],
      where: { centerId: { not: null } },
      _count: { _all: true },
      _max: { lastSeenAt: true },
    }),
    prisma.auditLog.groupBy({ by: ['centerId'], _max: { createdAt: true } }),
    // Faollik ko'rsatkichi: bekor qilingan to'lovlar hisobga olinmaydi
    prisma.payment.groupBy({ by: ['centerId'], where: { voidedAt: null }, _max: { paidAt: true } }),
    prisma.user.findMany({
      where: { role: 'ADMIN', centerId: { not: null } },
      orderBy: { createdAt: 'asc' },
      select: { centerId: true, fullName: true, phone: true, email: true },
    }),
  ]);

  const now = new Date();
  const counts = new Map<string, Record<string, number>>();
  const seen = new Map<string, Date | null>();
  for (const g of userGroups) {
    if (!g.centerId) continue;
    const c = counts.get(g.centerId) ?? {};
    c[g.role] = g._count._all;
    counts.set(g.centerId, c);
    seen.set(g.centerId, latestDate(seen.get(g.centerId), g._max.lastSeenAt));
  }
  const auditBy = new Map(auditMax.map((a) => [a.centerId, a._max.createdAt]));
  const payBy = new Map(paymentMax.map((p) => [p.centerId, p._max.paidAt]));
  const ownerBy = new Map<string, (typeof owners)[number]>();
  const adminCenter = new Set<string>();
  for (const o of owners) {
    if (!o.centerId) continue;
    if (!ownerBy.has(o.centerId)) ownerBy.set(o.centerId, o);
    if (isPlatformAdminContact(o)) adminCenter.add(o.centerId);
  }

  return NextResponse.json({
    centers: centers.map((c) => {
      const eff = effectivePlan(c, now);
      const lastActive = latestDate(c.lastActiveAt, seen.get(c.id), auditBy.get(c.id), payBy.get(c.id));
      const roleCounts = counts.get(c.id) ?? {};
      const owner = ownerBy.get(c.id);
      return {
        id: c.id,
        name: c.name,
        slug: c.slug,
        phone: c.phone,
        address: c.address,
        createdAt: c.createdAt,
        plan: getPlan(eff.key).name,
        planKey: eff.key,
        planSource: eff.source,
        planUntil: eff.until,
        status: centerStatus(c, now),
        blockedReason: c.blockedReason,
        deleteAfter: c.deleteAfter,
        lastActive,
        inactiveDays: daysSince(lastActive ?? c.createdAt, now),
        inactive: isInactive(lastActive, c.createdAt, now),
        users: Object.values(roleCounts).reduce((a, b) => a + b, 0),
        students: roleCounts.STUDENT ?? 0,
        staff: Object.entries(roleCounts)
          .filter(([r]) => r !== 'STUDENT' && r !== 'PARENT')
          .reduce((a, [, n]) => a + n, 0),
        owner: owner ? { fullName: owner.fullName, phone: owner.phone, email: owner.email } : null,
        protected: adminCenter.has(c.id),
      };
    }),
  });
}
