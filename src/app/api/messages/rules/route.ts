import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { audit } from '@/lib/audit';
import { can } from '@/lib/permissions';
import { parseMessageText } from '@/lib/messages-input';
import {
  DEFAULT_TEXTS,
  EVENT_HINTS,
  EVENT_LABELS,
  DAYS_BEFORE_EVENTS,
  DAYS_OF_MONTH_EVENTS,
  MESSAGE_EVENTS,
  isMessageEvent,
  parseDaysBefore,
  parseDaysOfMonth,
} from '@/lib/sms-core';

/** Avtomatik xabar qoidalari (har bir hodisa uchun, saqlanmagan bo'lsa standart qiymatlar) */
export async function GET() {
  const { user, error } = await requireMessagesUser();
  if (error) return error;
  const rows = await prisma.messageRule.findMany({ where: { centerId: user.centerId } });
  const rules = MESSAGE_EVENTS.map((event) => {
    const r = rows.find((x) => x.event === event);
    return {
      event,
      label: EVENT_LABELS[event],
      hint: EVENT_HINTS[event],
      enabled: r?.enabled ?? false,
      sendSms: r?.sendSms ?? true,
      sendTelegram: r?.sendTelegram ?? false,
      toStudent: r?.toStudent ?? true,
      toParent: r?.toParent ?? true,
      studentText: r?.studentText || DEFAULT_TEXTS[event].student,
      parentText: r?.parentText || DEFAULT_TEXTS[event].parent,
      daysOfMonth: r?.daysOfMonth ?? ((DAYS_OF_MONTH_EVENTS as readonly string[]).includes(event) ? '5' : null),
      minDebt: r?.minDebt ?? null,
      daysBefore: r?.daysBefore ?? ((DAYS_BEFORE_EVENTS as readonly string[]).includes(event) ? (event === 'TRIAL_REMINDER' ? 1 : 3) : null),
      updatedAt: r?.updatedAt ?? null,
    };
  });
  return NextResponse.json({ rules, canEdit: await can(user, 'settings', 'edit') });
}

/** Bitta qoidani saqlash (faqat ADMIN) */
export async function PATCH(req: NextRequest) {
  const { user, error } = await requireMessagesUser({ adminOnly: true });
  if (error) return error;
  const body = await req.json().catch(() => ({}));
  const event = body.event;
  if (!isMessageEvent(event)) return NextResponse.json({ error: "Noto'g'ri hodisa" }, { status: 400 });

  const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
  const enabled = bool(body.enabled, false);
  const sendSms = bool(body.sendSms, true);
  const sendTelegram = bool(body.sendTelegram, false);
  const toStudent = bool(body.toStudent, true);
  const toParent = bool(body.toParent, true);

  if (enabled && !sendSms && !sendTelegram) {
    return NextResponse.json({ error: 'Kamida bitta kanalni tanlang (SMS yoki Telegram)' }, { status: 400 });
  }
  if (enabled && !toStudent && !toParent) {
    return NextResponse.json({ error: "Kimga yuborilishini tanlang (o'quvchi yoki ota-ona)" }, { status: 400 });
  }
  const st = parseMessageText(body.studentText);
  if (!st.ok && toStudent) return NextResponse.json({ error: `O'quvchi matni: ${st.error}` }, { status: 400 });
  const pt = parseMessageText(body.parentText);
  if (!pt.ok && toParent) return NextResponse.json({ error: `Ota-ona matni: ${pt.error}` }, { status: 400 });

  let daysOfMonth: string | null = null;
  let minDebt: number | null = null;
  let daysBefore: number | null = null;
  if ((DAYS_BEFORE_EVENTS as readonly string[]).includes(event)) {
    const n = parseDaysBefore(body.daysBefore);
    if (n === null || Number.isNaN(n)) return NextResponse.json({ error: "Necha kun oldin yuborilishini kiriting (0–30)" }, { status: 400 });
    daysBefore = n;
  }
  if ((DAYS_OF_MONTH_EVENTS as readonly string[]).includes(event)) {
    const days = parseDaysOfMonth(body.daysOfMonth);
    if (!days) {
      return NextResponse.json({ error: 'Kunlarni vergul bilan kiriting (1–31), masalan: 5, 20' }, { status: 400 });
    }
    if (event === 'UPCOMING_PAYMENT' && days.length === 0) {
      return NextResponse.json({ error: 'Oyning qaysi kunlari yuborilishini kiriting (masalan: 3, 25)' }, { status: 400 });
    }
    daysOfMonth = days.join(',');
  }
  if (event === 'DEBT') {
    const m = Number(body.minDebt);
    minDebt = body.minDebt === '' || body.minDebt == null ? null : Number.isFinite(m) && m >= 0 && m <= 1e9 ? Math.round(m) : NaN;
    if (Number.isNaN(minDebt)) {
      return NextResponse.json({ error: "Eng kam qarz summasini to'g'ri kiriting" }, { status: 400 });
    }
  }

  const data = {
    enabled,
    sendSms,
    sendTelegram,
    toStudent,
    toParent,
    studentText: st.ok ? st.text : null,
    parentText: pt.ok ? pt.text : null,
    daysOfMonth,
    minDebt,
    daysBefore,
    updatedById: user.id,
  };
  const old = await prisma.messageRule.findUnique({
    where: { centerId_event: { centerId: user.centerId, event } },
  });
  await prisma.messageRule.upsert({
    where: { centerId_event: { centerId: user.centerId, event } },
    create: { centerId: user.centerId, event, ...data },
    update: data,
  });
  audit(user, {
    section: 'messages',
    action: old ? 'UPDATE' : 'CREATE',
    entityType: 'MessageRule',
    entityId: event,
    summary: `Avtomatik xabar qoidasi saqlandi: ${event}`,
    before: old,
    after: data,
    ignore: ['id', 'centerId', 'event', 'updatedById', 'createdAt'],
  });
  return NextResponse.json({ ok: true });
}
