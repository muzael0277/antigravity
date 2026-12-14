import { NextRequest, NextResponse } from 'next/server';
import { saveExam } from '@/lib/exam-service';
import { currentExamUser, readJson, serverError, svcResponse, unauthorized } from '@/lib/exam-http';

/** Yangi onlayn test yaratish (konstruktor) */
export async function POST(req: NextRequest) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "So'rov formati noto'g'ri" }, { status: 400 });
    return svcResponse(await saveExam(user, body), 201);
  } catch (err) {
    return serverError('Exam create', err);
  }
}
