import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { publishPost } from '@/lib/content-publish';

/**
 * Rejalashtirilgan postlarni vaqti kelganda joylaydi.
 * Faqat odam rejalashtirgan postlar (status SCHEDULED) olinadi. Himoya: CRON_SECRET.
 */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Ruxsat yo\'q' }, { status: 401 });
  }
  const origin = process.env.APP_URL?.trim() || req.nextUrl.origin;
  const due = await prisma.contentPost.findMany({
    where: { status: 'SCHEDULED', scheduledAt: { lte: new Date() } },
    orderBy: { scheduledAt: 'asc' },
    take: 10,
    select: { id: true, centerId: true },
  });
  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const post of due) {
    const r = await publishPost(post.centerId, post.id, origin);
    results.push({ id: post.id, ok: r.ok, error: r.ok ? undefined : r.error });
  }
  return NextResponse.json({ processed: results.length, results });
}

export const GET = run;
export const POST = run;
