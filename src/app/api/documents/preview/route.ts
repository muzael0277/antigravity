import { NextRequest, NextResponse } from 'next/server';
import { previewDocument } from '@/lib/document-service';
import { canIssueKind, fail, guarded, origin, parseKind, requireDocs } from '@/lib/document-http';

/** Chop etishdan oldin ko'rish: raqamsiz, "NAMUNA" belgisi bilan, bazaga yozilmaydi. */
export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    const { d } = a;
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const kind = parseKind(body?.kind);
    if (!kind || !body) return fail("Hujjat turi noto'g'ri", 400);
    if (!canIssueKind(d, kind)) return fail("Huquq yo'q", 403);
    const html = await previewDocument({
      centerId: d.centerId, kind, origin: origin(req), studentId: typeof body.studentId === 'string' ? body.studentId : null,
      groupId: typeof body.groupId === 'string' ? body.groupId : null, teacherId: d.isTeacher ? d.user.id : null, params: body.params,
    });
    return NextResponse.json({ html });
  });
}
