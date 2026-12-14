import { NextRequest, NextResponse } from 'next/server';
import { examAuditSnapshot, saveExam } from '@/lib/exam-service';
import { currentExamUser, readJson, serverError, svcResponse, unauthorized } from '@/lib/exam-http';
import { audit } from '@/lib/audit';

/** Yangi onlayn test yaratish (konstruktor) */
export async function POST(req: NextRequest) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "So'rov formati noto'g'ri" }, { status: 400 });
    const result = await saveExam(user, body);
    if (result.ok) {
      const snap = await examAuditSnapshot(user.centerId, result.data.id);
      audit(user, {
        section: 'tests',
        action: 'CREATE',
        entityType: 'Assignment',
        entityId: result.data.id,
        summary: `Onlayn test yaratildi: ${snap?.title ?? ''}`,
        after: snap,
      });
    }
    return svcResponse(result, 201);
  } catch (err) {
    return serverError('Exam create', err);
  }
}
