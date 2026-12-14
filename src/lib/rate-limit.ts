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
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.rateLimitBucket.findUnique({ where: { key } });

      if (!existing || existing.resetAt <= now) {
        await tx.rateLimitBucket.upsert({
          where: { key },
          update: { count: 1, resetAt: nextReset },
          create: { key, count: 1, resetAt: nextReset },
        });
        return {
          allowed: true,
          remaining: Math.max(0, limit - 1),
          retryAfterSec: Math.ceil(windowMs / 1000),
        };
      }

      if (existing.count >= limit) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((existing.resetAt.getTime() - now.getTime()) / 1000)
        );
        return { allowed: false, remaining: 0, retryAfterSec };
      }

      const updated = await tx.rateLimitBucket.update({
        where: { key },
        data: { count: { increment: 1 } },
      });

      return {
        allowed: true,
        remaining: Math.max(0, limit - updated.count),
        retryAfterSec: Math.max(
          1,
          Math.ceil((updated.resetAt.getTime() - now.getTime()) / 1000)
        ),
      };
    });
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
