import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { DOC_LABELS } from '@/lib/document-core';
import { issueDocuments, parentLoginCard } from '@/lib/document-service';
import { canIssueKind, fail, guarded, origin, parseKind, requireDocs } from '@/lib/document-http';

/**
 * Hujjat berish: ketma-ket raqam + QR tokeni bilan yoziladi va HTML qaytadi (chop etish brauzerda).
 * Ota-ona kirish kartasi: raqamlanmaydi; yangi bir martalik parol, `Cache-Control: no-store`.
 */
export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    const { d } = a;
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const kind = parseKind(body?.kind);
    if (!kind || !body) return fail("Hujjat turi noto'g'ri", 400);
    if (!canIssueKind(d, kind)) return fail("Huquq yo'q", 403);
    const org = origin(req);
    if (kind === 'PARENT_LOGIN_CARD') {
      if (typeof body.parentId !== 'string') return fail('Ota-onani tanlang', 400);
      const r = await parentLoginCard({ centerId: d.centerId, parentId: body.parentId, origin: org });
      audit(d.user, { section: 'students', action: 'UPDATE', entityType: 'User', entityId: body.parentId, summary: `Ota-ona kirish kartasi berildi (yangi parol): ${r.parentName}` });
      return NextResponse.json({ documents: [{ id: null, number: null, holder: r.parentName, html: r.html }] }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const docs = await issueDocuments({
      centerId: d.centerId, kind, origin: org, createdById: d.user.id,
      studentIds: Array.isArray(body.studentIds) ? body.studentIds.filter((x): x is string => typeof x === 'string') : typeof body.studentId === 'string' ? [body.studentId] : [],
      groupId: typeof body.groupId === 'string' ? body.groupId : null, teacherId: d.isTeacher ? d.user.id : null, params: body.params,
    });
    audit(d.user, { section: 'students', action: 'CREATE', entityType: 'IssuedDocument', entityId: docs[0].id ?? kind, summary: `${DOC_LABELS[kind]} berildi: ${docs.map((x) => x.number).join(', ')}` });
    return NextResponse.json({ documents: docs }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  });
}
