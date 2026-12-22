import { after, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { audienceRecipients, countByChannel, flushQueued } from '@/lib/messages';
import { parseAudience } from '@/lib/sms-core';
import { smsMode } from '@/lib/sms';
import { botForCenter } from '@/lib/telegram';

/** Ommaviy yuborish sahifasi uchun tanlovlar: guruhlar, kurslar, shablonlar, SMS rejimi */
export async function GET() {
  const { user, error } = await requireMessagesUser();
  if (error) return error;
  const centerId = user.centerId;
  // Sahifa ochilganda jim soatdan qolgan navbat ham yuboriladi
  after(() => flushQueued(centerId));
  const [groups, courses, templates, mode, bot] = await Promise.all([
    prisma.group.findMany({
      where: { centerId },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true, isActive: true, _count: { select: { students: true } } },
    }),
    prisma.course.findMany({ where: { centerId }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.messageTemplate.findMany({
      where: { centerId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, text: true },
    }),
    smsMode(centerId),
    botForCenter(centerId),
  ]);
  return NextResponse.json({
    groups: groups.map((g) => ({ id: g.id, name: g.name, isActive: g.isActive, students: g._count.students })),
    courses,
    templates,
    smsMode: mode,
    telegramConnected: !!bot,
  });
}

/** Qabul qiluvchilar sonini oldindan hisoblash (hech narsa yuborilmaydi) */
export async function POST(req: NextRequest) {
  const { user, error } = await requireMessagesUser({ action: 'create' });
  if (error) return error;
  const body = await req.json().catch(() => ({}));
  const parsed = parseAudience(body.audience);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const toStudents = body.toStudents !== false;
  const toParents = parsed.audience.type === 'leads' ? false : body.toParents === true;
  const channels = { sms: body.sms !== false, telegram: parsed.audience.type === 'leads' ? false : body.telegram === true };

  const { subjects, recipients } = await audienceRecipients(user.centerId, parsed.audience, { toStudents, toParents });
  const counts = countByChannel(recipients, channels);
  return NextResponse.json({
    subjects,
    recipients: recipients.length,
    ...counts,
    sample: recipients.slice(0, 5).map((r) => ({
      name: r.name,
      type: r.recipientType,
      phone: r.phone ? `+${r.phone}` : null,
      telegram: !!r.telegramId,
      vars: r.vars,
    })),
  });
}
