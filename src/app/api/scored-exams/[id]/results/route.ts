import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { saveResults, type ResultEntry } from '@/lib/score-exam-service';
import { requireExam } from '@/lib/score-exam-http';

/** Ballarni saqlash: `{ results: [{ studentId, scores: { [mezonId]: ball|null }, note? }] }`. Hammasi yoki hech narsa. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await requireExam(id, 'edit');
  if ('res' in r) return r.res;
  const body = (await req.json().catch(() => null)) as { results?: ResultEntry[] } | null;
  const out = await saveResults(r.exam, body?.results ?? []);
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  audit(r.auth.user, { section: 'tests', action: 'UPDATE', entityType: 'ScoredExam', entityId: r.exam.id, summary: `Imtihon natijalari saqlandi (${out.saved} ta): ${r.exam.title}` });
  return NextResponse.json({ saved: out.saved });
}
