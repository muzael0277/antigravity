import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { isDateString } from '@/lib/dates';

/**
 * Faollik tarixi (audit log). Faqat audit.view huquqi borlar.
 * Markaz faqat sessiyadan olinadi.
 *
 * GET ?actorId=&section=&action=&from=YYYY-MM-DD&to=YYYY-MM-DD&q=&page=1&pageSize=50
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Toshkent kunining boshlanishi (UTC+5) */
function tashkentDayStart(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, -5));
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'audit', 'view'))) {
    return NextResponse.json({ error: "Faollik tarixini ko'rishga ruxsat yo'q" }, { status: 403 });
  }
  const centerId = user.centerId;
  const sp = req.nextUrl.searchParams;

  const where: Prisma.AuditLogWhereInput = { centerId };
  const actorId = sp.get('actorId');
  if (actorId) where.actorId = actorId;
  const section = sp.get('section');
  if (section) where.section = section.slice(0, 40);
  const action = sp.get('action');
  if (action) where.action = action.slice(0, 20);

  const from = sp.get('from');
  const to = sp.get('to');
  const createdAt: Prisma.DateTimeFilter = {};
  if (from && isDateString(from)) createdAt.gte = tashkentDayStart(from);
  if (to && isDateString(to)) createdAt.lt = new Date(tashkentDayStart(to).getTime() + DAY_MS);
  if (createdAt.gte || createdAt.lt) where.createdAt = createdAt;

  const q = (sp.get('q') || '').trim().slice(0, 100);
  if (q) {
    where.OR = [
      { summary: { contains: q, mode: 'insensitive' } },
      { actorName: { contains: q, mode: 'insensitive' } },
      { entityId: { equals: q } },
    ];
  }

  const pageSize = Math.min(100, Math.max(10, Number(sp.get('pageSize')) || 50));
  const page = Math.max(1, Math.floor(Number(sp.get('page')) || 1));

  const [total, items, actors] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        actorId: true,
        actorName: true,
        actorRole: true,
        section: true,
        action: true,
        entityType: true,
        entityId: true,
        summary: true,
        before: true,
        after: true,
        ip: true,
        createdAt: true,
      },
    }),
    prisma.auditLog.groupBy({
      by: ['actorId', 'actorName'],
      where: { centerId, actorId: { not: null } },
      _count: { _all: true },
      orderBy: { actorName: 'asc' },
      take: 300,
    }),
  ]);

  // Bir xodim nomi o'zgargan bo'lsa ham bitta qator bo'lsin
  const actorMap = new Map<string, string>();
  for (const a of actors) {
    if (a.actorId && !actorMap.has(a.actorId)) actorMap.set(a.actorId, a.actorName || 'Nomsiz');
  }

  return NextResponse.json({
    items,
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    actors: [...actorMap.entries()].map(([id, name]) => ({ id, name })),
  });
}
