import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { localDateString, tashkentNow } from './dates';
import { cleanText } from './validate';
import { diffPricing, type PriceEntityType, type PricingSnapshot } from './pricing-rules';

/**
 * Kurs va guruh narxi o'zgarishi tarixi (server tomoni).
 * Faqat YOZADI: mavjud hisoblar (Charge) va to'lovlarga tegmaydi. Yangi narx faqat keyingi
 * hisoblarga ta'sir qiladi; `effectiveFrom` shu o'zgarish kuni (Toshkent).
 */

/** Tranzaksiya ichida ham, oddiy `prisma` bilan ham ishlaydi */
export type PriceDb = Pick<Prisma.TransactionClient, 'priceChange'>;

export interface PriceChangeActor {
  id: string;
  fullName?: string | null;
}

/** So'rov tanasidagi "o'zgarish sababi" (ixtiyoriy, 200 belgigacha) */
export function priceChangeReason(body: unknown): string | null {
  const raw = (body as { priceChangeReason?: unknown } | null)?.priceChangeReason;
  return cleanText(raw, 200);
}

/**
 * O'zgargan narx maydonlarini tarixga yozadi (har maydon uchun bitta qator).
 * `before` = null: yangi yozuv (har bir to'ldirilgan maydon "bo'sh → qiymat" bo'ladi).
 * Qaytaradi: yozilgan qatorlar soni.
 */
export async function recordPriceChanges(
  db: PriceDb,
  params: {
    centerId: string;
    entityType: PriceEntityType;
    entityId: string;
    entityName: string;
    before: PricingSnapshot | null;
    after: PricingSnapshot;
    reason?: string | null;
    actor: PriceChangeActor | null;
  },
): Promise<number> {
  const diffs = diffPricing(params.before ?? {}, params.after);
  if (diffs.length === 0) return 0;
  const effectiveFrom = localDateString(tashkentNow());
  const { count } = await db.priceChange.createMany({
    data: diffs.map((d) => ({
      centerId: params.centerId,
      entityType: params.entityType,
      entityId: params.entityId,
      entityName: params.entityName.slice(0, 120),
      field: d.field,
      oldValue: d.oldValue,
      newValue: d.newValue,
      effectiveFrom,
      reason: params.reason ?? null,
      changedById: params.actor?.id ?? null,
      changedByName: params.actor?.fullName ?? null,
    })),
  });
  return count;
}

/** Bitta kurs yoki guruhning narx tarixi (yangisi birinchi). Markaz bo'yicha cheklangan. */
export async function listPriceChanges(params: {
  centerId: string;
  entityType: PriceEntityType;
  entityId: string;
  limit?: number;
}) {
  return prisma.priceChange.findMany({
    where: { centerId: params.centerId, entityType: params.entityType, entityId: params.entityId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: Math.min(params.limit ?? 100, 200),
    select: {
      id: true,
      field: true,
      oldValue: true,
      newValue: true,
      effectiveFrom: true,
      reason: true,
      changedByName: true,
      createdAt: true,
    },
  });
}
