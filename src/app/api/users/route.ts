import { NextRequest, NextResponse } from 'next/server';
import { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { getCreatableRoles, hasPermission } from '@/lib/permissions';
import { branchInCenter } from '@/lib/tenant';

function normalizePhone(value: string) {
  return value.replace(/[\s()-]/g, '').trim();
}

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
    const rawPhone = body.phone ? normalizePhone(String(body.phone)) : null;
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
