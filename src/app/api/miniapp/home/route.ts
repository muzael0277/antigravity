import { NextResponse } from 'next/server';
import { connection } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { getAccess } from '@/lib/permissions';
import { tashkentYmd } from '@/lib/billing';
import { getBalances } from '@/lib/billing-service';
import { isOverdue } from '@/lib/staff-task-core';
import { resolveModules } from '@/lib/miniapp-core';
import { brandingOf } from '@/lib/miniapp-service';

/** Mini App bosh ekrani: brending, rolga mos modullar va qisqa ko'rsatkichlar (faqat o'z ma'lumoti). */
export async function GET() {
  await connection();
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  const centerId = user.centerId;
  const center = await prisma.center.findUnique({
    where: { id: centerId },
    select: { name: true, phone: true, address: true, miniAppConfig: true },
  });
  if (!center) return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  const branding = brandingOf(center);
  const access = await getAccess(user);
  const modules = resolveModules(user.role, branding.hiddenModules, ([s, a]) => access.can(s as never, a)).map((m) => ({
    key: m.key, label: m.label, description: m.description, href: m.href,
  }));
  const { hiddenModules: _h, ...pub } = branding;
  void _h;

  const cards: { label: string; value: string; tone?: 'danger' | 'ok' }[] = [];
  const today = tashkentYmd(new Date());
  if (user.role === 'STUDENT') {
    const bal = (await getBalances(centerId, [user.id])).get(user.id);
    if (bal) cards.push({ label: 'Balans (UZS)', value: String(bal.balance), tone: bal.balance < 0 ? 'danger' : 'ok' });
  } else if (user.role === 'PARENT') {
    const links = await prisma.parentStudent.findMany({
      where: { parentId: user.id, centerId },
      select: { student: { select: { id: true, fullName: true } } },
    });
    const bals = await getBalances(centerId, links.map((l) => l.student.id));
    for (const l of links) {
      const b = bals.get(l.student.id)?.balance ?? 0;
      cards.push({ label: `${l.student.fullName} — balans (UZS)`, value: String(b), tone: b < 0 ? 'danger' : 'ok' });
    }
  } else {
    const open = await prisma.staffTask.findMany({
      where: { centerId, assigneeId: user.id, status: { notIn: ['DONE', 'CANCELLED'] } },
      select: { status: true, dueDate: true },
      take: 500,
    });
    cards.push({ label: 'Ochiq vazifalar', value: String(open.length) });
    const late = open.filter((t) => isOverdue(t.dueDate, t.status, today)).length;
    if (late) cards.push({ label: 'Kechikkan', value: String(late), tone: 'danger' });
  }
  return NextResponse.json({ user: { fullName: user.fullName, role: user.role }, branding: pub, modules, cards });
}
