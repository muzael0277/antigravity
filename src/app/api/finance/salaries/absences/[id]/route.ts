import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getAccess } from '@/lib/permissions';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { MAX_SALARY_MONEY } from '@/lib/salary';

/** Holat va izohni menejer (yoki admin), sababli kun summasini buxgalter (yoki admin) yozadi */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await getAccess(user)).can('salaries', 'view')) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const { id } = await params;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const row = await prisma.lessonException.findFirst({
    where: { id, centerId: user.centerId, type: 'REPLACEMENT', absentTeacherId: { not: null } },
    select: { absenceStatus: true, absenceNote: true, excusedAmount: true, date: true },
  });
  if (!row) return NextResponse.json({ error: 'Yozuv topilmadi' }, { status: 404 });

  const data: { absenceStatus?: string | null; absenceNote?: string | null; excusedAmount?: number | null } = {};
  if (b.excused !== undefined || b.note !== undefined) {
    if (user.role !== 'ADMIN' && user.role !== 'MANAGER') return NextResponse.json({ error: "Tabelni faqat menejer belgilaydi" }, { status: 403 });
    if (b.excused !== undefined) {
      data.absenceStatus = b.excused === true ? 'S' : null;
      if (b.excused !== true) data.excusedAmount = null;
    }
    if (b.note !== undefined) data.absenceNote = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : null;
  }
  if (b.amount !== undefined) {
    if (user.role !== 'ADMIN' && user.role !== 'ACCOUNTANT') return NextResponse.json({ error: 'Summani faqat buxgalter yozadi' }, { status: 403 });
    if (row.absenceStatus !== 'S') return NextResponse.json({ error: 'Summa faqat sababli (S) kun uchun yoziladi' }, { status: 409 });
    const n = b.amount === '' || b.amount === null ? null : Number(b.amount);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > MAX_SALARY_MONEY)) return NextResponse.json({ error: "Summa noto'g'ri" }, { status: 400 });
    data.excusedAmount = n;
  }
  if (!Object.keys(data).length) return NextResponse.json({ error: "O'zgartirish yo'q" }, { status: 400 });
  await prisma.lessonException.update({ where: { id }, data });
  audit(user, { section: 'salaries', action: 'UPDATE', entityType: 'LessonException', entityId: id, summary: `Tabel: ${row.date}`, before: row, after: data });
  return NextResponse.json({ ok: true });
}
