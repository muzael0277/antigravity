import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { platformBot } from '@/lib/telegram';
import { MIN_PASSWORD_LEN, PASSWORD_TOO_SHORT } from '@/lib/password-policy';
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, hashPassword, signToken } from '@/lib/auth';
import { normalizeOptionalUzPhone } from '@/lib/phone';
import { checkRateLimit, clientIp, rateLimitResponse } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  try {
    const rl = await checkRateLimit(`register:ip:${clientIp(req)}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

    const body = await req.json();
    const fullName = String(body.fullName || '').trim();
    const phoneCheck = normalizeOptionalUzPhone(body.phone);
    if (!phoneCheck.ok) return NextResponse.json({ error: phoneCheck.error }, { status: 400 });
    const rawPhone = phoneCheck.value;
    const rawEmail = body.email ? String(body.email).trim().toLowerCase() : null;
    const password = String(body.password || '');

    if (!fullName || fullName.length < 2) {
      return NextResponse.json(
        { error: "Ism va familiya kamida 2 ta harfdan iborat bo'lishi kerak" },
        { status: 400 }
      );
    }

    // Raqam egaligi bu yerda tasdiqlanmaydi: birov o'zganing raqamiga akkaunt ochib qo'yishi mumkin.
    // Platforma boti ulangan bo'lsa, raqam bilan ro'yxatdan o'tish faqat Telegram kontakti orqali.
    if (rawPhone && platformBot()) {
      return NextResponse.json(
        { error: "Telefon raqam bilan ro'yxatdan o'tish uchun «Telegram» tugmasini bosing yoki email kiriting" },
        { status: 400 }
      );
    }

    if (!rawPhone && !rawEmail) {
      return NextResponse.json(
        { error: 'Telefon raqam yoki email kiritish majburiy' },
        { status: 400 }
      );
    }

    if (password.length < MIN_PASSWORD_LEN) {
      return NextResponse.json(
        { error: PASSWORD_TOO_SHORT },
        { status: 400 }
      );
    }

    if (rawPhone) {
      const existsPhone = await prisma.user.findUnique({ where: { phone: rawPhone } });
      if (existsPhone) {
        return NextResponse.json(
          { error: "Bu telefon raqam allaqachon ro'yxatdan o'tgan" },
          { status: 409 }
        );
      }
    }

    if (rawEmail) {
      const existsEmail = await prisma.user.findUnique({ where: { email: rawEmail } });
      if (existsEmail) {
        return NextResponse.json(
          { error: "Bu email allaqachon ro'yxatdan o'tgan" },
          { status: 409 }
        );
      }
    }

    const passwordHash = await hashPassword(password);

    // Yangi ro'yxatdan o'tgan foydalanuvchi markaz egasi (ADMIN) sifatida ochiladi
    // va keyingi qadamda o'z o'quv markazini yaratadi.
    const user = await prisma.user.create({
      data: {
        fullName,
        phone: rawPhone || null,
        email: rawEmail || null,
        passwordHash,
        role: 'ADMIN',
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        centerId: true,
      },
    });

    const token = await signToken({
      userId: user.id,
      role: user.role,
      centerId: user.centerId,
    });

    const response = NextResponse.json({ user }, { status: 201 });
    response.cookies.set(AUTH_COOKIE_NAME, token, AUTH_COOKIE_OPTIONS);

    return response;
  } catch (error) {
    console.error('Register error:', error);
    return NextResponse.json(
      { error: "Serverda xatolik yuz berdi. Qaytadan urinib ko'ring." },
      { status: 500 }
    );
  }
}
