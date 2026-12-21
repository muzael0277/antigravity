import { NextRequest, NextResponse } from 'next/server';
import { runTaskReminders } from '@/lib/staff-task-service';

/** Har kuni: muddati yaqin/o'tgan vazifalar eslatmasi (Telegram). Idempotent: bir vazifaga kuniga bitta eslatma. CRON_SECRET bilan himoyalangan. */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Ruxsat yo'q" }, { status: 401 });
  }
  return NextResponse.json(await runTaskReminders());
}

export const GET = run;
export const POST = run;
