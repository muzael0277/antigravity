import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

const fallbackBuckets = new Map<string, { count: number; resetAt: number }>();

/** So'rov kelgan IP manzilini aniqlash (Vercel x-forwarded-for bilan mos) */
export function clientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first.slice(0, 80);
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 80);
  return '127.0.0.1';
}

/**
 * Bazaga yoziladigan rate-limit tekshiruvi (Vercel serverless muhitida ham barcha
 * instance'lar bo'yicha bir xil ishlaydi).
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
  const now = new Date();
  const nextReset = new Date(now.getTime() + windowMs);

  // Vaqti-vaqti bilan eskirgan yozuvlarni tozalab turamiz
  if (Math.random() < 0.05) {
    prisma.rateLimitBucket
      .deleteMany({ where: { resetAt: { lt: now } } })
      .catch(() => undefined);
  }

  try {
    // Har bir shart bitta UPDATE ichida: parallel so'rovlar chegaradan o'tib keta olmaydi
    for (let attempt = 0; ; attempt++) {
      const counted = await prisma.rateLimitBucket.updateMany({
        where: { key, resetAt: { gt: now }, count: { lt: limit } },
        data: { count: { increment: 1 } },
      });
      const fresh = counted.count
        ? 0
        : (await prisma.rateLimitBucket.updateMany({
            where: { key, resetAt: { lte: now } },
            data: { count: 1, resetAt: nextReset },
          })).count;
      const row = await prisma.rateLimitBucket.findUnique({ where: { key } });
      if (row) {
        const retryAfterSec = Math.max(1, Math.ceil((row.resetAt.getTime() - now.getTime()) / 1000));
        if (counted.count > 0 || fresh > 0) return { allowed: true, remaining: Math.max(0, limit - row.count), retryAfterSec };
        // Chegara to'lgan bo'lsa rad. Aks holda qatorni boshqa so'rov hozirgina yaratgan: qayta sanaymiz
        if ((row.resetAt > now && row.count >= limit) || attempt >= 3) return { allowed: false, remaining: 0, retryAfterSec };
        continue;
      }
      try {
        await prisma.rateLimitBucket.create({ data: { key, count: 1, resetAt: nextReset } });
        return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSec: Math.ceil(windowMs / 1000) };
      } catch (error) {
        // Boshqa so'rov shu kalitni hozirgina yaratdi: qayta sanaymiz
        if (attempt >= 2) throw error;
      }
    }
  } catch {
    // Baza vaqtincha band bo'lsa, xotiradagi zaxira cheklov ishlaydi
    const nowMs = now.getTime();
    const entry = fallbackBuckets.get(key);
    if (!entry || entry.resetAt <= nowMs) {
      fallbackBuckets.set(key, { count: 1, resetAt: nowMs + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSec: Math.ceil(windowMs / 1000),
      };
    }
    if (entry.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000)),
      };
    }
    entry.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, limit - entry.count),
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000)),
    };
  }
}

export function rateLimitResponse(retryAfterSec: number) {
  return NextResponse.json(
    {
      error: `Juda ko'p urinish. Iltimos, ${retryAfterSec} soniyadan keyin qaytadan urinib ko'ring.`,
    },
    {
      status: 429,
      headers: { 'Retry-After': String(retryAfterSec) },
    }
  );
}
