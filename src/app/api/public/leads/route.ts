import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { normalizeUzPhone } from '@/lib/phone';
import { hashApiKey, parseBearer, parseSubmission } from '@/lib/lead-core';
import { createLeadCore } from '@/lib/lead-service';

/**
 * Lid qabul qilish API'si (tashqi saytlar, reklama formalari, botlar). `Authorization: Bearer exxo_lk_...`
 * Kalit markazga bog'langan: tenant faqat kalitdan olinadi, so'rovdagi `centerId` e'tiborga olinmaydi.
 * Hujjat: docs/LEAD_API.md
 */
export async function POST(req: NextRequest) {
  try {
    const key = parseBearer(req.headers.get('authorization'));
    if (!key) return NextResponse.json({ error: 'API kalit kerak: Authorization: Bearer <kalit>' }, { status: 401 });
    const row = await prisma.leadApiKey.findUnique({ where: { keyHash: hashApiKey(key) } });
    if (!row || row.revokedAt) return NextResponse.json({ error: "API kalit yaroqsiz yoki bekor qilingan" }, { status: 401 });
    if (!row.scopes.includes('leads:create')) return NextResponse.json({ error: "Kalitda 'leads:create' ruxsati yo'q" }, { status: 403 });

    const rl = await checkRateLimit(`lead-key:${row.id}`, row.rateLimitPerMin, 60_000);
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: "JSON obyekt yuboring" }, { status: 400 });
    const sub = parseSubmission(body as Record<string, unknown>);
    if (!sub.ok) return NextResponse.json({ error: sub.error }, { status: 400 });
    const phone = normalizeUzPhone(sub.data.phone);
    if (!phone.ok) return NextResponse.json({ error: phone.error }, { status: 400 });

    let branchId = row.branchId;
    if (!branchId && sub.data.branchName) {
      const b = await prisma.branch.findFirst({ where: { centerId: row.centerId, name: { equals: sub.data.branchName, mode: 'insensitive' } }, select: { id: true } });
      branchId = b?.id ?? null;
    }
    const res = await createLeadCore({
      centerId: row.centerId,
      branchId,
      fullName: sub.data.fullName,
      phone: phone.value,
      courseName: sub.data.courseName,
      notes: sub.data.notes,
      sourceId: row.sourceId,
      legacySource: 'OTHER',
      preferredTime: sub.data.preferredTime,
      customFields: sub.data.customFields,
      utm: sub.data.utm,
      channel: `API: ${row.name}`,
    });
    await prisma.leadApiKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
    // Takror: boshqa lid ma'lumoti qaytarilmaydi
    if (!res.created) return NextResponse.json({ ok: true, duplicate: true });
    return NextResponse.json({ ok: true, duplicate: false, id: res.lead.id }, { status: 201 });
  } catch (e) {
    console.error('Public lead API error:', e);
    return NextResponse.json({ error: 'Server xatosi' }, { status: 500 });
  }
}
