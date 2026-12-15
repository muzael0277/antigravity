import { NextRequest, NextResponse } from 'next/server';
import { featureBlock } from '@/lib/plan-service';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { audit } from '@/lib/audit';
import { maskSecret } from '@/lib/social-core';
import { openSecret, sealSecret } from '@/lib/secret-box';
import { DEFAULT_ESKIZ_FROM, eskizLogin, isSmsDryRun, smsConfig } from '@/lib/sms';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

/** SMS provayder (Eskiz.uz) holati. Parol hech qachon qaytarilmaydi, faqat niqoblangan. */
export async function GET() {
  const { user, error } = await requireMessagesUser({ adminOnly: true });
  if (error) return error;
  const [s, cfg] = await Promise.all([
    prisma.messageSettings.findUnique({ where: { centerId: user.centerId } }),
    smsConfig(user.centerId),
  ]);
  const password = openSecret(s?.eskizPasswordSealed);
  return NextResponse.json({
    provider: 'ESKIZ',
    connected: !!(s?.eskizEmail && password),
    needsReconnect: !!(s?.eskizEmail && s.eskizPasswordSealed && !password),
    email: s?.eskizEmail ?? null,
    passwordMasked: password ? maskSecret(password) : null,
    from: s?.eskizFrom || DEFAULT_ESKIZ_FROM,
    source: cfg?.source ?? null,
    dryRun: isSmsDryRun() || !cfg,
    dryRunEnv: isSmsDryRun(),
    updatedAt: s?.updatedAt ?? null,
  });
}

/** Eskiz kalitlarini saqlash: avval Eskiz'ga kirib tekshiriladi (SMS yuborilmaydi, pul sarflanmaydi) */
export async function POST(req: NextRequest) {
  const { user, error } = await requireMessagesUser({ adminOnly: true });
  if (error) return error;
  {
    const blocked = await featureBlock(user.centerId!, 'sms');
    if (blocked) return NextResponse.json({ error: blocked, planLimit: true }, { status: 402 });
  }
  const rl = await checkRateLimit(`sms-settings:${user.centerId}`, 10, 10 * 60_000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const body = await req.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  const rawPassword = String(body.password || '').trim();
  const from = String(body.from || '').trim() || DEFAULT_ESKIZ_FROM;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    return NextResponse.json({ error: "Eskiz email manzilini to'g'ri kiriting" }, { status: 400 });
  }
  if (!/^[A-Za-z0-9 _.\-]{1,11}$/.test(from)) {
    return NextResponse.json(
      { error: "Jo'natuvchi nomi (nick) 1–11 ta lotin harfi yoki raqamdan iborat bo'lsin" },
      { status: 400 }
    );
  }

  // Parol kiritilmasa, saqlangani ishlatiladi (faqat nick yoki email o'zgarsa)
  const existing = await prisma.messageSettings.findUnique({ where: { centerId: user.centerId } });
  const password = rawPassword || openSecret(existing?.eskizPasswordSealed) || '';
  if (password.length < 4 || password.length > 200) {
    return NextResponse.json({ error: 'Eskiz parolini kiriting' }, { status: 400 });
  }

  const login = await eskizLogin(email, password);
  if (!login.ok) {
    return NextResponse.json({ error: `Eskiz tekshiruvi o'tmadi: ${login.error}` }, { status: 400 });
  }

  const data = {
    provider: 'ESKIZ',
    eskizEmail: email,
    eskizPasswordSealed: sealSecret(password),
    eskizFrom: from,
    eskizTokenSealed: sealSecret(login.token),
    eskizTokenAt: new Date(),
  };
  await prisma.messageSettings.upsert({
    where: { centerId: user.centerId },
    create: { centerId: user.centerId, ...data },
    update: data,
  });
  audit(user, {
    section: 'settings',
    action: existing ? 'UPDATE' : 'CREATE',
    entityType: 'MessageSettings',
    entityId: user.centerId,
    summary: 'SMS provayder (Eskiz) kalitlari saqlandi',
    // Parol va token qiymatlari hech qachon yozilmaydi (kalit nomi bo'yicha yashiriladi)
    before: existing
      ? { eskizEmail: existing.eskizEmail, eskizFrom: existing.eskizFrom, eskizPasswordSealed: existing.eskizPasswordSealed }
      : null,
    after: { eskizEmail: email, eskizFrom: from, eskizPasswordSealed: data.eskizPasswordSealed },
  });
  return NextResponse.json({
    ok: true,
    message: isSmsDryRun()
      ? 'Eskiz ulandi. Serverda SMS_DRY_RUN yoqilgan: SMS haqiqatda yuborilmaydi.'
      : 'Eskiz ulandi.',
  });
}

/** Kalitlarni o'chirish (tarix saqlanadi) */
export async function DELETE() {
  const { user, error } = await requireMessagesUser({ adminOnly: true });
  if (error) return error;
  await prisma.messageSettings.updateMany({
    where: { centerId: user.centerId },
    data: { eskizEmail: null, eskizPasswordSealed: null, eskizTokenSealed: null, eskizTokenAt: null },
  });
  audit(user, {
    section: 'settings',
    action: 'DELETE',
    entityType: 'MessageSettings',
    entityId: user.centerId,
    summary: "SMS provayder kalitlari o'chirildi",
  });
  return NextResponse.json({ ok: true });
}
