import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { estimateRule } from '@/lib/messages';
import { DEFAULT_TEXTS, isMessageEvent, previewText, SAMPLE_VARS } from '@/lib/sms-core';

const MAX_TEXT = 1000;
const str = (v: unknown, max = MAX_TEXT) => (typeof v === 'string' ? v.slice(0, max) : '');

/**
 * Xabar ko'rinishi: matn namunaviy qiymatlar bilan, SMS belgilari/qismlari soni va (kunlik hodisalar uchun)
 * bugun yuboriladigan xabarlar taxmini. Hech narsa yuborilmaydi va bazaga yozilmaydi.
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireMessagesUser();
  if (error) return error;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !isMessageEvent(body.event)) return NextResponse.json({ error: "Noto'g'ri hodisa" }, { status: 400 });
  const event = body.event;
  const saved = await prisma.messageRule.findUnique({ where: { centerId_event: { centerId: user.centerId, event } } });
  const studentText = str(body.studentText).trim() || saved?.studentText || DEFAULT_TEXTS[event].student;
  const parentText = str(body.parentText).trim() || saved?.parentText || DEFAULT_TEXTS[event].parent;
  const center = await prisma.center.findUnique({ where: { id: user.centerId }, select: { name: true } });
  const vars = { ...SAMPLE_VARS, school: center?.name || SAMPLE_VARS.school };
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const rule = {
    ...(saved ?? { id: 'preview', centerId: user.centerId, event, createdAt: new Date(), updatedAt: new Date(), updatedById: null }),
    event,
    enabled: true,
    sendSms: bool(body.sendSms, saved?.sendSms ?? true),
    sendTelegram: bool(body.sendTelegram, saved?.sendTelegram ?? false),
    toStudent: bool(body.toStudent, saved?.toStudent ?? true),
    toParent: bool(body.toParent, saved?.toParent ?? true),
    studentText,
    parentText,
    daysOfMonth: typeof body.daysOfMonth === 'string' ? body.daysOfMonth : saved?.daysOfMonth ?? '5',
    minDebt: typeof body.minDebt === 'number' ? body.minDebt : saved?.minDebt ?? null,
    daysBefore: typeof body.daysBefore === 'number' ? body.daysBefore : saved?.daysBefore ?? (event === 'TRIAL_REMINDER' ? 1 : 3),
  };
  const estimate = await estimateRule(user.centerId, rule as never);
  return NextResponse.json({ student: previewText(studentText, vars), parent: previewText(parentText, vars), estimate });
}
