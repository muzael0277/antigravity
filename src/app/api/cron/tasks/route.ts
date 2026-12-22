import { NextRequest, NextResponse } from 'next/server';
import { runTaskReminders } from '@/lib/staff-task-service';
import { flushAllQueued } from '@/lib/messages';

/** Har kuni: muddati yaqin/o'tgan vazifalar eslatmasi (Telegram). Idempotent: bir vazifaga kuniga bitta eslatma. CRON_SECRET bilan himoyalangan. */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Ruxsat yo'q" }, { status: 401 });
  }
  const result = await runTaskReminders();
  // Jim soatda qolgan xabarlar: Vercel'da cron kuniga bir martadan, shuning uchun bu yerda ham yuboriladi
  await flushAllQueued();
  return NextResponse.json(result);
}

export const GET = run;
export const POST = run;
