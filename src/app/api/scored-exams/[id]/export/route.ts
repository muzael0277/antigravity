import { NextRequest, NextResponse } from 'next/server';
import { buildWorkbookBuffer } from '@/lib/excel';
import { can } from '@/lib/permissions';
import { STATUS_LABELS } from '@/lib/score-exam-core';
import { buildSheet } from '@/lib/score-exam-service';
import { requireExam } from '@/lib/score-exam-http';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Natijalar Excel'i (reyting bilan) yoki `?template=1` — import uchun bo'sh shablon (guruh o'quvchilari bilan). Eksport huquqi talab qilinadi. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await requireExam(id, 'view');
  if ('res' in r) return r.res;
  if (!(await can(r.auth.user, 'reports', 'view'))) return NextResponse.json({ error: "Eksport huquqi yo'q" }, { status: 403 });
  const { exam } = r;
  const sheet = await buildSheet(exam);
  const template = new URL(req.url).searchParams.get('template') === '1';
  const rows = sheet.rows.map((row) => {
    const o: Record<string, string | number | null> = { ID: row.studentCode, Ism: row.fullName };
    for (const c of exam.criteria) o[c.name] = template ? null : (row.scores[c.id] ?? null);
    if (!template) {
      o['Jami ball'] = row.entered ? row.total : null;
      o['Foiz'] = row.percent;
      o['Natija'] = STATUS_LABELS[row.status];
      o["O'rin"] = row.rank;
    }
    return o;
  });
  const buf = await buildWorkbookBuffer([{ name: (template ? 'Shablon' : 'Natijalar').slice(0, 31), rows }]);
  const base = exam.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'imtihon';
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': XLSX,
      'Content-Disposition': `attachment; filename="${base}_${template ? 'shablon' : 'natijalar'}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
