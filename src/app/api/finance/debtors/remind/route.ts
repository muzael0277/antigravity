import { NextRequest, NextResponse, after } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { parseMessageText } from '@/lib/messages-input';
import { MAX_BULK_MESSAGES, deliverLogs, queueDebtReminders } from '@/lib/messages';
import { parseCooldownDays } from '@/lib/debt-aging';
import { recordReminderContacts } from '@/lib/debt-collection-service';
import { smsMode } from '@/lib/sms';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

const MAX_STUDENTS = 500;

/**
 * Tanlangan qarzdorlarga ommaviy eslatma (mavjud SMS/Telegram infratuzilmasi orqali).
 * Ikki bosqich: `dryRun: true` — faqat hisob-kitob (hech narsa yozilmaydi); keyin `confirm: true` + `expectedCount`.
 * Takror eslatma: kunlik takrorlanmas kalit + `cooldownDays` (standart 3 kun) ichida qayta yuborilmaydi.
 * Huquq: qarzdorlarni tahrirlash VA xabar yuborish.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'debtors', 'edit')) || !(await can(user, 'messages', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const centerId = user.centerId;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const rawIds = Array.isArray(body.studentIds) ? body.studentIds : [];
    const studentIds = [...new Set(rawIds.filter((x): x is string => typeof x === 'string' && x.length > 0))];
    if (studentIds.length === 0) {
      return NextResponse.json({ error: "Qarzdorlarni tanlang" }, { status: 400 });
    }
    if (studentIds.length > MAX_STUDENTS) {
      return NextResponse.json({ error: `Bir martada ${MAX_STUDENTS} tagacha qarzdor tanlash mumkin` }, { status: 400 });
    }
    const channels = { sms: body.sms !== false, telegram: body.telegram === true };
    if (!channels.sms && !channels.telegram) {
      return NextResponse.json({ error: 'Kanalni tanlang (SMS yoki Telegram)' }, { status: 400 });
    }
    const toStudents = body.toStudents !== false;
    const toParents = body.toParents === true;
    if (!toStudents && !toParents) {
      return NextResponse.json({ error: 'Kimga yuborilishini tanlang' }, { status: 400 });
    }
    const cooldownDays = parseCooldownDays(body.cooldownDays);
    if (cooldownDays === null) {
      return NextResponse.json({ error: "Takrorlanmaslik muddati 0–30 kun bo'lishi kerak" }, { status: 400 });
    }
    let text: string | null = null;
    if (body.text !== undefined && body.text !== null && String(body.text).trim() !== '') {
      const parsed = parseMessageText(body.text);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      text = parsed.text;
    }
    const dryRun = body.dryRun === true;
    const common = { centerId, actorId: user.id, studentIds, channels, toStudents, toParents, text, cooldownDays };

    // 1-bosqich: hisob-kitob (yozmaydi)
    const preview = await queueDebtReminders({ ...common, dryRun: true });
    if (dryRun) {
      return NextResponse.json({ dryRun: true, ...summary(preview), smsMode: await smsMode(centerId) });
    }

    if (body.confirm !== true) {
      return NextResponse.json({ error: 'Yuborishni tasdiqlang' }, { status: 400 });
    }
    if (preview.messages === 0) {
      return NextResponse.json({ error: 'Yuboriladigan eslatma topilmadi', ...summary(preview) }, { status: 400 });
    }
    if (preview.messages > MAX_BULK_MESSAGES) {
      return NextResponse.json(
        { error: `Bir martada ${MAX_BULK_MESSAGES} tadan ko'p xabar yuborib bo'lmaydi (${preview.messages})` },
        { status: 400 }
      );
    }
    if (Number(body.expectedCount) !== preview.messages) {
      return NextResponse.json(
        { error: `Xabarlar soni o'zgardi (${preview.messages}). Qaytadan hisoblab, tasdiqlang.`, ...summary(preview) },
        { status: 409 }
      );
    }
    const rl = await checkRateLimit(`bulk-messages:${centerId}`, 20, 60 * 60_000);
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

    // 2-bosqich: navbatga qo'yish (takror kalitlar bilan), yuborish — javobdan keyin
    const result = await queueDebtReminders({ ...common, dryRun: false });
    if (result.logIds.length > 0) {
      after(() => deliverLogs(centerId, result.logIds));
    }
    if (result.reminded.length > 0) {
      await recordReminderContacts(centerId, user.id, result.reminded);
    }
    audit(user, {
      section: 'debtors',
      action: 'SEND',
      entityType: 'DebtReminderBatch',
      entityId: result.batchId ?? 'none',
      summary: `Qarz eslatmasi: ${result.reminded.length} qarzdor, ${result.messages} xabar`,
      after: {
        students: result.reminded.map((r) => r.studentId),
        sms: result.sms,
        telegram: result.telegram,
        skippedCooldown: result.skippedCooldown.length,
        duplicates: result.duplicates,
        cooldownDays,
      },
    });
    return NextResponse.json({ ok: true, ...summary(result), smsMode: await smsMode(centerId) }, { status: 201 });
  } catch (error) {
    console.error('Debt reminder error:', error);
    return NextResponse.json({ error: 'Eslatma yuborishda xatolik' }, { status: 500 });
  }
}

function summary(r: Awaited<ReturnType<typeof queueDebtReminders>>) {
  return {
    debtors: r.debtors,
    messages: r.messages,
    sms: r.sms,
    telegram: r.telegram,
    skippedCooldown: r.skippedCooldown.length,
    skippedNoContact: r.skippedNoContact.length,
    skippedNoDebt: r.skippedNoDebt.length,
    duplicates: r.duplicates,
    reminded: r.reminded.length,
    batchId: r.batchId,
  };
}
