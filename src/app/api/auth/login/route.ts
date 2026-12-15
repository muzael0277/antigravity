import { NextRequest, NextResponse } from 'next/server';
import { centerBlockedFor } from '@/lib/platform-auth';
import { BLOCKED_LOGIN_MESSAGE } from '@/lib/platform-core';
import { prisma } from '@/lib/prisma';
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, signToken, verifyPassword } from '@/lib/auth';
import { checkRateLimit, clientIp, rateLimitResponse } from '@/lib/rate-limit';
import { audit } from '@/lib/audit';

function normalizePhone(value: string) {
  return value.replace(/[\s()-]/g, '').trim();
}

export async function POST(req: NextRequest) {
  try {
    const rl = await checkRateLimit(`login:ip:${clientIp(req)}`, 10, 15 * 60 * 1000);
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
    const user = await prisma.user.findFirst({
      where: isEmail
        ? { email: identifier.toLowerCase() }
        : { phone: normalizePhone(identifier) },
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
