import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { LINK_CODE_TTL_MS, hashLinkCode, newLinkCode } from '@/lib/link-code';

/** Mening Instagram/Facebook ulanishlarim (har qanday rol) */
export async function GET() {
  const user = await getCurrentUser();
  if (!user?.centerId) return NextResponse.json({ error: 'Kirish talab qilinadi' }, { status: 401 });
  const links = await prisma.socialIdentity.findMany({
    where: { centerId: user.centerId, userId: user.id },
    select: { channel: true, linkedAt: true },
    orderBy: { linkedAt: 'desc' },
  });
  return NextResponse.json({ links });
}

/** Yangi ulash kodi. Oldingi ishlatilmagan kodlar bekor qilinadi. */
export async function POST() {
  const user = await getCurrentUser();
  if (!user?.centerId) return NextResponse.json({ error: 'Kirish talab qilinadi' }, { status: 401 });
  const code = newLinkCode();
  const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS);
  await prisma.$transaction([
    prisma.socialLinkCode.deleteMany({ where: { userId: user.id, usedAt: null } }),
    prisma.socialLinkCode.create({
      data: { centerId: user.centerId, userId: user.id, codeHash: hashLinkCode(code), expiresAt },
    }),
  ]);
  return NextResponse.json({ code, expiresAt: expiresAt.toISOString() });
}

/** Barcha Instagram/Facebook ulanishlarini uzish */
export async function DELETE() {
  const user = await getCurrentUser();
  if (!user?.centerId) return NextResponse.json({ error: 'Kirish talab qilinadi' }, { status: 401 });
  await prisma.socialIdentity.deleteMany({ where: { centerId: user.centerId, userId: user.id } });
  return NextResponse.json({ ok: true });
}
