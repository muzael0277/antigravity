import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { isRetryable } from '@/lib/sms-core';

const PAGE = 50;
const STATUSES = ['PENDING', 'QUEUED', 'SENDING', 'SENT', 'DRY_RUN', 'FAILED', 'SKIPPED'];

/** Xabarlar tarixi (SMS va Telegram), sahifalab */
export async function GET(req: NextRequest) {
  const { user, error } = await requireMessagesUser();
  if (error) return error;
  const sp = req.nextUrl.searchParams;
  const channel = sp.get('channel');
  const status = sp.get('status');
  const kind = sp.get('kind');
  const batchId = sp.get('batchId');
  const q = (sp.get('q') || '').trim().slice(0, 80);
  const page = Math.max(1, Math.min(1000, Number(sp.get('page')) || 1));

  const where: Prisma.MessageLogWhereInput = {
    centerId: user.centerId,
    ...(channel === 'SMS' || channel === 'TELEGRAM' ? { channel } : {}),
    ...(status && STATUSES.includes(status) ? { status } : {}),
    ...(kind === 'AUTO' || kind === 'BULK' ? { kind } : {}),
    ...(batchId ? { batchId: batchId.slice(0, 64) } : {}),
    ...(q
      ? {
          OR: [
            { recipientName: { contains: q, mode: 'insensitive' as const } },
            { phone: { contains: q.replace(/\D/g, '') || q } },
            { text: { contains: q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };

  const [rows, total, byStatus] = await Promise.all([
    prisma.messageLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * PAGE,
      take: PAGE,
      select: {
        id: true,
        channel: true,
        kind: true,
        event: true,
        recipientType: true,
        recipientName: true,
        phone: true,
        telegramId: true,
        text: true,
        parts: true,
        status: true,
        attempts: true,
        error: true,
        createdAt: true,
        sentAt: true,
        userId: true,
        studentId: true,
      },
    }),
    prisma.messageLog.count({ where }),
    prisma.messageLog.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
      _sum: { parts: true },
    }),
  ]);

  return NextResponse.json({
    rows: rows.map((r) => ({ ...r, retryable: isRetryable(r), phone: r.phone ? `+${r.phone}` : null, telegramId: r.telegramId ? true : null })),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / PAGE)),
    summary: byStatus.map((s) => ({ status: s.status, count: s._count._all, parts: s._sum.parts ?? 0 })),
  });
}
