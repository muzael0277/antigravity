import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, clientIp, rateLimitResponse } from '@/lib/rate-limit';
import { setSessionCookie } from '@/lib/social-auth';
import { centerBlockedFor } from '@/lib/platform-auth';
import { INITDATA_ERRORS } from '@/lib/miniapp-core';
import { centerBySlug, verifyForCenter } from '@/lib/miniapp-service';

/**
 * Mini App kirishi. Foydalanuvchi FAQAT tekshirilgan `initData` dagi Telegram ID bo'yicha, shu markaz
 * doirasida topiladi; frontend yuborgan boshqa hech qanday ID ishlatilmaydi. Yangi akkaunt ochilmaydi.
 */
export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`miniapp:ip:${clientIp(req)}`, 30, 5 * 60 * 1000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);
  const body = (await req.json().catch(() => null)) as { markaz?: unknown; initData?: unknown } | null;
  const center = await centerBySlug(body?.markaz);
  if (!center || center.blockedAt) return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  const v = await verifyForCenter(center.id, body?.initData);
  if (!v.ok) {
    return NextResponse.json({ error: INITDATA_ERRORS[v.reason] ?? 'Telegram tekshiruvi muvaffaqiyatsiz' }, { status: v.reason === 'NO_TOKEN' ? 503 : 401 });
  }
  const user = await prisma.user.findFirst({
    where: { telegramId: v.user.id, centerId: center.id },
    select: { id: true, role: true, centerId: true, isActive: true, sessionVersion: true, fullName: true },
  });
  if (!user) {
    return NextResponse.json(
      { error: "Telegram akkauntingiz bu markazda ulanmagan. Saytga kirib, Sozlamalar → Telegramni ulang yoki administratorga murojaat qiling." },
      { status: 404 }
    );
  }
  if (!user.isActive) return NextResponse.json({ error: 'Akkaunt faol emas' }, { status: 403 });
  if (await centerBlockedFor({ id: user.id, centerId: user.centerId })) {
    return NextResponse.json({ error: "Markaz vaqtincha bloklangan" }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true, user: { fullName: user.fullName, role: user.role } });
  return setSessionCookie(res, user);
}
