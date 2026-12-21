import { NextRequest, NextResponse } from 'next/server';
import { connection } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DOC_LABELS, isVerifyToken, maskHolder } from '@/lib/document-core';
import { checkRateLimit, clientIp, rateLimitResponse } from '@/lib/rate-limit';

/**
 * Ommaviy tekshiruv (QR): faqat hujjat turi, raqami, sanasi, markaz nomi, holati va MASKALANGAN ism ("Ali V.").
 * Telefon, ID, manzil, guruh, ball va boshqa shaxsiy ma'lumot qaytarilmaydi. Token tasodifiy (taxmin qilib bo'lmaydi).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const rl = await checkRateLimit(`doc-verify:${clientIp(req)}`, 60, 5 * 60 * 1000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);
  if (!isVerifyToken(token)) return NextResponse.json({ valid: false }, { status: 404 });
  const d = await prisma.issuedDocument.findUnique({ where: { token }, select: { kind: true, number: true, holderName: true, createdAt: true, revokedAt: true, center: { select: { name: true } } } });
  if (!d) return NextResponse.json({ valid: false }, { status: 404 });
  return NextResponse.json(
    { valid: !d.revokedAt, revoked: !!d.revokedAt, kind: DOC_LABELS[d.kind as keyof typeof DOC_LABELS] ?? d.kind, number: d.number, center: d.center.name, holder: maskHolder(d.holderName), issuedAt: d.createdAt.toISOString().slice(0, 10) },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
