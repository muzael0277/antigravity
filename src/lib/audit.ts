import { after } from 'next/server';
import { headers } from 'next/headers';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { type AuditAction, clipSummary, diffFields } from './audit-core';

/**
 * Faollik tarixi yozuvchisi. Javobni kechiktirmaydi (`after()`), xato bo'lsa
 * so'rov buzilmaydi (faqat konsolga yoziladi). Oldin/keyin qiymatlari faqat
 * o'zgargan maydonlar bilan, parol/token/kalit kabi maydonlar `[yashirin]` bo'lib saqlanadi.
 */

export { diffFields } from './audit-core';
export type { AuditAction } from './audit-core';

export interface AuditActor {
  id: string;
  role: string;
  centerId: string | null;
  fullName?: string | null;
}

export interface AuditEntry {
  section: string;
  action: AuditAction;
  entityType?: string;
  entityId?: string | null;
  summary: string;
  /** Oldingi holat (to'liq yozuv berilishi mumkin: farq shu yerda hisoblanadi) */
  before?: unknown;
  /** Keyingi holat */
  after?: unknown;
  /** Farqqa kirmaydigan maydonlar */
  ignore?: string[];
  /** Markaz (actor.centerId bo'lmasa, masalan kirishda) */
  centerId?: string | null;
}

async function requestIp(): Promise<string | null> {
  try {
    const h = await headers();
    const xff = h.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (xff) return xff.slice(0, 80);
    const real = h.get('x-real-ip')?.trim();
    return real ? real.slice(0, 80) : null;
  } catch {
    return null;
  }
}

type Diff = ReturnType<typeof diffFields>;

async function write(actor: AuditActor | null, entry: AuditEntry, centerId: string, diff: Diff, ip: string | null) {
  let actorName = actor?.fullName ?? null;
  if (actor && !actorName) {
    const u = await prisma.user.findUnique({ where: { id: actor.id }, select: { fullName: true } });
    actorName = u?.fullName ?? null;
  }
  await prisma.auditLog.create({
    data: {
      centerId,
      actorId: actor?.id ?? null,
      actorName,
      actorRole: actor?.role ?? null,
      section: entry.section.slice(0, 40),
      action: entry.action,
      entityType: entry.entityType?.slice(0, 60) ?? null,
      entityId: entry.entityId ? String(entry.entityId).slice(0, 60) : null,
      summary: clipSummary(entry.summary),
      before: (diff.before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (diff.after ?? undefined) as Prisma.InputJsonValue | undefined,
      ip,
    },
  });
}

/** Bloklamaydigan yozuv: so'rov javobidan keyin bajariladi */
export function audit(actor: AuditActor | null, entry: AuditEntry): void {
  let diff: Diff;
  const centerId = entry.centerId ?? actor?.centerId;
  try {
    if (!centerId) return;
    // Farq darhol hisoblanadi (keyin obyekt o'zgarsa ham to'g'ri qoladi)
    diff = diffFields(entry.before ?? null, entry.after ?? null, { ignore: entry.ignore });
    // O'zgartirish bo'lmagan UPDATE yozilmaydi
    if (entry.action === 'UPDATE' && entry.before && entry.after && !diff.changed) return;
  } catch (error) {
    console.error('Audit diff error:', error);
    return;
  }
  const run = async () => {
    try {
      await write(actor, entry, centerId, diff, await requestIp());
    } catch (error) {
      console.error('Audit log error:', error);
    }
  };
  try {
    after(run);
  } catch {
    // So'rov doirasidan tashqarida (masalan, skript): darhol, kutmasdan
    void run();
  }
}
