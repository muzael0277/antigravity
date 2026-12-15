import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { isPlatformAdminContact } from '@/lib/plans';
import { logPlatform } from '@/lib/platform-service';

/** Platforma egasi: istalgan markaz foydalanuvchisini faolsizlantirish yoki qayta yoqish */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requirePlatformAdmin();
  if (error) return error;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  if (typeof body?.active !== 'boolean') return NextResponse.json({ error: "Amal noto'g'ri" }, { status: 400 });
  const active: boolean = body.active;

  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, fullName: true, role: true, phone: true, email: true, center: { select: { id: true, name: true } } },
  });
  if (!target) return NextResponse.json({ error: 'Foydalanuvchi topilmadi' }, { status: 404 });
  if (!active && isPlatformAdminContact(target)) {
    return NextResponse.json({ error: "Platforma egasini faolsizlantirib bo'lmaydi" }, { status: 400 });
  }

  await prisma.user.update({
    where: { id },
    // Faolsizlantirilganda barcha qurilmalardagi sessiyalar yopiladi
    data: active ? { isActive: true } : { isActive: false, sessionVersion: { increment: 1 } },
  });
  await logPlatform(user, {
    action: active ? 'USER_UNBLOCK' : 'USER_BLOCK',
    centerId: target.center?.id,
    centerName: target.center?.name,
    summary: `${target.fullName} (${target.role}) ${active ? 'qayta yoqildi' : 'faolsizlantirildi'}`,
  });
  return NextResponse.json({ ok: true });
}
