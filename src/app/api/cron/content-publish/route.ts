import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { publishPost } from '@/lib/content-publish';
import { JOB_CONTENT, runJob } from '@/lib/job-runs';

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
  // Har bir markaz uchun alohida fon ishi sifatida qayd etiladi (monitoringda ko'rinadi)
  const byCenter = new Map<string, string[]>();
  for (const post of due) byCenter.set(post.centerId, [...(byCenter.get(post.centerId) ?? []), post.id]);
  for (const [centerId, ids] of byCenter) {
    try {
      await runJob({ name: JOB_CONTENT, centerId, trigger: 'CRON' }, async () => {
        const errors: { ref: string; message: string }[] = [];
        for (const id of ids) {
          const r = await publishPost(centerId, id, origin);
          results.push({ id, ok: r.ok, error: r.ok ? undefined : r.error });
          if (!r.ok) errors.push({ ref: id, message: String(r.error).slice(0, 300) });
        }
        return { processed: ids.length, failed: errors.length, errors };
      });
    } catch (e) {
      console.error('Content publish job error:', centerId, e);
    }
  }
  return NextResponse.json({ processed: results.length, results });
}

export const GET = run;
export const POST = run;
