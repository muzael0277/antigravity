import { NextRequest, NextResponse } from 'next/server';
import { connection } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getConfig, leaderboard, studentSummary } from '@/lib/gamify-service';
import { maskName } from '@/lib/gamify-core';
import { fail, guarded, parentOwnsChild, requireGamify } from '@/lib/gamify-http';

/** O'quvchi o'zini, ota-ona farzandini (`?studentId=`) ko'radi: balans, nishonlar, tarix, so'rovlar, reyting (ismlar maskalangan). */
export async function GET(req: NextRequest) {
  await connection();
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const { g } = a;
    let studentId: string;
    if (g.isStudent) studentId = g.user.id;
    else if (g.isParent) {
      const asked = new URL(req.url).searchParams.get('studentId');
      const links = await prisma.parentStudent.findMany({ where: { centerId: g.centerId, parentId: g.user.id }, select: { studentId: true } });
      studentId = asked && links.some((l) => l.studentId === asked) ? asked : (links[0]?.studentId ?? '');
      if (!studentId || !(await parentOwnsChild(g, studentId))) return fail("Farzand topilmadi", 404);
    } else return fail("Bu sahifa o'quvchi va ota-ona uchun", 403);
    const [summary, cfg, board] = await Promise.all([studentSummary(g.centerId, studentId), getConfig(g.centerId), leaderboard(g.centerId, 'month')]);
    const mine = board.find((b) => b.studentId === studentId);
    return NextResponse.json({
      ...summary,
      pointsPerCoin: cfg.pointsPerCoin,
      canConvert: g.isStudent,
      rank: mine ? { rank: mine.rank, points: mine.points, of: board.length } : null,
      top: board.slice(0, 10).map((b) => ({ rank: b.rank, name: maskName(b.fullName), points: b.points, me: b.studentId === studentId })),
    });
  });
}
