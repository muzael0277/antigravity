import { NextRequest } from 'next/server';
import { submitAttempt } from '@/lib/exam-service';
import { currentExamUser, readJson, serverError, svcResponse, unauthorized } from '@/lib/exam-http';

/** Testni topshirish: baho serverda, saqlangan savollardan hisoblanadi */
export async function POST(req: NextRequest, ctx: { params: Promise<{ attemptId: string }> }) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    const { attemptId } = await ctx.params;
    const body = await readJson(req);
    return svcResponse(await submitAttempt(user, attemptId, body?.answers ?? null));
  } catch (err) {
    return serverError('Attempt submit', err);
  }
}
