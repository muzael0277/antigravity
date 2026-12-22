import { NextRequest, NextResponse } from 'next/server';
import { requireMessagesUser } from '@/lib/messages-auth';
import { audit } from '@/lib/audit';
import { retryFailed } from '@/lib/messages';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

/**
 * Xato bilan tugagan xabarlarni qayta yuborish. `ids` — tanlanganlar, bo'sh bo'lsa so'nggi 3 kundagi barchasi.
 * Har xabar uchun urinishlar soni cheklangan; telefon/Telegram yo'q kabi xatolar qayta urinilmaydi.
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireMessagesUser({ action: 'create' });
  if (error) return error;
  const rl = await checkRateLimit(`msg-retry:${user.id}`, 10, 60_000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string' && x.length < 64).slice(0, 200) : undefined;
  const r = await retryFailed(user.centerId, ids && ids.length > 0 ? ids : undefined);
  audit(user, { section: 'messages', action: 'SEND', entityType: 'MessageLog', summary: `Xato xabarlar qayta yuborildi: ${r.retried}` });
  return NextResponse.json({ ok: true, ...r });
}
