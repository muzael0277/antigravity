import { NextRequest, NextResponse } from 'next/server';
import { runLibraryReminders } from '@/lib/library-service';

/** Har kuni: kitob qaytarish eslatmalari (Telegram). Idempotent: bir qarzga kuniga bitta eslatma. CRON_SECRET bilan himoyalangan. */
async function run(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Ruxsat yo'q" }, { status: 401 });
  }
  return NextResponse.json(await runLibraryReminders());
}

export const GET = run;
export const POST = run;
