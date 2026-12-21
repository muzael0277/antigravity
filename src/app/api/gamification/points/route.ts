import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { parsePointsInput } from '@/lib/gamify-core';
import { awardPoints } from '@/lib/gamify-service';
import { canTouchStudent, fail, guarded, requireGamify, staffOnly } from '@/lib/gamify-http';

const TEACHER_MAX = 100;

/** Ball berish/ayirish (bir yoki bir nechta o'quvchiga). Rahbar — hammaga; o'qituvchi — faqat o'z guruhlariga, faqat qo'shish, ≤100. */
export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const { g } = a;
    if (!staffOnly(g) || !(g.manage || g.isTeacher)) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return fail("So'rov noto'g'ri", 400);
    const ids = Array.isArray(body.studentIds) ? [...new Set(body.studentIds.filter((x): x is string => typeof x === 'string'))] : typeof body.studentId === 'string' ? [body.studentId] : [];
    if (ids.length === 0 || ids.length > 100) return fail("1 dan 100 gacha o'quvchi tanlang", 400);
    const p = parsePointsInput(body, { allowNegative: g.manage });
    if (!p.ok) return fail(p.error, 400);
    if (!g.manage && p.amount > TEACHER_MAX) return fail(`O'qituvchi bir marta ${TEACHER_MAX} balldan ko'p bera olmaydi`, 400);
    for (const id of ids) if (!(await canTouchStudent(g, id))) return fail("O'quvchi topilmadi yoki sizning guruhingizda emas", 404);
    const out: { studentId: string; newBadges: number }[] = [];
    for (const id of ids) {
      const r = await awardPoints({ centerId: g.centerId, studentId: id, amount: p.amount, reason: p.reason, note: p.note, createdById: g.user.id });
      out.push({ studentId: id, newBadges: r.newBadges.length });
    }
    audit(g.user, { section: 'kpi', action: 'UPDATE', entityType: 'PointEntry', entityId: ids[0], summary: `Ball ${p.amount > 0 ? '+' : ''}${p.amount}: ${ids.length} ta o'quvchi (${p.reason})` });
    return NextResponse.json({ ok: true, results: out });
  });
}
