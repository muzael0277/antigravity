import { NextRequest, NextResponse } from 'next/server';
import { convertPoints } from '@/lib/gamify-service';
import { fail, guarded, requireGamify } from '@/lib/gamify-http';

/** O'quvchi o'z ballini tangaga almashtiradi (kurs markaz sozlamasidan; atomik) */
export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    if (!a.g.isStudent) return fail("Faqat o'quvchi almashtira oladi", 403);
    const body = (await req.json().catch(() => null)) as { coins?: unknown } | null;
    return NextResponse.json(await convertPoints(a.g.centerId, a.g.user.id, Number(body?.coins)));
  });
}
