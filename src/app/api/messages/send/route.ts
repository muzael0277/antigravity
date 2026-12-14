import { NextRequest, NextResponse, after } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { audit } from '@/lib/audit';
import { parseMessageText } from '@/lib/messages-input';
import {
  MAX_BULK_MESSAGES,
  audienceRecipients,
  countByChannel,
  createBulkBatch,
  deliverBatch,
} from '@/lib/messages';
import { parseAudience } from '@/lib/sms-core';
import { smsMode } from '@/lib/sms';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

/**
 * Ommaviy yuborish. Faqat foydalanuvchi tasdiqlash oynasida tugmani bosganda chaqiriladi:
 * `confirm: true` va oldindan ko'rilgan son (`expectedCount`) talab qilinadi — auditoriya
 * o'zgargan bo'lsa (son farq qilsa) yuborilmaydi.
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireMessagesUser({ action: 'create' });
  if (error) return error;
  const body = await req.json().catch(() => ({}));
  if (body.confirm !== true) {
    return NextResponse.json({ error: 'Yuborishni tasdiqlang' }, { status: 400 });
  }
  const parsed = parseAudience(body.audience);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  let rawText: unknown = body.text;
  if (body.templateId) {
    const t = await prisma.messageTemplate.findFirst({
      where: { id: String(body.templateId), centerId: user.centerId },
      select: { text: true },
    });
    if (!t) return NextResponse.json({ error: 'Shablon topilmadi' }, { status: 404 });
    rawText = body.text ? body.text : t.text;
  }
  const text = parseMessageText(rawText);
  if (!text.ok) return NextResponse.json({ error: text.error }, { status: 400 });

  const isLeads = parsed.audience.type === 'leads';
  const toStudents = body.toStudents !== false;
  const toParents = isLeads ? false : body.toParents === true;
  const channels = { sms: body.sms !== false, telegram: isLeads ? false : body.telegram === true };
  if (!channels.sms && !channels.telegram) {
    return NextResponse.json({ error: 'Kanalni tanlang (SMS yoki Telegram)' }, { status: 400 });
  }
  if (!toStudents && !toParents) {
    return NextResponse.json({ error: 'Kimga yuborilishini tanlang' }, { status: 400 });
  }

  const rl = await checkRateLimit(`bulk-messages:${user.centerId}`, 20, 60 * 60_000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const { recipients } = await audienceRecipients(user.centerId, parsed.audience, { toStudents, toParents });
  const counts = countByChannel(recipients, channels);
  if (counts.total === 0) {
    return NextResponse.json({ error: 'Yuboriladigan qabul qiluvchi topilmadi' }, { status: 400 });
  }
  if (counts.total > MAX_BULK_MESSAGES) {
    return NextResponse.json(
      { error: `Bir martada ${MAX_BULK_MESSAGES} tadan ko'p xabar yuborib bo'lmaydi (${counts.total})` },
      { status: 400 }
    );
  }
  if (Number(body.expectedCount) !== counts.total) {
    return NextResponse.json(
      { error: `Qabul qiluvchilar soni o'zgardi (${counts.total}). Qaytadan hisoblab, tasdiqlang.`, total: counts.total },
      { status: 409 }
    );
  }

  const batch = await createBulkBatch({
    centerId: user.centerId,
    actorId: user.id,
    recipients,
    text: text.text,
    channels,
  });
  after(() => deliverBatch(user.centerId, batch.batchId));
  audit(user, {
    section: 'messages',
    action: 'SEND',
    entityType: 'MessageBatch',
    entityId: batch.batchId,
    summary: `Ommaviy xabar: ${batch.count} ta (${[channels.sms && 'SMS', channels.telegram && 'Telegram'].filter(Boolean).join(', ')})`,
    after: { audience: parsed.audience, count: batch.count, sms: channels.sms, telegram: channels.telegram, text: text.text },
  });

  return NextResponse.json(
    {
      ok: true,
      batchId: batch.batchId,
      count: batch.count,
      smsParts: batch.smsParts,
      smsMode: await smsMode(user.centerId),
    },
    { status: 201 }
  );
}
