import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { chargesJobBody } from '@/lib/billing-service';
import { JOB_BILLING, runJob } from '@/lib/job-runs';

/**
 * "Muddati kelganlarni hisoblash" tugmasi: faqat joriy markaz uchun, cron bilan bir xil mantiq.
 * Natija fon ishlari monitoringida qayd etiladi (`jobId`). Qayta bosish xavfsiz: hisoblar takrorlanmaydi.
 */
export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'finance', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const centerId = user.centerId;
    const run = await runJob({ name: JOB_BILLING, centerId, trigger: 'MANUAL', actorId: user.id }, () =>
      chargesJobBody(centerId, 'BUTTON', user.id)
    );
    const result = {
      created: Number(run.detail?.created ?? 0),
      enrollments: run.processed,
      failed: run.failed,
      jobId: run.jobId,
      status: run.status,
    };
    audit(user, {
      section: 'finance',
      action: 'CREATE',
      entityType: 'ChargeRun',
      entityId: run.jobId,
      summary: 'Muddati kelgan hisoblar hisoblandi (tugma)',
      after: result,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error('Run charges error:', error);
    return NextResponse.json({ error: 'Hisoblashda xatolik yuz berdi' }, { status: 500 });
  }
}
