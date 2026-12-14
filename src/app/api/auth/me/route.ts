import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  AUTH_COOKIE_NAME,
  AUTH_COOKIE_OPTIONS,
  getCurrentUser,
  hashPassword,
  signToken,
  verifyPassword,
} from '@/lib/auth';
import { normalizeOptionalUzPhone } from '@/lib/phone';
import { validateStrongPassword } from '@/lib/password-reset';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Avtorizatsiyadan o‘tilmagan' }, { status: 401 });
  }
  return NextResponse.json({ user });
}

/** O'z profilini tahrirlash: ism, telefon, email, parol (joriy parol bilan) */
export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Avtorizatsiyadan o‘tilmagan' }, { status: 401 });
    }
    const body = await req.json();
    const data: {
      fullName?: string;
      phone?: string | null;
      email?: string | null;
      passwordHash?: string;
      sessionVersion?: number;
      telegramId?: null;
    } = {};

    if (body.fullName !== undefined) {
      const fullName = String(body.fullName).trim();
      if (fullName.length < 2) {
        return NextResponse.json({ error: 'Ism va familiyani kiriting' }, { status: 400 });
      }
      data.fullName = fullName.slice(0, 120);
    }

    let phoneValue: string | null = null;
    if (body.phone !== undefined) {
      const pc = normalizeOptionalUzPhone(body.phone);
      if (!pc.ok) return NextResponse.json({ error: pc.error }, { status: 400 });
      phoneValue = pc.value;
    }

    if (body.phone !== undefined || body.email !== undefined) {
      // Yuborilmagan maydon o'zgarmaydi
      const phone = body.phone === undefined ? user.phone : phoneValue;
      const email =
        body.email === undefined
          ? user.email
          : body.email
            ? String(body.email).trim().toLowerCase().slice(0, 200)
            : null;
      if (!phone && !email) {
        return NextResponse.json(
          { error: 'Telefon raqam yoki email kiritish majburiy' },
          { status: 400 }
        );
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json({ error: "Email noto'g'ri" }, { status: 400 });
      }
      const clash = await prisma.user.findFirst({
        where: {
          id: { not: user.id },
          OR: [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])],
        },
        select: { id: true },
      });
      if (clash) {
        return NextResponse.json(
          { error: 'Bu telefon yoki email boshqa foydalanuvchida mavjud' },
          { status: 409 }
        );
      }
      data.phone = phone;
      data.email = email;
    }

    if (body.newPassword) {
      const newPassword = String(body.newPassword);
      const pwError = validateStrongPassword(newPassword);
      if (pwError) {
        return NextResponse.json({ error: pwError }, { status: 400 });
      }
      const row = await prisma.user.findUnique({
        where: { id: user.id },
        select: { passwordHash: true, sessionVersion: true },
      });
      if (row?.passwordHash) {
        const ok = await verifyPassword(String(body.currentPassword || ''), row.passwordHash);
        if (!ok) {
          return NextResponse.json({ error: "Joriy parol noto'g'ri" }, { status: 400 });
        }
      }
      data.passwordHash = await hashPassword(newPassword);
      data.sessionVersion = (row?.sessionVersion ?? 0) + 1;
    }

    // Telegramni akkauntdan uzish
    if (body.unlinkTelegram === true) data.telegramId = null;

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "O'zgarish yo'q" }, { status: 400 });
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data,
      select: { id: true, fullName: true, phone: true, email: true, role: true, centerId: true, sessionVersion: true },
    });

    const res = NextResponse.json({
      user: {
        id: updated.id,
        fullName: updated.fullName,
        phone: updated.phone,
        email: updated.email,
      },
    });

    // Parol yangilanganda joriy brauzerga yangi sessiya beriladi, qolgan barcha qurilmalar chiqib ketadi
    if (data.sessionVersion !== undefined) {
      await prisma.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      const freshToken = await signToken({
        userId: updated.id,
        role: updated.role,
        centerId: updated.centerId,
        sv: updated.sessionVersion ?? 0,
      });
      res.cookies.set(AUTH_COOKIE_NAME, freshToken, AUTH_COOKIE_OPTIONS);
    }

    return res;
  } catch (error) {
    console.error('Profile PATCH error:', error);
    return NextResponse.json({ error: 'Profilni saqlashda xatolik' }, { status: 500 });
  }
}
