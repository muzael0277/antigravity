import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { parseExcelRows } from '@/lib/excel';
import { toImportRows } from '@/lib/score-exam-core';
import { importResults } from '@/lib/score-exam-service';
import { requireExam } from '@/lib/score-exam-http';

const MAX_BYTES = 5 * 1024 * 1024;

/** Excel'dan ballarni yuklash (ustunlar: ID yoki Ism + mezon nomlari). Xato qatorlar o'tkazib yuboriladi va qaytariladi. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await requireExam(id, 'edit');
  if ('res' in r) return r.res;
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Excel faylni tanlang' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Fayl hajmi 5 MB dan oshmasin' }, { status: 400 });
  const parsed = await parseExcelRows(Buffer.from(await file.arrayBuffer()));
  if (parsed.length === 0) return NextResponse.json({ error: "Excel fayl bo'sh yoki o'qib bo'lmadi" }, { status: 400 });
  const out = await importResults(r.exam, toImportRows(parsed, r.exam.criteria));
  if (out.saved > 0) {
    audit(r.auth.user, { section: 'tests', action: 'UPDATE', entityType: 'ScoredExam', entityId: r.exam.id, summary: `Imtihon natijalari Excel'dan yuklandi (${out.saved} ta): ${r.exam.title}` });
  }
  return NextResponse.json(out);
}
