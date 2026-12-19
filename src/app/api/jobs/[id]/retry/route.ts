import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { chargesJobBody } from '@/lib/billing-service';
import { messagesJobBody } from '@/lib/messages';
import { JOB_BILLING, JOB_MESSAGES, RETRYABLE_JOBS, runJob } from '@/lib/job-runs';

/**
 * Fon ishini qayta ishga tushirish. Faqat idempotent ishlar (hisoblash, avtomatik xabarlar) qayta ishlatiladi:
 * allaqachon bajarilgan qismi takrorlanmaydi (hisoblarda `uniqueKey`, xabarlarda `dedupeKey`).
 * Muvaffaqiyatli tugagan va hozir ishlayotgan ishni qayta urib bo'lmaydi. Yangi yozuv `retryOfId` bilan bog'lanadi.
 */
export async function POST(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    const { id } = await context.params;
    const job = await prisma.jobRun.findFirst({ where: { id, centerId: user.centerId } });
    if (!job) return NextResponse.json({ error: 'Ish topilmadi' }, { status: 404 });
    if (!RETRYABLE_JOBS.has(job.name)) {
      return NextResponse.json({ error: "Bu ishni qayta ishga tushirib bo'lmaydi" }, { status: 400 });
    }
    const allowed =
      job.name === JOB_BILLING ? await can(user, 'finance', 'create') : await can(user, 'messages', 'create');
    if (!allowed) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    if (job.status === 'RUNNING') {
      return NextResponse.json({ error: 'Ish hozir bajarilmoqda' }, { status: 409 });
    }
    if (job.status === 'SUCCESS') {
      return NextResponse.json({ error: 'Ish muvaffaqiyatli tugagan, qayta urinish kerak emas' }, { status: 409 });
    }

    const centerId = user.centerId;
    const run = await runJob(
      { name: job.name, centerId, trigger: 'RETRY', actorId: user.id, retryOfId: job.id },
      job.name === JOB_BILLING ? () => chargesJobBody(centerId, 'BUTTON', user.id) : () => messagesJobBody(centerId)
    );
    audit(user, {
      section: job.name === JOB_BILLING ? 'finance' : 'messages',
      action: 'CREATE',
      entityType: 'JobRun',
      entityId: run.jobId,
      summary: `Fon ishi qayta ishga tushirildi: ${job.name === JOB_MESSAGES ? 'avtomatik xabarlar' : 'hisoblash'}`,
      after: { retryOf: job.id, status: run.status, processed: run.processed, failed: run.failed },
    });
    return NextResponse.json({ jobId: run.jobId, status: run.status, processed: run.processed, failed: run.failed });
  } catch (error) {
    console.error('Job retry error:', error);
    return NextResponse.json({ error: 'Qayta ishga tushirishda xatolik' }, { status: 500 });
  }
}
