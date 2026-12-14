import { NextRequest, NextResponse } from 'next/server';
import { examAuditSnapshot, getExamForEdit, saveExam } from '@/lib/exam-service';
import { audit } from '@/lib/audit';
import { currentExamUser, readJson, serverError, svcResponse, unauthorized } from '@/lib/exam-http';

type Ctx = { params: Promise<{ id: string }> };

/** Testning to'liq ta'rifi (to'g'ri javoblar bilan) — faqat ustoz/admin */
export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    const { id } = await ctx.params;
    return svcResponse(await getExamForEdit(user, id));
  } catch (err) {
    return serverError('Exam get', err);
  }
}

/** Testni tahrirlash. O'quvchilar yechgan bo'lsa, faqat sozlamalar o'zgaradi. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const user = await currentExamUser();
    if (!user) return unauthorized();
    const { id } = await ctx.params;
    const body = await readJson(req);
    if (!body) return NextResponse.json({ error: "So'rov formati noto'g'ri" }, { status: 400 });
    const before = await examAuditSnapshot(user.centerId, id);
    const result = await saveExam(user, body, id);
    if (result.ok) {
      const after = await examAuditSnapshot(user.centerId, id);
      audit(user, {
        section: 'tests',
        action: 'UPDATE',
        entityType: 'Assignment',
        entityId: id,
        summary: `Onlayn test o'zgartirildi: ${after?.title ?? ''}`,
        before,
        after,
      });
    }
    return svcResponse(result);
  } catch (err) {
    return serverError('Exam update', err);
  }
}
