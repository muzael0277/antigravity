import { NextRequest, NextResponse } from 'next/server';
import { studentSummary } from '@/lib/gamify-service';
import { canTouchStudent, fail, guarded, requireGamify, staffOnly } from '@/lib/gamify-http';

/** Xodim: o'quvchining ball/tanga/nishon/sovg'a tarixi (o'qituvchi — faqat o'z guruhi o'quvchisi) */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const { g } = a;
    if (!staffOnly(g)) return fail("Huquq yo'q", 403);
    if (!(await canTouchStudent(g, id))) return fail("O'quvchi topilmadi", 404);
    return NextResponse.json(await studentSummary(g.centerId, id));
  });
}
