import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, getCurrentUser, signToken } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { newCenterPlanData } from '@/lib/plan-service';

function slugify(text: string) {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const random = Math.floor(1000 + Math.random() * 9000);
  return `${base || 'markaz'}-${random}`;
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Avtorizatsiyadan o‘tilmagan' }, { status: 401 });
    }

    if (user.centerId) {
      return NextResponse.json(
        { error: 'Siz allaqachon o‘quv markaziga biriktirilgansiz' },
        { status: 400 }
      );
    }

    const body = await req.json();
    const name = String(body.name || '').trim();
    const phone = body.phone ? String(body.phone).trim() : null;
    const address = body.address ? String(body.address).trim() : null;

    if (!name || name.length < 2) {
      return NextResponse.json(
        { error: "Markaz nomi kamida 2 ta harfdan iborat bo'lishi kerak" },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const center = await tx.center.create({
        data: {
          name,
          slug: slugify(name),
          phone,
          address,
          ...newCenterPlanData(),
        },
      });

      const mainBranch = await tx.branch.create({
        data: {
          centerId: center.id,
          name: 'Asosiy filial',
          phone,
          address,
          isMain: true,
        },
      });

      const updatedUser = await tx.user.update({
        where: { id: user.id },
        data: {
          centerId: center.id,
          branchId: mainBranch.id,
          role: 'ADMIN',
        },
      });

      return { center, mainBranch, updatedUser };
    });

    const token = await signToken({
      userId: result.updatedUser.id,
      role: result.updatedUser.role,
      centerId: result.center.id,
      sv: result.updatedUser.sessionVersion ?? 0,
    });

    const response = NextResponse.json(
      { center: result.center, branch: result.mainBranch },
      { status: 201 }
    );

    response.cookies.set(AUTH_COOKIE_NAME, token, AUTH_COOKIE_OPTIONS);

    return response;
  } catch (error) {
    console.error('Create center error:', error);
    return NextResponse.json(
      { error: 'Markaz yaratishda xatolik yuz berdi' },
      { status: 500 }
    );
  }
}

/** Markaz ma'lumotlarini tahrirlash (faqat ADMIN) */
export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'settings', 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const body = await req.json();
    const name = String(body.name || '').trim().slice(0, 120);
    const phone = String(body.phone || '').trim().slice(0, 40) || null;
    const address = String(body.address || '').trim().slice(0, 300) || null;
    if (name.length < 2) {
      return NextResponse.json(
        { error: "Markaz nomi kamida 2 ta harfdan iborat bo'lishi kerak" },
        { status: 400 }
      );
    }
    const old = await prisma.center.findUnique({
      where: { id: user.centerId },
      select: { id: true, name: true, phone: true, address: true },
    });
    const center = await prisma.center.update({
      where: { id: user.centerId },
      data: { name, phone, address },
      select: { id: true, name: true, phone: true, address: true },
    });
    audit(user, {
      section: 'settings',
      action: 'UPDATE',
      entityType: 'Center',
      entityId: center.id,
      summary: "Markaz ma'lumotlari o'zgartirildi",
      before: old,
      after: center,
    });
    return NextResponse.json({ center });
  } catch (error) {
    console.error('Center PATCH error:', error);
    return NextResponse.json({ error: 'Markazni saqlashda xatolik' }, { status: 500 });
  }
}
