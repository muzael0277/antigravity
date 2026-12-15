import { prisma } from '@/lib/prisma';
import {
  effectivePlan,
  exceedsLimit,
  featureErrorMessage,
  getPlan,
  hasFeature,
  limitErrorMessage,
  plansEnabled,
  trialDays,
  type EffectivePlan,
  type Feature,
  type LimitKey,
  type PlanDef,
} from '@/lib/plans';

/** Markaz tarifi (bazadan). Markaz topilmasa Bepul. */
export async function getCenterPlan(centerId: string): Promise<EffectivePlan & { def: PlanDef }> {
  if (!plansEnabled()) return { key: 'PREMIUM', source: 'LEGACY', until: null, def: getPlan('PREMIUM') };
  const center = await prisma.center.findUnique({
    where: { id: centerId },
    select: { plan: true, planExpiresAt: true, trialEndsAt: true },
  });
  const eff = center
    ? effectivePlan(center)
    : ({ key: 'FREE', source: 'FREE', until: null } as EffectivePlan);
  return { ...eff, def: getPlan(eff.key) };
}

export async function centerHasFeature(centerId: string, feature: Feature): Promise<boolean> {
  const { key } = await getCenterPlan(centerId);
  return hasFeature(key, feature);
}

/** Imkoniyat tarifda bo'lmasa, foydalanuvchiga ko'rsatiladigan xato matni; bo'lsa null */
export async function featureBlock(centerId: string, feature: Feature): Promise<string | null> {
  const plan = await getCenterPlan(centerId);
  return hasFeature(plan.key, feature) ? null : featureErrorMessage(plan.def.name, feature);
}

export async function countUsage(centerId: string, limit: LimitKey): Promise<number> {
  switch (limit) {
    case 'students':
      return prisma.user.count({ where: { centerId, role: 'STUDENT', isActive: true } });
    case 'staff':
      return prisma.user.count({
        where: { centerId, isActive: true, role: { notIn: ['STUDENT', 'PARENT'] } },
      });
    case 'branches':
      return prisma.branch.count({ where: { centerId } });
    case 'groups':
      return prisma.group.count({ where: { centerId, isActive: true } });
  }
}

/** Cheklovdan oshsa xato matni, aks holda null */
export async function limitBlock(centerId: string, limit: LimitKey, adding = 1): Promise<string | null> {
  const plan = await getCenterPlan(centerId);
  const max = plan.def.limits[limit];
  if (max === null) return null;
  const current = await countUsage(centerId, limit);
  return exceedsLimit(plan.key, limit, current, adding) ? limitErrorMessage(plan.def.name, limit, max) : null;
}

export async function usageSummary(centerId: string) {
  const [students, staff, branches, groups] = await Promise.all([
    countUsage(centerId, 'students'),
    countUsage(centerId, 'staff'),
    countUsage(centerId, 'branches'),
    countUsage(centerId, 'groups'),
  ]);
  return { students, staff, branches, groups };
}

/** Yangi markaz uchun boshlang'ich tarif maydonlari: Bepul + Premium sinov muddati */
export function newCenterPlanData(now: Date = new Date()): { plan?: string; trialEndsAt?: Date | null } {
  if (!plansEnabled()) return {};
  const days = trialDays();
  return {
    plan: 'FREE',
    trialEndsAt: days > 0 ? new Date(now.getTime() + days * 24 * 60 * 60 * 1000) : null,
  };
}
