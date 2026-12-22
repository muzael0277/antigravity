import { NextRequest, NextResponse } from 'next/server';
import { runLibraryReminders } from '@/lib/library-service';
import { flushAllQueued } from '@/lib/messages';

/** Har kuni: kitob qaytarish eslatmalari (Telegram). Idempotent: bir qarzga kuniga bitta eslatma. CRON_SECRET bilan himoyalangan. */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Ruxsat yo'q" }, { status: 401 });
  }
  const result = await runLibraryReminders();
  // Jim soatda qolgan xabarlar: Vercel'da cron kuniga bir martadan, shuning uchun bu yerda ham yuboriladi
  await flushAllQueued();
  return NextResponse.json(result);
}

export const GET = run;
export const POST = run;
