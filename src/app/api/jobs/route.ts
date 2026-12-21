import { NextRequest, NextResponse, connection } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { JOB_LABELS, RETRYABLE_JOBS, listJobRuns } from '@/lib/job-runs';

/**
 * Fon ishlari monitoringi: markazning ishga tushirishlari (eng yangisi birinchi).
 * Ish nomi, boshlanish/tugash, davomiylik, holat, qayta ishlangan/xato yozuvlar, xato tafsiloti va qayta urinish imkoniyati.
 */
export async function GET(req: NextRequest) {
  // So'rov vaqtida bajariladi (sessiya cookie'siga bog'liq); try/catch ichida emas: Next build vaqtidagi to'xtatishni o'zi boshqaradi
  await connection();
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'finance', 'view'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const url = new URL(req.url);
    const name = url.searchParams.get('name');
    if (name && !(name in JOB_LABELS)) {
      return NextResponse.json({ error: "Noma'lum ish nomi" }, { status: 400 });
    }
    const take = Number(url.searchParams.get('take')) || 50;
    const rows = await listJobRuns(user.centerId, { name: name ?? undefined, take });
    return NextResponse.json({
      jobs: rows.map((r) => ({
        id: r.id,
        name: r.name,
        label: JOB_LABELS[r.name] ?? r.name,
        trigger: r.trigger,
        status: r.status,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        durationMs: r.durationMs,
        processed: r.processed,
        failed: r.failed,
        detail: r.detail,
        errorDetails: r.errorDetails,
        retryOfId: r.retryOfId,
        canRetry: RETRYABLE_JOBS.has(r.name) && r.status !== 'RUNNING' && r.status !== 'SUCCESS',
      })),
    });
  } catch (error) {
    console.error('Jobs list error:', error);
    return NextResponse.json({ error: 'Fon ishlarini yuklashda xatolik' }, { status: 500 });
  }
}
