import { NextRequest, NextResponse } from 'next/server';
import { autosaveAttempt, getAttemptView } from '@/lib/exam-service';
import { currentExamUser, readJson, serverError, svcResponse, unauthorized } from '@/lib/exam-http';

type Ctx = { params: Promise<{ attemptId: string }> };

/** Urinishni ko'rish: davom etayotgan bo'lsa varaq, yakunlangan bo'lsa natija */
export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    const { attemptId } = await ctx.params;
    return svcResponse(await getAttemptView(user, attemptId));
  } catch (err) {
    return serverError('Attempt view', err);
  }
}

/** Javoblarni avtosaqlash (muddat o'tgach qabul qilinmaydi) */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    const { attemptId } = await ctx.params;
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "So'rov formati noto'g'ri" }, { status: 400 });
    return svcResponse(await autosaveAttempt(user, attemptId, body.answers));
  } catch (err) {
    return serverError('Attempt autosave', err);
  }
}
