import { after, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { audit } from '@/lib/audit';
import { flushQueued, isQuietNow } from '@/lib/messages';
import { parseQuiet } from '@/lib/sms-core';

/** Jim soatlar (Asia/Tashkent): avtomatik xabarlar shu oraliqda yuborilmaydi, navbatda kutadi */
export async function GET() {
  const { user, error } = await requireMessagesUser();
  if (error) return error;
  after(() => flushQueued(user.centerId));
  const [s, queued, quietNow] = await Promise.all([
    prisma.messageSettings.findUnique({ where: { centerId: user.centerId }, select: { quietFrom: true, quietTo: true } }),
    prisma.messageLog.count({ where: { centerId: user.centerId, status: 'QUEUED' } }),
    isQuietNow(user.centerId),
  ]);
  return NextResponse.json({ from: s?.quietFrom ?? null, to: s?.quietTo ?? null, queued, quietNow });
}

export async function PUT(req: NextRequest) {
  const { user, error } = await requireMessagesUser({ adminOnly: true });
  if (error) return error;
  const body = (await req.json().catch(() => null)) as { from?: unknown; to?: unknown } | null;
  const q = parseQuiet(body?.from, body?.to);
  if (!q.ok) return NextResponse.json({ error: q.error }, { status: 400 });
  await prisma.messageSettings.upsert({
    where: { centerId: user.centerId },
    create: { centerId: user.centerId, quietFrom: q.from, quietTo: q.to },
    update: { quietFrom: q.from, quietTo: q.to },
  });
  audit(user, { section: 'messages', action: 'UPDATE', entityType: 'MessageSettings', entityId: user.centerId, summary: q.from ? `Jim soatlar: ${q.from}–${q.to}` : "Jim soatlar o'chirildi", after: { quietFrom: q.from, quietTo: q.to } });
  // Yangi oraliq hozirgi vaqtni qamramasa, navbatdagilar yuboriladi
  const flushed = await flushQueued(user.centerId);
  return NextResponse.json({ ok: true, from: q.from, to: q.to, flushed });
}
