import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import type { ExamUser } from '@/lib/exam-service';

/** Joriy foydalanuvchi (markazga biriktirilgan bo'lsa) */
export async function currentExamUser(): Promise<ExamUser | null> {
  const user = await getCurrentUser();
  if (!user || !user.centerId || !user.isActive) return null;
  return { id: user.id, role: user.role, centerId: user.centerId };
}

export const unauthorized = () => NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });

export function svcResponse(
  r: { ok: false; status: number; error: string } | { ok: true; data: unknown },
  okStatus = 200,
) {
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r.data, { status: okStatus });
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  const body = await req.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export function serverError(where: string, err: unknown) {
  console.error(`${where} error:`, err);
  return NextResponse.json({ error: 'Serverda xatolik yuz berdi' }, { status: 500 });
}

/** Test rasmi / audiosi: sahifada ko'rsatish uchun (faqat ruxsat etilgan media turlari) */
export function inlineMediaResponse(buf: Buffer, mime: string) {
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Content-Disposition': 'inline',
      'Content-Length': String(buf.length),
      'Accept-Ranges': 'none',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=300',
    },
  });
}
