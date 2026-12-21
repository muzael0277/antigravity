import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { notifyResults } from '@/lib/score-exam-service';
import { requireExam } from '@/lib/score-exam-http';

/** To'liq natijali o'quvchi va ota-onalarga Telegram xabari. Har natijaga bir marta (`force: true` bilan qayta). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await requireExam(id, 'edit');
  if ('res' in r) return r.res;
  const b = ((await req.json().catch(() => null)) ?? {}) as { studentIds?: unknown; force?: unknown };
  const studentIds = Array.isArray(b.studentIds) ? b.studentIds.filter((x): x is string => typeof x === 'string').slice(0, 1000) : undefined;
  const out = await notifyResults(r.exam, { studentIds, force: b.force === true });
  if (out.sent > 0) {
    audit(r.auth.user, { section: 'tests', action: 'SEND', entityType: 'ScoredExam', entityId: r.exam.id, summary: `Imtihon natijasi xabari (${out.sent} ta): ${r.exam.title}` });
  }
  return NextResponse.json(out);
}
