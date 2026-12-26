import { createHash } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { normalizeUzPhone } from '@/lib/phone';
import { centerBlockedFor } from '@/lib/platform-auth';
import { BLOCKED_LOGIN_MESSAGE } from '@/lib/platform-core';
import { prisma } from '@/lib/prisma';
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, signToken, verifyPassword } from '@/lib/auth';
import { checkRateLimit, clientIp, rateLimitResponse } from '@/lib/rate-limit';
import { audit } from '@/lib/audit';

/** Kiritilgan ko'rinish va +998 li standart shakl: "901234567" ham topiladi */
function loginPhones(value: string) {
  const uz = normalizeUzPhone(value);
  return [value.replace(/[\s()-]/g, ''), ...(uz.ok ? [uz.value] : [])];
}

export async function POST(req: NextRequest) {
  try {
    const rl = await checkRateLimit(`login:ip:${clientIp(req)}`, 50, 15 * 60 * 1000);
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

    const body = await req.json();
    const identifier = String(body.identifier || '').trim();
    const password = String(body.password || '');

    if (!identifier || !password) {
      return NextResponse.json(
        { error: 'Telefon/Email va parolni kiriting' },
        { status: 400 }
      );
    }

    const isEmail = identifier.includes('@');
    // Akkaunt bo'yicha cheklov: ko'p IP dan bitta parolni sinashga qarshi. Muvaffaqiyatli kirishda tozalanadi.
    const phones = isEmail ? [] : loginPhones(identifier);
    const account = isEmail ? identifier.toLowerCase() : phones[phones.length - 1];
    const accountKey = `login:acct:${createHash('sha256').update(account).digest('hex').slice(0, 32)}`;
    const accountLimit = await checkRateLimit(accountKey, 10, 15 * 60 * 1000);
    if (!accountLimit.allowed) return rateLimitResponse(accountLimit.retryAfterSec);

    const user = await prisma.user.findFirst({
      where: isEmail ? { email: account } : { phone: { in: phones } },
    });

    if (!user || !user.passwordHash) {
      return NextResponse.json(
        { error: "Login yoki parol noto'g'ri" },
        { status: 401 }
      );
    }

    const isValid = await verifyPassword(password, user.passwordHash);
    if (!isValid) {
      return NextResponse.json(
        { error: "Login yoki parol noto'g'ri" },
        { status: 401 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json(
        { error: 'Sizning hisobingiz faol emas. Markaz adminiga murojaat qiling.' },
        { status: 403 }
      );
    }

    await prisma.rateLimitBucket.deleteMany({ where: { key: accountKey } });

    if (await centerBlockedFor(user)) {
      return NextResponse.json({ error: BLOCKED_LOGIN_MESSAGE }, { status: 403 });
    }

    const token = await signToken({
      userId: user.id,
      role: user.role,
      centerId: user.centerId,
      sv: user.sessionVersion ?? 0,
    });

    const response = NextResponse.json({
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        centerId: user.centerId,
      },
    });

    response.cookies.set(AUTH_COOKIE_NAME, token, AUTH_COOKIE_OPTIONS);

    // Faollik tarixi: muvaffaqiyatli kirish (faqat xodimlar; o'quvchi/ota-ona kirishlari yozilmaydi)
    if (user.centerId && user.role !== 'STUDENT' && user.role !== 'PARENT') {
      audit(
        { id: user.id, role: user.role, centerId: user.centerId, fullName: user.fullName },
        {
          section: 'auth',
          action: 'LOGIN',
          entityType: 'User',
          entityId: user.id,
          summary: `Tizimga kirdi (${isEmail ? 'email' : 'telefon'} va parol)`,
        }
      );
    }

    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json(
      { error: "Tizimga kirishda xatolik yuz berdi" },
      { status: 500 }
    );
  }
}
