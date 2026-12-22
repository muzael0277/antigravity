import { NextRequest, NextResponse } from 'next/server';
import { runDailyMessagesAllCenters } from '@/lib/messages';

/**
 * Har kuni: qarz eslatmasi (tanlangan kunlarda) va tug'ilgan kun tabrigi. Idempotent:
 * bir kunda bir qabul qiluvchiga bir qoida bo'yicha bitta xabar (MessageLog.dedupeKey).
 * Himoya: CRON_SECRET (Vercel cron "Authorization: Bearer <CRON_SECRET>" yuboradi).
 */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Ruxsat yo'q" }, { status: 401 });
  }
  const results = await runDailyMessagesAllCenters();
  return NextResponse.json({
    centers: results.length,
    created: results.reduce((s, r) => s + r.debt + r.birthday + r.other, 0),
    results,
  });
}

export const GET = run;
export const POST = run;
