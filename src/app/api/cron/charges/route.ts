import { NextRequest, NextResponse } from 'next/server';
import { autoChargingEnabled, runDueChargesAllCenters } from '@/lib/billing-service';

/**
 * Har kuni: muddati kelgan hisoblarni yozadi (oylik — oy boshida, darsbay — davomat bo'yicha
 * qolib ketganlari, paket — darslar tugaganda). Idempotent: qayta chaqirish ikki marta hisoblamaydi.
 * Himoya: CRON_SECRET (Vercel cron "Authorization: Bearer <CRON_SECRET>" yuboradi).
 */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Ruxsat yo'q" }, { status: 401 });
  }
  if (!autoChargingEnabled()) {
    return NextResponse.json({ skipped: true, reason: 'BILLING_AUTO_CHARGE o\'chiq' });
  }
  const results = await runDueChargesAllCenters();
  return NextResponse.json({
    centers: results.length,
    created: results.reduce((s, r) => s + r.created, 0),
    results,
  });
}

export const GET = run;
export const POST = run;
