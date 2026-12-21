import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { escapeHtml, notifyUsers } from './telegram';
import { tashkentDayStart, tashkentYmd } from './billing';
import {
  availableForBranch, badgesToAward, normalizeGamification, periodStartYmd, pointsCost, rankRows, REDEMPTION_FLOW,
  type Period, type RedemptionAction,
} from './gamify-core';

/**
 * Phase 14 — ball, tanga, nishon va sovg'alar servisi.
 * Balans = yozuvlar yig'indisi. Har o'zgarish bitta tranzaksiyada va o'quvchi bo'yicha advisory-lock ostida:
 * manfiy balans va ikki marta sarflash (parallel so'rov) yo'q.
 */
type Tx = Prisma.TransactionClient;

export class GamifyError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const safe = async (fn: () => Promise<unknown>) => {
  try { await fn(); } catch (e) { console.error('Gamify notify error:', e); }
};

async function lockStudent(tx: Tx, centerId: string, studentId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gamify:${centerId}:${studentId}`}))`;
}

export async function pointsBalance(tx: Tx | typeof prisma, centerId: string, studentId: string): Promise<number> {
  const r = await tx.pointEntry.aggregate({ where: { centerId, studentId }, _sum: { amount: true } });
  return r._sum.amount ?? 0;
}
export async function coinBalance(tx: Tx | typeof prisma, centerId: string, studentId: string): Promise<number> {
  const r = await tx.coinEntry.aggregate({ where: { centerId, studentId }, _sum: { amount: true } });
  return r._sum.amount ?? 0;
}
/** Jami to'plangan (faqat musbat) ball — nishonlar va reyting shundan */
export async function earnedPoints(tx: Tx | typeof prisma, centerId: string, studentId: string): Promise<number> {
  const r = await tx.pointEntry.aggregate({ where: { centerId, studentId, amount: { gt: 0 } }, _sum: { amount: true } });
  return r._sum.amount ?? 0;
}

export async function getConfig(centerId: string) {
  const c = await prisma.center.findUnique({ where: { id: centerId }, select: { gamification: true } });
  return normalizeGamification(c?.gamification);
}

export async function studentInCenter(centerId: string, studentId: string) {
  return prisma.user.findFirst({ where: { id: studentId, centerId, role: 'STUDENT' }, select: { id: true, fullName: true, branchId: true, isActive: true } });
}

/** Ball berish/ayirish (manfiy bo'lsa balansdan oshib ketmaydi). `dedupeKey` takror chaqiruvni bir marta qiladi. */
export async function awardPoints(p: {
  centerId: string; studentId: string; amount: number; reason: string; note?: string | null; createdById?: string | null; dedupeKey?: string | null;
}) {
  const result = await prisma.$transaction(async (tx) => {
    await lockStudent(tx, p.centerId, p.studentId);
    if (p.dedupeKey) {
      const dup = await tx.pointEntry.findFirst({ where: { centerId: p.centerId, dedupeKey: p.dedupeKey }, select: { id: true } });
      if (dup) return { duplicate: true as const, newBadges: [] as string[] };
    }
    if (p.amount < 0 && (await pointsBalance(tx, p.centerId, p.studentId)) + p.amount < 0) {
      throw new GamifyError(409, "Ball yetarli emas: balans manfiy bo'lib qoladi");
    }
    await tx.pointEntry.create({
      data: { centerId: p.centerId, studentId: p.studentId, amount: p.amount, reason: p.reason, note: p.note ?? null, createdById: p.createdById ?? null, dedupeKey: p.dedupeKey ?? null },
    });
    const newBadges = p.amount > 0 ? await autoBadges(tx, p.centerId, p.studentId) : [];
    return { duplicate: false as const, newBadges };
  });
  if (!result.duplicate) {
    const names = result.newBadges.length ? await prisma.badgeDef.findMany({ where: { id: { in: result.newBadges } }, select: { name: true, icon: true } }) : [];
    const lines = [`${p.amount > 0 ? '⭐ +' : '➖ '}${p.amount} ball${p.note ? `: ${escapeHtml(p.note)}` : ''}`, ...names.map((n) => `${n.icon} Yangi nishon: <b>${escapeHtml(n.name)}</b>`)];
    await safe(() => notifyUsers([p.studentId], lines.join('\n')));
  }
  return result;
}

async function autoBadges(tx: Tx, centerId: string, studentId: string): Promise<string[]> {
  const [defs, owned, earned] = await Promise.all([
    tx.badgeDef.findMany({ where: { centerId, isActive: true, metric: 'POINTS_EARNED' }, select: { id: true, metric: true, threshold: true, isActive: true } }),
    tx.studentBadge.findMany({ where: { studentId }, select: { badgeId: true } }),
    earnedPoints(tx, centerId, studentId),
  ]);
  const ids = badgesToAward(defs, earned, owned.map((o) => o.badgeId));
  if (ids.length) await tx.studentBadge.createMany({ data: ids.map((badgeId) => ({ centerId, studentId, badgeId })), skipDuplicates: true });
  return ids;
}

export async function awardBadge(centerId: string, studentId: string, badgeId: string, by: string) {
  const badge = await prisma.badgeDef.findFirst({ where: { id: badgeId, centerId, isActive: true } });
  if (!badge) throw new GamifyError(404, 'Nishon topilmadi');
  const r = await prisma.studentBadge.createMany({ data: [{ centerId, studentId, badgeId, awardedBy: by }], skipDuplicates: true });
  if (r.count === 0) throw new GamifyError(409, 'Bu nishon allaqachon berilgan');
  await safe(() => notifyUsers([studentId], `${badge.icon} Yangi nishon: <b>${escapeHtml(badge.name)}</b>`));
  return badge;
}

/** Ballni tangaga almashtirish: `coins` tanga = coins × kurs ball (atomik, ball yetmasa rad). */
export async function convertPoints(centerId: string, studentId: string, coins: number) {
  if (!Number.isInteger(coins) || coins < 1 || coins > 100_000) throw new GamifyError(400, "Tanga soni musbat butun son bo'lsin");
  const { pointsPerCoin } = await getConfig(centerId);
  const cost = pointsCost(coins, pointsPerCoin);
  return prisma.$transaction(async (tx) => {
    await lockStudent(tx, centerId, studentId);
    if ((await pointsBalance(tx, centerId, studentId)) < cost) throw new GamifyError(409, `Ball yetarli emas: ${coins} tanga uchun ${cost} ball kerak`);
    await tx.pointEntry.create({ data: { centerId, studentId, amount: -cost, reason: 'CONVERSION', note: `${coins} tanga (kurs ${pointsPerCoin}:1)`, createdById: studentId } });
    await tx.coinEntry.create({ data: { centerId, studentId, amount: coins, kind: 'CONVERT', note: `${cost} ball`, createdById: studentId } });
    return { points: await pointsBalance(tx, centerId, studentId), coins: await coinBalance(tx, centerId, studentId), spent: cost };
  });
}

/** Sovg'a so'rovi: tanga darhol ushlab qolinadi, miqdor kamayadi (hammasi bitta tranzaksiyada). */
export async function requestRedemption(centerId: string, studentId: string, itemId: string, note: string | null) {
  const student = await studentInCenter(centerId, studentId);
  if (!student || !student.isActive) throw new GamifyError(403, "Huquq yo'q");
  return prisma.$transaction(async (tx) => {
    await lockStudent(tx, centerId, studentId);
    const item = await tx.rewardItem.findFirst({ where: { id: itemId, centerId, isActive: true } });
    if (!item) throw new GamifyError(404, "Sovg'a topilmadi");
    if (!availableForBranch(item.branchIds, student.branchId)) throw new GamifyError(403, "Bu sovg'a sizning filialingizda mavjud emas");
    const open = await tx.rewardRedemption.findFirst({ where: { studentId, itemId, status: { in: ['PENDING', 'APPROVED'] } }, select: { id: true } });
    if (open) throw new GamifyError(409, "Bu sovg'a uchun so'rov allaqachon bor");
    if ((await coinBalance(tx, centerId, studentId)) < item.coinPrice) throw new GamifyError(409, 'Tanga yetarli emas');
    const dec = await tx.rewardItem.updateMany({ where: { id: item.id, stock: { gte: 1 } }, data: { stock: { decrement: 1 } } });
    if (dec.count === 0) throw new GamifyError(409, "Sovg'a tugagan");
    const r = await tx.rewardRedemption.create({ data: { centerId, itemId, studentId, branchId: student.branchId, coinPrice: item.coinPrice, note }, select: { id: true } });
    await tx.coinEntry.create({ data: { centerId, studentId, amount: -item.coinPrice, kind: 'REWARD_SPEND', note: item.name, refId: r.id, createdById: studentId, dedupeKey: `redeem:${r.id}` } });
    return { id: r.id, itemName: item.name, coins: await coinBalance(tx, centerId, studentId) };
  });
}

/** Holat o'tishi. Rad etish/bekor qilish tangani qaytaradi va miqdorni tiklaydi (bir marta: dedupeKey + holat sharti). */
export async function actOnRedemption(centerId: string, id: string, action: RedemptionAction, actor: { id: string; isStudent: boolean }) {
  const flow = REDEMPTION_FLOW[action];
  const red = await prisma.rewardRedemption.findFirst({ where: { id, centerId }, include: { item: { select: { name: true } } } });
  if (!red) throw new GamifyError(404, "So'rov topilmadi");
  if (actor.isStudent) {
    if (red.studentId !== actor.id) throw new GamifyError(404, "So'rov topilmadi");
    if (action !== 'cancel' || red.status !== 'PENDING') throw new GamifyError(403, "Faqat kutilayotgan so'rovni bekor qilish mumkin");
  }
  await prisma.$transaction(async (tx) => {
    await lockStudent(tx, centerId, red.studentId);
    const upd = await tx.rewardRedemption.updateMany({
      where: { id, centerId, status: { in: flow.from } },
      data: {
        status: flow.to,
        decidedById: actor.id,
        decidedAt: new Date(),
        ...(flow.to === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
      },
    });
    if (upd.count === 0) throw new GamifyError(409, "So'rov holati allaqachon o'zgargan");
    if (flow.refund) {
      await tx.coinEntry.create({ data: { centerId, studentId: red.studentId, amount: red.coinPrice, kind: 'REFUND', note: red.item.name, refId: id, createdById: actor.id, dedupeKey: `redeem-refund:${id}` } });
      await tx.rewardItem.update({ where: { id: red.itemId }, data: { stock: { increment: 1 } } });
    }
  });
  const text: Record<string, string> = {
    approve: `✅ Sovg'a so'rovingiz tasdiqlandi: <b>${escapeHtml(red.item.name)}</b>`,
    deliver: `🎁 Sovg'a topshirildi: <b>${escapeHtml(red.item.name)}</b>`,
    reject: `❌ Sovg'a so'rovi rad etildi, tangalar qaytarildi: <b>${escapeHtml(red.item.name)}</b>`,
    cancel: `Sovg'a so'rovi bekor qilindi, tangalar qaytarildi: <b>${escapeHtml(red.item.name)}</b>`,
  };
  if (!actor.isStudent) await safe(() => notifyUsers([red.studentId], text[action]));
  return { status: flow.to };
}

/** Reyting: davr ichida to'plangan (musbat) ball bo'yicha. `groupId` bo'lsa shu guruh o'quvchilari. */
export async function leaderboard(centerId: string, period: Period, opts: { groupId?: string | null; limit?: number } = {}) {
  const startYmd = periodStartYmd(period, tashkentYmd(new Date()));
  const eligible = await prisma.user.findMany({
    where: { centerId, role: 'STUDENT', isActive: true, ...(opts.groupId ? { enrollments: { some: { groupId: opts.groupId, centerId } } } : {}) },
    select: { id: true },
  });
  const grouped = eligible.length
    ? await prisma.pointEntry.groupBy({
        by: ['studentId'],
        where: { centerId, amount: { gt: 0 }, studentId: { in: eligible.map((e) => e.id) }, ...(startYmd ? { createdAt: { gte: tashkentDayStart(startYmd) } } : {}) },
        _sum: { amount: true },
      })
    : [];
  const ids = grouped.map((g) => g.studentId);
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids }, centerId }, select: { id: true, fullName: true, studentCode: true } }) : [];
  const by = new Map(users.map((u) => [u.id, u]));
  const rows = grouped
    .filter((g) => by.has(g.studentId))
    .map((g) => ({ studentId: g.studentId, fullName: by.get(g.studentId)!.fullName, studentCode: by.get(g.studentId)!.studentCode, points: g._sum.amount ?? 0 }));
  const ranked = rankRows(rows);
  return opts.limit ? ranked.slice(0, opts.limit) : ranked;
}

export async function studentSummary(centerId: string, studentId: string) {
  const [points, coins, earned, badges, pointHist, coinHist, reds] = await Promise.all([
    pointsBalance(prisma, centerId, studentId),
    coinBalance(prisma, centerId, studentId),
    earnedPoints(prisma, centerId, studentId),
    prisma.studentBadge.findMany({ where: { studentId, centerId }, include: { badge: { select: { name: true, icon: true, description: true } } }, orderBy: { createdAt: 'desc' } }),
    prisma.pointEntry.findMany({ where: { centerId, studentId }, orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, amount: true, reason: true, note: true, createdAt: true } }),
    prisma.coinEntry.findMany({ where: { centerId, studentId }, orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, amount: true, kind: true, note: true, createdAt: true } }),
    prisma.rewardRedemption.findMany({ where: { centerId, studentId }, orderBy: { createdAt: 'desc' }, take: 30, include: { item: { select: { name: true } } } }),
  ]);
  return {
    points, coins, earned,
    badges: badges.map((b) => ({ id: b.id, name: b.badge.name, icon: b.badge.icon, description: b.badge.description, at: b.createdAt })),
    pointHistory: pointHist, coinHistory: coinHist,
    redemptions: reds.map((r) => ({ id: r.id, itemName: r.item.name, coinPrice: r.coinPrice, status: r.status, createdAt: r.createdAt, deliveredAt: r.deliveredAt })),
  };
}
