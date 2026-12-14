import { NextRequest } from 'next/server';
import { getStudentExamState, startAttempt } from '@/lib/exam-service';
import { currentExamUser, serverError, svcResponse, unauthorized } from '@/lib/exam-http';

type Ctx = { params: Promise<{ id: string }> };

/** O'quvchi (yoki ota-ona, ?studentId=) uchun test holati va urinishlar ro'yxati */
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    const { id } = await ctx.params;
    const studentId = new URL(req.url).searchParams.get('studentId');
    return svcResponse(await getStudentExamState(user, id, studentId));
  } catch (err) {
    return serverError('Exam state', err);
  }
}

/** Urinishni boshlash (ochiq urinish bo'lsa, o'shani qaytaradi) */
export async function POST(_req: NextRequest, ctx: Ctx) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    const { id } = await ctx.params;
    return svcResponse(await startAttempt(user, id));
  } catch (err) {
    return serverError('Exam start', err);
  }
}
