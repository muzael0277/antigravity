import { NextRequest, NextResponse } from 'next/server';
import { isPeriod, maskName } from '@/lib/gamify-core';
import { leaderboard } from '@/lib/gamify-service';
import { prisma } from '@/lib/prisma';
import { fail, guarded, requireGamify, staffOnly } from '@/lib/gamify-http';

/** Reyting (?period=week|month|all&groupId=). Xodim — to'liq ismlar; o'qituvchi faqat o'z guruhlari bo'yicha filtrlay oladi. */
export async function GET(req: NextRequest) {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const { g } = a;
    if (!staffOnly(g)) return fail('Huquq yo‘q', 403);
    const sp = new URL(req.url).searchParams;
    const period = isPeriod(sp.get('period')) ? (sp.get('period') as 'week' | 'month' | 'all') : 'month';
    const groupId = sp.get('groupId');
    if (groupId) {
      const grp = await prisma.group.findFirst({ where: { id: groupId, centerId: g.centerId, ...(g.manage ? {} : { teacherId: g.user.id }) }, select: { id: true } });
      if (!grp) return fail('Guruh topilmadi', 404);
    }
    const rows = await leaderboard(g.centerId, period, { groupId, limit: 100 });
    return NextResponse.json({ period, rows: rows.map((r) => ({ ...r, short: maskName(r.fullName) })) });
  });
}
