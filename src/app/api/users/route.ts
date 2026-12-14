import { NextRequest, NextResponse } from 'next/server';
import { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { getCreatableRoles, hasPermission } from '@/lib/permissions';
import { branchInCenter } from '@/lib/tenant';
import { normalizeOptionalUzPhone } from '@/lib/phone';
import { isValidBirthDate } from '@/lib/sms-core';
import { todayYmd } from '@/lib/billing-service';

export async function GET() {
  const currentUser = await getCurrentUser();
  if (!currentUser || !currentUser.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  if (!hasPermission(currentUser.role, 'users:view')) {
    return NextResponse.json(
      { error: "Sizda foydalanuvchilarni ko'rish huquqi yo'q" },
      { status: 403 }
    );
  }

  // Multi-tenant: faqat joriy markaz (centerId) foydalanuvchilari olinadi
  const [users, branches] = await Promise.all([
    prisma.user.findMany({
      where: { centerId: currentUser.centerId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
        birthDate: true,
        branch: {
          select: { id: true, name: true },
        },
      },
    }),
    prisma.branch.findMany({
      where: { centerId: currentUser.centerId },
      orderBy: { isMain: 'desc' },
      select: { id: true, name: true, isMain: true },
    }),
  ]);

  return NextResponse.json({ users, branches });
}

export async function POST(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser || !currentUser.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!hasPermission(currentUser.role, 'users:create')) {
      return NextResponse.json(
        { error: "Sizda yangi foydalanuvchi qo'shish huquqi yo'q" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const fullName = String(body.fullName || '').trim();
    const phoneCheck = normalizeOptionalUzPhone(body.phone);
    if (!phoneCheck.ok) return NextResponse.json({ error: phoneCheck.error }, { status: 400 });
    const rawPhone = phoneCheck.value;
    const rawEmail = body.email ? String(body.email).trim().toLowerCase() : null;
    const password = String(body.password || '');
    const role = body.role as Role;
    const branchId = body.branchId ? String(body.branchId) : currentUser.branchId;

    if (!fullName || fullName.length < 2) {
      return NextResponse.json(
        { error: 'Ism va familiyani kiriting' },
        { status: 400 }
      );
    }

    if (!rawPhone && !rawEmail) {
      return NextResponse.json(
        { error: 'Telefon raqam yoki email kiritish majburiy' },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: "Parol kamida 6 ta belgidan iborat bo'lishi kerak" },
        { status: 400 }
      );
    }

    const allowedRoles = getCreatableRoles(currentUser.role);
    if (!allowedRoles.includes(role)) {
      return NextResponse.json(
        { error: `Sizda "${role}" rolini yaratish huquqi yo'q` },
        { status: 403 }
      );
    }

    if (branchId && !(await branchInCenter(branchId, currentUser.centerId))) {
      return NextResponse.json(
        { error: 'Tanlangan filial topilmadi' },
        { status: 400 }
      );
    }

    if (rawPhone) {
      const exists = await prisma.user.findUnique({ where: { phone: rawPhone } });
      if (exists) {
        return NextResponse.json(
          { error: 'Bu telefon raqam tizimda mavjud' },
          { status: 409 }
        );
      }
    }

    if (rawEmail) {
      const exists = await prisma.user.findUnique({ where: { email: rawEmail } });
      if (exists) {
        return NextResponse.json(
          { error: 'Bu email tizimda mavjud' },
          { status: 409 }
        );
      }
    }

    const passwordHash = await hashPassword(password);

    const newUser = await prisma.user.create({
      data: {
        centerId: currentUser.centerId,
        branchId: branchId || null,
        fullName,
        phone: rawPhone || null,
        email: rawEmail || null,
        passwordHash,
        role,
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
        branch: {
          select: { id: true, name: true },
        },
      },
    });

    return NextResponse.json({ user: newUser }, { status: 201 });
  } catch (error) {
    console.error('Create user error:', error);
    return NextResponse.json(
      { error: "Foydalanuvchi qo'shishda xatolik yuz berdi" },
      { status: 500 }
    );
  }
}

/**
 * Foydalanuvchini tahrirlash, faolsizlantirish yoki parolini tiklash.
 * Faqat o'zi yarata oladigan rollardagi foydalanuvchilarni o'zgartira oladi.
 */
export async function PATCH(req: NextRequest) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser || !currentUser.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!hasPermission(currentUser.role, 'users:create')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();
    const id = String(body.id || '');
    const target = await prisma.user.findFirst({
      where: { id, centerId: currentUser.centerId },
      select: { id: true, role: true, phone: true, email: true, sessionVersion: true },
    });
    if (!target) {
      return NextResponse.json({ error: 'Foydalanuvchi topilmadi' }, { status: 404 });
    }

    const allowedRoles = getCreatableRoles(currentUser.role);
    const isSelf = target.id === currentUser.id;
    if (!isSelf && !allowedRoles.includes(target.role)) {
      return NextResponse.json(
        { error: "Bu foydalanuvchini o'zgartirish huquqingiz yo'q" },
        { status: 403 }
      );
    }

    const data: {
      fullName?: string;
      phone?: string | null;
      email?: string | null;
      role?: Role;
      branchId?: string | null;
      isActive?: boolean;
      passwordHash?: string;
      sessionVersion?: number;
      birthDate?: string | null;
    } = {};

    // Tug'ilgan sana (ixtiyoriy, YYYY-MM-DD): tug'ilgan kun tabrigi uchun
    if (body.birthDate !== undefined) {
      if (body.birthDate === null || body.birthDate === '') data.birthDate = null;
      else if (isValidBirthDate(body.birthDate, todayYmd())) data.birthDate = body.birthDate;
      else return NextResponse.json({ error: "Tug'ilgan sanani to'g'ri kiriting" }, { status: 400 });
    }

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
      const phone = body.phone === undefined ? target.phone : phoneValue;
      const email =
        body.email === undefined
          ? target.email
          : body.email
            ? String(body.email).trim().toLowerCase()
            : null;
      if (!phone && !email) {
        return NextResponse.json(
          { error: 'Telefon raqam yoki email kiritish majburiy' },
          { status: 400 }
        );
      }
      const clash = await prisma.user.findFirst({
        where: {
          id: { not: target.id },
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

    if (body.role !== undefined && body.role !== target.role) {
      if (isSelf) {
        return NextResponse.json(
          { error: "O'z rolingizni o'zgartira olmaysiz" },
          { status: 400 }
        );
      }
      if (!allowedRoles.includes(body.role as Role)) {
        return NextResponse.json({ error: "Bu rolni berish huquqingiz yo'q" }, { status: 403 });
      }
      data.role = body.role as Role;
    }

    if (body.branchId !== undefined) {
      const branchId = body.branchId ? String(body.branchId) : null;
      if (branchId && !(await branchInCenter(branchId, currentUser.centerId))) {
        return NextResponse.json({ error: 'Tanlangan filial topilmadi' }, { status: 400 });
      }
      data.branchId = branchId;
    }

    if (body.isActive !== undefined) {
      if (isSelf && !body.isActive) {
        return NextResponse.json(
          { error: "O'zingizni faolsizlantira olmaysiz" },
          { status: 400 }
        );
      }
      data.isActive = Boolean(body.isActive);
    }

    if (body.password) {
      const password = String(body.password);
      if (password.length < 6) {
        return NextResponse.json(
          { error: "Parol kamida 6 ta belgidan iborat bo'lishi kerak" },
          { status: 400 }
        );
      }
      data.passwordHash = await hashPassword(password);
      data.sessionVersion = (target.sessionVersion ?? 0) + 1;
    }

    // Guruhi bor o'qituvchini boshqa rolga o'tkazib bo'lmaydi
    if (data.role && target.role === 'TEACHER') {
      const groups = await prisma.group.count({ where: { teacherId: target.id } });
      if (groups > 0) {
        return NextResponse.json(
          { error: "Bu o'qituvchining guruhlari bor. Avval guruhlarni boshqa o'qituvchiga o'tkazing." },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data,
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
        birthDate: true,
        branch: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ user: updated });
  } catch (error) {
    console.error('Update user error:', error);
    return NextResponse.json(
      { error: "Foydalanuvchini yangilashda xatolik yuz berdi" },
      { status: 500 }
    );
  }
}
