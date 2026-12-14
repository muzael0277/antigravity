import { NextRequest } from 'next/server';
import { getExamResults } from '@/lib/exam-service';
import { currentExamUser, serverError, svcResponse, unauthorized } from '@/lib/exam-http';

/** Test natijalari jadvali (ustoz: o'z guruhi; admin/menejer: markaz bo'yicha) */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    const { id } = await ctx.params;
    return svcResponse(await getExamResults(user, id));
  } catch (err) {
    return serverError('Exam results', err);
  }
}
