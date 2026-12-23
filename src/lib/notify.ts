import type { AttendanceStatus, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { readCenterUpload } from '@/lib/uploads';
import {
  botForCenter,
  escapeHtml as e,
  notifyUsers,
  platformBot,
  sendFileToUsers,
  sendMessage,
  studentAndParentIds,
} from '@/lib/telegram';

/**
 * Telegram orqali avtomatik xabarlar. Barchasi `after()` ichida chaqiriladi —
 * javobni kechiktirmaydi, xato bo'lsa asosiy amal buzilmaydi.
 */

async function safe(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (error) {
    console.error('Telegram notify error:', error);
  }
}

/** Darsga kelmagan / kechikkan o'quvchi haqida o'quvchi va ota-onasiga xabar */
export function notifyAbsences(
  groupName: string,
  lessonDate: string,
  items: { studentId: string; status: AttendanceStatus }[]
) {
  return safe(async () => {
    const students = await prisma.user.findMany({
      where: { id: { in: items.map((i) => i.studentId) } },
      select: { id: true, fullName: true },
    });
    const names = new Map(students.map((s) => [s.id, s.fullName]));
    for (const item of items) {
      const name = names.get(item.studentId);
      if (!name) continue;
      const what = item.status === 'ABSENT' ? '❌ darsga kelmadi' : '⏰ darsga kechikdi';
      await notifyUsers(
        await studentAndParentIds(item.studentId),
        `<b>${e(name)}</b> ${what}\nGuruh: ${e(groupName)}\nSana: ${lessonDate}`
      );
    }
  });
}

/**
 * To'lov qabul qilinganini o'quvchi va ota-onasiga xabar qilish.
 * `methodText` — "naqd" yoki bo'lingan to'lovda "naqd + karta" (payment-methods.ts: methodsNotice).
 */
export function notifyPayment(p: {
  studentId: string;
  studentName: string;
  amount: number;
  discount: number;
  forMonth: string;
  methodText: string;
}) {
  return safe(async () =>
    notifyUsers(
      await studentAndParentIds(p.studentId),
      `✅ To'lov qabul qilindi\nO'quvchi: <b>${e(p.studentName)}</b>\n` +
        `Summa: <b>${p.amount.toLocaleString('ru-RU')} so'm</b> (${e(p.methodText)})` +
        (p.discount ? `\nChegirma: ${p.discount.toLocaleString('ru-RU')} so'm` : '') +
        `\nOy: ${p.forMonth}`
    )
  );
}

/** Yangi buyruq haqida tegishli xodimlarga xabar */
export function notifyOrder(o: {
  centerId: string;
  createdById: string;
  title: string;
  body: string;
  targetRole: Role | null;
  targetUserId: string | null;
  attachmentName: string | null;
  attachmentPath: string | null;
}) {
  return safe(async () => {
    const STAFF: Role[] = ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT', 'TEACHER'];
    const recipients = o.targetUserId
      ? [{ id: o.targetUserId }]
      : await prisma.user.findMany({
          where: {
            centerId: o.centerId,
            role: o.targetRole ? o.targetRole : { in: STAFF },
            id: { not: o.createdById },
          },
          select: { id: true },
        });
    const ids = recipients.map((r) => r.id);
    await notifyUsers(
      ids,
      `📋 <b>Yangi buyruq:</b> ${e(o.title)}\n\n${e(o.body.slice(0, 800))}${o.body.length > 800 ? '…' : ''}\n\nSaytda tanishganingizni tasdiqlang.`
    );
    if (o.attachmentPath) {
      const data = await readCenterUpload(o.centerId, o.attachmentPath);
      await sendFileToUsers(ids, { name: o.attachmentName || 'buyruq', data });
    }
  });
}

/** Telegram ulangan foydalanuvchiga parolni tiklash havolasini bot orqali yuborish */
export function notifyPasswordReset(opts: {
  telegramId: string;
  centerId: string | null;
  fullName: string;
  resetUrl: string;
}) {
  return safe(async () => {
    const text =
      `🔐 <b>Parolni tiklash so'rovi</b>\n\n` +
      `Assalomu alaykum, <b>${e(opts.fullName)}</b>!\n` +
      `EXXO CRM hisobingiz uchun yangi parol o'rnatish havolasi (30 daqiqa amal qiladi, bir martalik):\n\n` +
      `${e(opts.resetUrl)}\n\n` +
      `Agar ushbu so'rovni siz yubormagan bo'lsangiz, bu xabarga e'tibor bermang.`;

    const primaryBot = await botForCenter(opts.centerId);
    if (primaryBot) {
      const res = await sendMessage(primaryBot, opts.telegramId, text);
      if (res.ok) return;
    }

    // Agar foydalanuvchi faqat platforma botiga Start bosgan bo'lsa, zaxira sifatida u orqali yuboramiz
    const fallback = platformBot();
    if (fallback && fallback.token !== primaryBot?.token) {
      await sendMessage(fallback, opts.telegramId, text);
    }
  });
}

