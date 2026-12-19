/**
 * Fon ishlari monitoringi: har bir ishga tushirish `job_runs` jadvalida bitta yozuv
 * (ish nomi, boshlanish/tugash vaqti, davomiyligi, holati, qayta ishlangan va xato bo'lgan yozuvlar, xato tafsiloti).
 * Faqat qo'shiladi: yozuvlar o'chirilmaydi va tahrirlanmaydi (tugagach holat va hisoblagichlar belgilanadi).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export const JOB_BILLING = 'billing.charges';
export const JOB_MESSAGES = 'messages.auto';
export const JOB_CONTENT = 'content.publish';

export const JOB_LABELS: Record<string, string> = {
  [JOB_BILLING]: 'Avtomatik hisoblash',
  [JOB_MESSAGES]: 'Avtomatik xabarlar (qarz va tug\'ilgan kun)',
  [JOB_CONTENT]: 'Rejalashtirilgan postlarni joylash',
};

/** Qayta urinish mumkin bo'lgan ishlar (idempotent bo'lgani uchun xavfsiz) */
export const RETRYABLE_JOBS = new Set([JOB_BILLING, JOB_MESSAGES]);

export type JobTrigger = 'CRON' | 'MANUAL' | 'RETRY';
export type JobStatus = 'RUNNING' | 'SUCCESS' | 'PARTIAL' | 'FAILED';

export interface JobOutcome {
  processed: number;
  failed: number;
  errors?: { ref: string; message: string }[];
  detail?: Record<string, number | string | boolean>;
}

const MAX_ERRORS = 20;

/** Natijadan holat: xato yo'q = SUCCESS; hammasi xato = FAILED; aralash = PARTIAL */
export function statusFor(o: Pick<JobOutcome, 'processed' | 'failed'>): JobStatus {
  if (o.failed <= 0) return 'SUCCESS';
  return o.processed > 0 && o.failed >= o.processed ? 'FAILED' : 'PARTIAL';
}

/**
 * Ishni bajaradi va natijasini yozadi. Ish istisno tashlasa ham yozuv FAILED bilan yopiladi va istisno
 * qayta tashlanadi (chaqiruvchi o'zi hal qiladi). Yozuvni yaratish/yopish xatosi ishning o'zini buzmaydi.
 */
export async function runJob(
  meta: { name: string; centerId: string | null; trigger: JobTrigger; actorId?: string | null; retryOfId?: string | null },
  body: () => Promise<JobOutcome>
): Promise<{ jobId: string | null; status: JobStatus; processed: number; failed: number; detail: JobOutcome['detail'] }> {
  const startedAt = Date.now();
  let jobId: string | null = null;
  try {
    const row = await prisma.jobRun.create({
      data: {
        name: meta.name,
        centerId: meta.centerId,
        trigger: meta.trigger,
        actorId: meta.actorId ?? null,
        retryOfId: meta.retryOfId ?? null,
      },
      select: { id: true },
    });
    jobId = row.id;
  } catch (e) {
    console.error('Job run create error:', e);
  }

  const close = async (data: Prisma.JobRunUpdateInput) => {
    if (!jobId) return;
    try {
      await prisma.jobRun.update({ where: { id: jobId }, data: { ...data, finishedAt: new Date(), durationMs: Date.now() - startedAt } });
    } catch (e) {
      console.error('Job run close error:', e);
    }
  };

  try {
    const out = await body();
    const status = statusFor(out);
    await close({
      status,
      processed: out.processed,
      failed: out.failed,
      detail: out.detail ?? Prisma.DbNull,
      errorDetails: out.errors && out.errors.length > 0 ? out.errors.slice(0, MAX_ERRORS) : Prisma.DbNull,
    });
    return { jobId, status, processed: out.processed, failed: out.failed, detail: out.detail };
  } catch (e) {
    await close({
      status: 'FAILED',
      failed: 1,
      errorDetails: [{ ref: meta.name, message: e instanceof Error ? e.message.slice(0, 300) : "Noma'lum xato" }],
    });
    throw e;
  }
}

/** Ro'yxat uchun: markazning fon ishlari, eng yangisi birinchi */
export async function listJobRuns(centerId: string, opts: { name?: string; take?: number } = {}) {
  return prisma.jobRun.findMany({
    where: { centerId, ...(opts.name ? { name: opts.name } : {}) },
    orderBy: { startedAt: 'desc' },
    take: Math.min(Math.max(opts.take ?? 50, 1), 200),
  });
}
