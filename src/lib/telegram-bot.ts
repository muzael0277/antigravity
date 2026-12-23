import { isPlatformAdminContact } from '@/lib/plans';
import { getBalance } from '@/lib/billing-service';
import { creditsTuition, purposeDisplay } from '@/lib/payment-methods';
import type { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { escapeHtml as e, ownCenterBotFor, sendMessage, type Bot } from '@/lib/telegram';
import { localDateString, tashkentNow } from '@/lib/dates';
import { parseDays } from '@/lib/schedule';
import { uz } from '@/i18n/uz';
import { generateAgentReply, storeInbound, storeOutbound } from '@/lib/social-agent';
import type { Identity } from '@/lib/social-tools';
import { getAccess } from '@/lib/permissions';
import { clampReply } from '@/lib/social-core';
import { normalizeUzPhone } from '@/lib/phone';
import { agentGate, pauseAgentChat } from '@/lib/agent-runtime';
import { alreadyMemberText, centerBotHint, redirectsToCenterBot } from '@/lib/platform-bot-core';
import { groupAddressed, isGroupMode, ownerPauseUntil, stripMention } from '@/lib/agent-gate';

/** EXXO CRM Telegram boti: kirishni tasdiqlash, akkauntni ulash, ma'lumotlarni ko'rish */

interface TgUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}
interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: { id: number; type: string; title?: string; first_name?: string; last_name?: string; username?: string };
  text?: string;
  contact?: { phone_number: string; user_id?: number };
  reply_to_message?: { from?: TgUser & { is_bot?: boolean; username?: string } };
  /** Telegram Business: xabar egasining shaxsiy akkaunti orqali kelgan */
  business_connection_id?: string;
}
/** Telegram Business ulanishi: egasi botni o'z akkauntiga ulaganda yoki uzganda keladi */
interface TgBusinessConnection {
  id: string;
  user: TgUser;
  user_chat_id: number;
  is_enabled: boolean;
  /** Eski Bot API */
  can_reply?: boolean;
  /** Bot API 9.0+ */
  rights?: { can_reply?: boolean };
}
export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  business_connection?: TgBusinessConnection;
  business_message?: TgMessage;
}

/** Qaysi bot orqali qaysi chatga javob berilayotgani */
interface Chat {
  id: number;
  bot: Bot;
}

const say = (chat: Chat, text: string, extra: Record<string, unknown> = {}) =>
  sendMessage(chat.bot, chat.id, text, extra);

const BTN = {
  attendance: '📊 Davomat',
  payments: "💰 To'lovlar",
  assignments: '📝 Vazifalar',
  lessons: '📅 Bugungi darslar',
  orders: '📋 Buyruqlar',
  profile: '👤 Profil',
  help: '❓ Yordam',
  phone: '📱 Telefon raqamni yuborish',
};

type LinkedUser = {
  id: string;
  fullName: string;
  role: Role;
  centerId: string | null;
  phone: string | null;
  center: { name: string } | null;
};

const isLearnerRole = (role: Role) => role === 'STUDENT' || role === 'PARENT';

function menuFor(role: Role) {
  const rows: string[][] = isLearnerRole(role)
    ? [[BTN.attendance, BTN.payments], [BTN.assignments, BTN.profile], [BTN.help]]
    : [[BTN.lessons, BTN.orders], [BTN.profile, BTN.help]];
  return {
    reply_markup: {
      keyboard: rows.map((r) => r.map((text) => ({ text }))),
      resize_keyboard: true,
    },
  };
}

const removeKeyboard = { reply_markup: { remove_keyboard: true } };

/** Platforma boti xodim/o'quvchini o'z markazi botiga yo'naltiradi (menyu bermaydi) */
async function centerBotHintFor(user: { role: Role; centerId: string | null }) {
  const own = await ownCenterBotFor(user);
  return centerBotHint(own?.username ?? null);
}

const askPhone = {
  reply_markup: {
    keyboard: [[{ text: BTN.phone, request_contact: true }]],
    resize_keyboard: true,
    one_time_keyboard: true,
  },
};

const fmtMoney = (n: number) => `${n.toLocaleString('ru-RU')} so'm`;

/** UTC vaqtni Toshkent sanasiga (YYYY-MM-DD) aylantirish */
function tashkentDate(d: Date) {
  return localDateString(new Date(d.getTime() + (5 * 60 + d.getTimezoneOffset()) * 60_000));
}

async function findLinked(telegramId: string, bot: Bot): Promise<LinkedUser | null> {
  return prisma.user.findFirst({
    // Markaz boti faqat o'z markazi foydalanuvchilarini taniydi
    where: { telegramId, isActive: true, ...(bot.centerId ? { centerId: bot.centerId } : {}) },
    select: {
      id: true,
      fullName: true,
      role: true,
      centerId: true,
      phone: true,
      center: { select: { name: true } },
    },
  });
}

/** O'quvchining o'zi yoki ota-onaning farzandlari */
async function studentsOf(user: LinkedUser) {
  if (user.role === 'STUDENT') return [{ id: user.id, fullName: user.fullName }];
  if (user.role === 'PARENT') {
    const links = await prisma.parentStudent.findMany({
      where: { parentId: user.id },
      select: { student: { select: { id: true, fullName: true } } },
    });
    return links.map((l) => l.student);
  }
  return [];
}

// ---------- Javoblar ----------

async function replyAttendance(chat: Chat, user: LinkedUser) {
  const students = await studentsOf(user);
  if (students.length === 0) return say(chat, "Bog'langan o'quvchi topilmadi.");
  const labels = { PRESENT: '✅ Keldi', ABSENT: '❌ Kelmadi', LATE: '⏰ Kechikdi' } as const;
  const parts: string[] = [];
  for (const s of students) {
    const rows = await prisma.attendance.findMany({
      where: { studentId: s.id },
      orderBy: { lesson: { lessonDate: 'desc' } },
      take: 10,
      select: {
        status: true,
        score: true,
        lesson: { select: { lessonDate: true, group: { select: { name: true } } } },
      },
    });
    parts.push(
      `<b>${e(s.fullName)}</b> — so'nggi darslar:\n` +
        (rows.length
          ? rows
              .map(
                (r) =>
                  `${r.lesson.lessonDate} · ${e(r.lesson.group.name)} · ${labels[r.status]}${r.score != null ? ` · ${r.score} ball` : ''}`
              )
              .join('\n')
          : "Hali davomat yo'q")
    );
  }
  return say(chat, parts.join('\n\n'));
}

async function replyPayments(chat: Chat, user: LinkedUser) {
  const students = await studentsOf(user);
  if (students.length === 0 || !user.centerId) return say(chat, "Bog'langan o'quvchi topilmadi.");
  const centerId = user.centerId;
  const parts: string[] = [];
  for (const s of students) {
    const [{ balance }, recent] = await Promise.all([
      getBalance(centerId, s.id),
      // Bekor qilingan to'lovlar ota-ona/o'quvchiga ko'rsatilmaydi
      prisma.payment.findMany({
        where: { centerId, studentId: s.id, voidedAt: null },
        orderBy: { paidAt: 'desc' },
        take: 5,
        select: { amount: true, forMonth: true, paidAt: true, purpose: true },
      }),
    ]);
    parts.push(
      `<b>${e(s.fullName)}</b>\n` +
        `Balans: <b>${fmtMoney(balance)}</b>\n` +
        (balance < 0 ? `❗ Qarz: <b>${fmtMoney(-balance)}</b>` : "✅ Qarz yo'q") +
        (recent.length
          ? `\n\nSo'nggi to'lovlar:\n${recent
              .map(
                (p) =>
                  `${tashkentDate(p.paidAt)} · ${fmtMoney(p.amount)} (${
                    // Faqat o'qish haqi balansga kiradi; boshqa maqsadlar alohida ko'rsatiladi
                    creditsTuition(p.purpose) ? p.forMonth : e(purposeDisplay(p.purpose))
                  })`
              )
              .join('\n')}`
          : '')
    );
  }
  return say(chat, parts.join('\n\n'));
}

async function replyAssignments(chat: Chat, user: LinkedUser) {
  const students = await studentsOf(user);
  if (students.length === 0) return say(chat, "Bog'langan o'quvchi topilmadi.");
  const parts: string[] = [];
  for (const s of students) {
    const list = await prisma.assignment.findMany({
      where: { group: { isActive: true, students: { some: { studentId: s.id } } } },
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: {
        title: true,
        type: true,
        dueDate: true,
        submissions: { where: { studentId: s.id }, select: { id: true } },
      },
    });
    parts.push(
      `<b>${e(s.fullName)}</b> — vazifalar:\n` +
        (list.length
          ? list
              .map(
                (a) =>
                  `${a.type === 'QUIZ' ? '🧪' : '📘'} ${e(a.title)}${a.dueDate ? ` (muddat ${a.dueDate})` : ''} — ${
                    a.submissions.length ? '✅ topshirilgan' : '⏳ topshirilmagan'
                  }`
              )
              .join('\n')
          : "Vazifalar yo'q")
    );
  }
  parts.push('Vazifani bajarish uchun saytdagi kabinetga kiring.');
  return say(chat, parts.join('\n\n'));
}

async function replyLessons(chat: Chat, user: LinkedUser) {
  if (!user.centerId) return say(chat, 'Markaz topilmadi.');
  const now = tashkentNow();
  const weekday = now.getDay() === 0 ? 7 : now.getDay();
  const groups = await prisma.group.findMany({
    where: {
      centerId: user.centerId,
      isActive: true,
      ...(user.role === 'TEACHER' ? { teacherId: user.id } : {}),
    },
    orderBy: { startTime: 'asc' },
    select: {
      name: true,
      daysOfWeek: true,
      startTime: true,
      endTime: true,
      room: { select: { name: true } },
      teacher: { select: { fullName: true } },
      _count: { select: { students: true } },
    },
  });
  const today = groups.filter((g) => parseDays(g.daysOfWeek).has(weekday));
  if (today.length === 0) return say(chat, "Bugun dars yo'q 🎉");
  return say(
    chat,
    `<b>Bugungi darslar (${localDateString(now)})</b>\n` +
      today
        .map(
          (g) =>
            `${g.startTime}–${g.endTime} · <b>${e(g.name)}</b>${g.room ? ` · ${e(g.room.name)}` : ''}` +
            `${user.role === 'TEACHER' ? '' : ` · ${e(g.teacher.fullName)}`} · ${g._count.students} o'quvchi`
        )
        .join('\n')
  );
}

async function replyOrders(chat: Chat, user: LinkedUser) {
  if (!user.centerId) return say(chat, 'Markaz topilmadi.');
  const orders = await prisma.directorOrder.findMany({
    where: {
      centerId: user.centerId,
      OR: [
        { targetRole: null, targetUserId: null },
        { targetRole: user.role },
        { targetUserId: user.id },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 5,
    select: {
      title: true,
      body: true,
      acks: { where: { userId: user.id }, select: { id: true } },
    },
  });
  if (orders.length === 0) return say(chat, "Buyruqlar yo'q.");
  return say(
    chat,
    orders
      .map(
        (o) =>
          `${o.acks.length ? '✅' : '🆕'} <b>${e(o.title)}</b>\n${e(o.body.slice(0, 400))}${o.body.length > 400 ? '…' : ''}`
      )
      .join('\n\n') + '\n\nTanishganingizni saytda tasdiqlang.'
  );
}

function replyProfile(chat: Chat, user: LinkedUser) {
  return say(
    chat,
    `👤 <b>${e(user.fullName)}</b>\nRol: ${uz.roles[user.role]}\n` +
      `Markaz: ${e(user.center?.name || '—')}\nTelefon: ${e(user.phone || '—')}\n\n` +
      'Telegramni akkauntdan uzish: /chiqish',
    menuFor(user.role)
  );
}

/** Markaz botida o'sha markazning nomi, umumiy platforma botida platforma nomi */
async function botName(bot: Bot): Promise<string> {
  if (!bot.centerId) return 'EXXO CRM';
  const center = await prisma.center.findUnique({ where: { id: bot.centerId }, select: { name: true } });
  return center?.name || 'EXXO CRM';
}

async function replyHelp(chat: Chat, user: LinkedUser) {
  const forRole = isLearnerRole(user.role)
    ? "• Davomat, to'lovlar va vazifalarni shu yerdan ko'rasiz.\n• Darsga kelinmasa yoki to'lov qabul qilinsa, xabar keladi.\n"
    : "• Bugungi darslar va buyruqlarni ko'rasiz.\n• Yangi buyruq chiqsa, xabar keladi.\n";
  return say(
    chat,
    `<b>${e(await botName(chat.bot))} boti</b>\n` +
      "• Saytdagi «Telegram» tugmasi botni ochadi — «Start» ni bossangiz, tizimga kirasiz.\n" +
      forRole +
      '\nBuyruqlar: /menu, /profil, /chiqish',
    menuFor(user.role)
  );
}

// ---------- Kirish va ulash ----------

async function confirmLoginRequest(chat: Chat, from: TgUser, token: string) {
  const req = await prisma.telegramLoginRequest.findUnique({ where: { token } });
  // So'rov aynan shu bot uchun yaratilgan bo'lishi kerak (markaz boti / platforma boti)
  const wrongBot = (req?.botCenterId ?? null) !== chat.bot.centerId;
  if (!req || wrongBot || req.usedAt || req.confirmedAt || req.expiresAt < new Date()) {
    return say(
      chat,
      '⏱ Bu havola eskirgan. Saytda «Telegram» tugmasini qayta bosing.'
    );
  }
  const telegramId = String(from.id);

  if (req.purpose === 'link') {
    const other = await prisma.user.findFirst({
      where: { telegramId, ...(req.userId ? { id: { not: req.userId } } : {}) },
      select: { fullName: true },
    });
    if (other) {
      return say(
        chat,
        `Bu Telegram akkaunt allaqachon «${e(other.fullName)}» ga ulangan. Avval /chiqish buyrug'ini yuboring.`
      );
    }
  }

  const fullName = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();

  // Superadmin paneli: Telegram kimga ulanganidan qat'i nazar, raqam har safar kontakt orqali so'raladi
  if (req.purpose === 'superadmin') {
    await prisma.telegramLoginRequest.update({
      where: { id: req.id },
      data: { telegramId, fullName: fullName || null, username: from.username || null },
    });
    return say(chat, '🔐 Superadmin panelga kirish uchun pastdagi tugma orqali telefon raqamingizni yuboring.', askPhone);
  }

  // Yangi odam (Telegram hech kimga ulanmagan): ro'yxatdan o'tish uchun raqamini so'raymiz.
  // Raqam kelgach (o'z kontakti), so'rov tasdiqlanadi — saytda shu raqam bilan akkaunt
  // topiladi yoki yangisi ochiladi.
  if (req.purpose === 'login' || req.purpose === 'register') {
    const known = await prisma.user.findFirst({ where: { telegramId }, select: { id: true } });
    if (!known) {
      await prisma.telegramLoginRequest.update({
        where: { id: req.id },
        data: { telegramId, fullName: fullName || null, username: from.username || null },
      });
      return say(
        chat,
        "📱 Ro'yxatdan o'tishni yakunlash uchun pastdagi tugma orqali telefon raqamingizni yuboring.",
        askPhone
      );
    }
  }

  await prisma.telegramLoginRequest.update({
    where: { id: req.id },
    data: {
      telegramId,
      fullName: fullName || null,
      username: from.username || null,
      confirmedAt: new Date(),
    },
  });

  const linked = await findLinked(telegramId, chat.bot);
  // Markaz boti: Telegram boshqa markazdagi akkauntga ulangan bo'lsa, sayt ham rad etadi
  if (chat.bot.centerId && req.purpose === 'login' && !linked) {
    return say(chat, "⚠️ Bu Telegram akkaunt boshqa o'quv markaziga ulangan. Administratorga murojaat qiling.");
  }
  // Xodim yoki o'quvchi «ro'yxatdan o'tish» ni bossa: nega bo'lmasligini aytamiz
  if (!chat.bot.centerId && req.purpose === 'register' && linked && linked.role !== 'ADMIN') {
    return say(chat, `ℹ️ ${e(alreadyMemberText(linked.center?.name ?? null))}`, removeKeyboard);
  }
  const own = !chat.bot.centerId && req.purpose !== 'link' && linked ? await ownCenterBotFor(linked) : null;
  if (own) {
    return say(
      chat,
      `ℹ️ Siz markazingiz boti @${own.username} orqali kirasiz. Saytda markazingiz kirish sahifasini oching.\n` +
        `Markaz boti: https://t.me/${own.username}`,
      removeKeyboard
    );
  }
  const done =
    req.purpose === 'link'
      ? "✅ Telegram akkauntingiz ulandi! Saytga qayting — sahifa o'zi yangilanadi."
      : '✅ Tasdiqlandi! Saytga qayting — tizimga avtomatik kirasiz.';
  if (linked && redirectsToCenterBot(!chat.bot.centerId, linked.role)) {
    return say(chat, `${done}\n\n${await centerBotHintFor(linked)}`, removeKeyboard);
  }
  return say(chat, done, linked ? menuFor(linked.role) : {});
}

/**
 * Ro'yxatdan o'tish: botga «Start» bosgan, lekin hali raqam yubormagan so'rov bo'lsa,
 * o'z kontaktini yuborgan odamning so'rovini raqam bilan tasdiqlaydi.
 * So'rov topilmasa false qaytaradi (oddiy «akkauntni ulash» oqimi ishlaydi).
 */
async function completeRegistration(
  chat: Chat,
  from: TgUser,
  contact: NonNullable<TgMessage['contact']>
): Promise<boolean> {
  const req = await prisma.telegramLoginRequest.findFirst({
    where: {
      telegramId: String(from.id),
      purpose: { in: ['login', 'register', 'superadmin'] },
      botCenterId: chat.bot.centerId,
      confirmedAt: null,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, purpose: true },
  });
  if (!req) return false;
  if (contact.user_id !== from.id) {
    await say(chat, "Iltimos, pastdagi tugma orqali o'z raqamingizni yuboring.", askPhone);
    return true;
  }
  const uz9 = normalizeUzPhone(contact.phone_number);
  const digits = contact.phone_number.replace(/\D/g, '');
  const phone = uz9.ok ? uz9.value : `+${digits}`;
  await prisma.telegramLoginRequest.update({
    where: { id: req.id },
    data: { phone, confirmedAt: new Date() },
  });
  if (req.purpose === 'superadmin') {
    const allowed = isPlatformAdminContact({ phone, email: null });
    await say(
      chat,
      allowed
        ? '✅ Tasdiqlandi! Saytga qayting — superadmin panel ochiladi.'
        : '⛔ Bu raqamga superadmin huquqi berilmagan.',
      { reply_markup: { remove_keyboard: true } }
    );
    return true;
  }
  if (!chat.bot.centerId && req.purpose === 'register') {
    const member = await prisma.user.findFirst({
      where: { phone: { in: phoneVariants(phone) }, role: { not: 'ADMIN' } },
      select: { center: { select: { name: true } } },
    });
    if (member) {
      await say(chat, `ℹ️ ${e(alreadyMemberText(member.center?.name ?? null))}`, removeKeyboard);
      return true;
    }
  }
  // Kirish (login) hech qachon yangi akkaunt ochmaydi: raqam bazada bo'lmasa — xabar
  if (req.purpose === 'login') {
    const exists = await prisma.user.findFirst({
      where: {
        phone: { in: phoneVariants(phone) },
        ...(chat.bot.centerId ? { centerId: chat.bot.centerId } : {}),
      },
      select: { id: true, role: true, centerId: true },
    });
    if (!exists) {
      await say(chat, "⚠️ Siz bu raqam orqali ro'yxatdan o'tmagansiz. Markazingiz administratori bilan bog'laning.", {
        reply_markup: { remove_keyboard: true },
      });
      return true;
    }
    const own = chat.bot.centerId ? null : await ownCenterBotFor(exists);
    if (own) {
      await say(
        chat,
        `ℹ️ Siz markazingiz boti @${own.username} orqali kirasiz. Saytda markazingiz kirish sahifasini oching.\n` +
          `Markaz boti: https://t.me/${own.username}`,
        removeKeyboard
      );
      return true;
    }
    if (redirectsToCenterBot(!chat.bot.centerId, exists.role)) {
      await say(
        chat,
        `✅ Tasdiqlandi! Saytga qayting — tizimga avtomatik kirasiz.\n\n${await centerBotHintFor(exists)}`,
        removeKeyboard
      );
      return true;
    }
  }
  await say(chat, '✅ Tasdiqlandi! Saytga qayting — tizimga avtomatik kirasiz.', {
    reply_markup: { remove_keyboard: true },
  });
  return true;
}

export function phoneVariants(raw: string): string[] {
  const digits = raw.replace(/\D/g, '');
  const local = digits.slice(-9);
  return [...new Set([`+${digits}`, digits, `+998${local}`, `998${local}`, local])];
}

async function linkByContact(
  chat: Chat,
  from: TgUser,
  contact: NonNullable<TgMessage['contact']>
) {
  if (contact.user_id !== from.id) {
    return say(chat, "Iltimos, pastdagi tugma orqali o'z raqamingizni yuboring.", askPhone);
  }
  const telegramId = String(from.id);
  const user = await prisma.user.findFirst({
    where: {
      phone: { in: phoneVariants(contact.phone_number) },
      isActive: true,
      ...(chat.bot.centerId ? { centerId: chat.bot.centerId } : {}),
    },
    select: { id: true, fullName: true, telegramId: true, role: true, centerId: true },
  });
  if (!user) {
    return say(
      chat,
      "Bu raqam bilan foydalanuvchi topilmadi. O'quv markazingiz administratoriga murojaat qiling yoki saytda ro'yxatdan o'ting.",
      { reply_markup: { remove_keyboard: true } }
    );
  }
  if (user.telegramId && user.telegramId !== telegramId) {
    return say(chat, 'Bu akkauntga boshqa Telegram ulangan. Administratorga murojaat qiling.');
  }
  const other = await prisma.user.findFirst({
    where: { telegramId, id: { not: user.id } },
    select: { id: true },
  });
  if (other) {
    return say(chat, 'Bu Telegram boshqa akkauntga ulangan. Avval /chiqish yuboring.');
  }
  await prisma.user.update({ where: { id: user.id }, data: { telegramId } });
  if (redirectsToCenterBot(!chat.bot.centerId, user.role)) {
    return say(
      chat,
      `✅ Salom, <b>${e(user.fullName)}</b>! Akkauntingiz ulandi.\n\n${await centerBotHintFor(user)}`,
      removeKeyboard
    );
  }
  return say(
    chat,
    `✅ Salom, <b>${e(user.fullName)}</b>! Akkauntingiz ulandi.\nRol: ${uz.roles[user.role]}`,
    menuFor(user.role)
  );
}

// ---------- Asosiy ishlovchi ----------

/**
 * Mijozning oddiy savoliga markaz nomidan AI javob beradi.
 * Faqat markaz boti (platforma boti emas) va markaz AI ni yoqqan bo'lsa ishlaydi.
 * Buyruqlar (/start, /yordam ...) va menyu tugmalariga tegmaydi.
 */
async function replyWithAgent(chat: Chat, msg: TgMessage, text: string, user: LinkedUser | null): Promise<boolean> {
  const centerId = chat.bot.centerId;
  if (!centerId || !text || text.startsWith('/')) return false;
  const center = await prisma.center.findUnique({ where: { id: centerId }, select: { aiReplyTelegram: true } });
  if (!center?.aiReplyTelegram) return false;
  const gate = await agentGate({
    centerId,
    source: 'TG_BOT',
    chatId: String(chat.id),
    title: chatTitle(msg),
    channelEnabled: true,
    feature: 'aiAgent',
    defaultOn: true,
  });
  if (!gate.reply) return false;

  const contactId = String(chat.id);
  const fresh = await storeInbound(centerId, 'TELEGRAM', contactId, text.slice(0, 2000), `${chat.id}:${msg.message_id}`);
  if (!fresh) return true; // takroriy yuborilgan xabar: javob bermaymiz
  const identity: Identity = {
    centerId,
    user: user
      ? {
          id: user.id,
          role: user.role,
          fullName: user.fullName,
          access: (await getAccess({ id: user.id, role: user.role, centerId })).matrix,
        }
      : null,
  };
  const reply = clampReply(await generateAgentReply(centerId, 'TELEGRAM', contactId, text, identity));
  await say(chat, e(reply));
  await storeOutbound(centerId, 'TELEGRAM', contactId, reply);
  return true;
}

function chatTitle(msg: TgMessage): string {
  const c = msg.chat;
  return (
    c.title ||
    [c.first_name, c.last_name].filter(Boolean).join(' ') ||
    (c.username ? `@${c.username}` : '') ||
    String(c.id)
  );
}

// ---------- Guruhlar ----------

/**
 * Markaz boti qo'shilgan guruhda AI javob beradi: MENTION rejimida faqat @bot deb
 * yozilsa yoki botga javob qaytarilsa, ALL rejimida har bir matnli xabarga.
 * Guruhda shaxsiy ma'lumot berilmaydi (hisob ulanmagan deb hisoblanadi).
 */
async function handleGroupMessage(bot: Bot, msg: TgMessage) {
  const centerId = bot.centerId;
  const text = (msg.text || '').trim();
  if (!centerId || !text || msg.from?.is_bot) return;
  const center = await prisma.center.findUnique({ where: { id: centerId }, select: { aiGroupMode: true } });
  const mode = isGroupMode(center?.aiGroupMode) ? center.aiGroupMode : 'OFF';
  const replyToBot =
    !!msg.reply_to_message?.from?.is_bot &&
    msg.reply_to_message.from.username?.toLowerCase() === bot.username.toLowerCase();
  if (!groupAddressed(mode, text, bot.username, replyToBot)) return;

  const gate = await agentGate({
    centerId,
    source: 'TG_GROUP',
    chatId: String(msg.chat.id),
    title: chatTitle(msg),
    channelEnabled: mode !== 'OFF',
    feature: 'aiAllChats',
    defaultOn: true,
  });
  if (!gate.reply) return;

  const question = stripMention(text, bot.username) || text;
  const contactId = `grp:${msg.chat.id}`;
  const fresh = await storeInbound(centerId, 'TELEGRAM', contactId, question.slice(0, 2000), `${msg.chat.id}:${msg.message_id}`);
  if (!fresh) return;
  const reply = clampReply(
    await generateAgentReply(
      centerId,
      'TELEGRAM',
      contactId,
      question,
      { centerId, user: null },
      "Bu Telegram guruhi: ko'p odam o'qiydi. Qisqa javob ber, hech kimning shaxsiy ma'lumotini aytma."
    )
  );
  await sendMessage(bot, msg.chat.id, e(reply), { reply_parameters: { message_id: msg.message_id } });
  await storeOutbound(centerId, 'TELEGRAM', contactId, reply);
}

// ---------- Telegram Business (shaxsiy akkaunt yozishmalari) ----------

/**
 * Egasi botni Telegram Business orqali o'z akkauntiga ulaganda (yoki uzganda) keladi.
 * Faqat markazning faol ADMIN i (Telegrami CRM ga ulangan) ulay oladi.
 */
async function handleBusinessConnection(bot: Bot, bc: TgBusinessConnection) {
  const ownerTelegramId = String(bc.user.id);
  const admin = await prisma.user.findFirst({
    where: {
      telegramId: ownerTelegramId,
      isActive: true,
      role: 'ADMIN',
      ...(bot.centerId ? { centerId: bot.centerId } : { centerId: { not: null } }),
    },
    select: { id: true, centerId: true },
  });
  if (!admin?.centerId) {
    await sendMessage(
      bot,
      bc.user_chat_id,
      "Bu Telegram akkaunt markaz administratoriga ulanmagan. Avval CRM Sozlamalarida Telegramni ulang."
    );
    return;
  }
  const canReply = bc.rights?.can_reply ?? bc.can_reply ?? false;
  await prisma.telegramBusinessConnection.upsert({
    where: { connectionId: bc.id },
    create: {
      centerId: admin.centerId,
      connectionId: bc.id,
      ownerTelegramId,
      ownerUserId: admin.id,
      canReply,
      isEnabled: bc.is_enabled,
    },
    update: { canReply, isEnabled: bc.is_enabled, ownerUserId: admin.id },
  });
  await sendMessage(
    bot,
    bc.user_chat_id,
    !bc.is_enabled
      ? 'Shaxsiy yozishmalar uzildi. AI endi ularga javob bermaydi.'
      : canReply
        ? "✅ Shaxsiy yozishmalar ulandi. AI qaysi chatlarga javob berishini CRM → AI agent bo'limida tanlang."
        : "Ulandi, lekin botga «xabarlarga javob berish» ruxsati berilmagan. Telegram → Biznes → Chatbotlar bo'limida ruxsatni yoqing."
  );
}

async function handleBusinessMessage(bot: Bot, msg: TgMessage) {
  const connectionId = msg.business_connection_id;
  const text = (msg.text || '').trim();
  if (!connectionId || !msg.from) return;
  const conn = await prisma.telegramBusinessConnection.findUnique({
    where: { connectionId },
    select: { centerId: true, ownerTelegramId: true, canReply: true, isEnabled: true },
  });
  if (!conn) return;
  const center = await prisma.center.findUnique({
    where: { id: conn.centerId },
    select: { aiReplyBusiness: true, aiBusinessScope: true, aiOwnerPauseMin: true },
  });
  if (!center) return;
  const chatId = String(msg.chat.id);

  // Egasi o'zi yozdi: shu chatda AI bir muddat jim turadi
  if (String(msg.from.id) === conn.ownerTelegramId) {
    await pauseAgentChat(conn.centerId, 'TG_BUSINESS', chatId, ownerPauseUntil(center.aiOwnerPauseMin), chatTitle(msg));
    return;
  }
  if (!text || text.startsWith('/')) return;

  const gate = await agentGate({
    centerId: conn.centerId,
    source: 'TG_BUSINESS',
    chatId,
    title: chatTitle(msg),
    channelEnabled: center.aiReplyBusiness && conn.isEnabled && conn.canReply,
    feature: 'aiAllChats',
    defaultOn: center.aiBusinessScope === 'ALL',
  });
  if (!gate.reply) return;

  const contactId = `biz:${chatId}`;
  const fresh = await storeInbound(conn.centerId, 'TELEGRAM', contactId, text.slice(0, 2000), `biz:${chatId}:${msg.message_id}`);
  if (!fresh) return;
  const reply = clampReply(
    await generateAgentReply(
      conn.centerId,
      'TELEGRAM',
      contactId,
      text,
      { centerId: conn.centerId, user: null },
      "Sen markaz rahbarining shaxsiy Telegram akkaunti orqali yozyapsan. Suhbatdosh mijoz yoki tanish bo'lishi mumkin. " +
        "O'zingni bot deb tanishtirma, lekin so'rashsa, yordamchi ekaningni yashirma. Shaxsiy masala bo'lsa, egasi o'zi javob berishini ayt."
    )
  );
  const sent = await sendMessage(bot, msg.chat.id, e(reply), { business_connection_id: connectionId });
  if (sent.ok) await storeOutbound(conn.centerId, 'TELEGRAM', contactId, reply);
}

export async function handleTelegramUpdate(bot: Bot, update: TgUpdate) {
  if (update.business_connection) return handleBusinessConnection(bot, update.business_connection);
  if (update.business_message) return handleBusinessMessage(bot, update.business_message);
  const msg = update.message;
  if (msg && (msg.chat.type === 'group' || msg.chat.type === 'supergroup')) {
    return handleGroupMessage(bot, msg);
  }
  if (!msg?.from || msg.chat.type !== 'private') return;
  const chat: Chat = { id: msg.chat.id, bot };
  const telegramId = String(msg.from.id);

  if (msg.contact) {
    if (await completeRegistration(chat, msg.from, msg.contact)) return;
    return linkByContact(chat, msg.from, msg.contact);
  }

  const text = (msg.text || '').trim();
  const [cmdRaw = '', ...args] = text.split(/\s+/);
  const cmd = cmdRaw.toLowerCase().replace(/@.*$/, '');

  if (cmd === '/start' && args[0]) {
    return confirmLoginRequest(chat, msg.from, args[0].slice(0, 64));
  }

  const user = await findLinked(telegramId, chat.bot);

  if (cmd === '/chiqish') {
    if (user) await prisma.user.update({ where: { id: user.id }, data: { telegramId: null } });
    return say(
      chat,
      'Telegram akkauntdan uzildi. Qayta ulash uchun raqamingizni yuboring.',
      askPhone
    );
  }

  if (!user) {
    // Ro'yxatdan o'tmagan odam (mijoz): AI agent javob beradi, agar yoqilgan bo'lsa
    if (await replyWithAgent(chat, msg, text, null)) return;
    return say(
      chat,
      `Assalomu alaykum! Bu <b>${e(await botName(chat.bot))}</b> ${chat.bot.centerId ? "o'quv markazi" : 'platformasi'} boti.\n\n` +
        'Akkauntingizni ulash uchun pastdagi tugma orqali telefon raqamingizni yuboring ' +
        "(o'quv markazida ro'yxatdan o'tgan raqam).",
      askPhone
    );
  }

  // Platforma boti xodim/o'quvchining markaz boti vazifasini bajarmaydi
  if (redirectsToCenterBot(!chat.bot.centerId, user.role)) {
    return say(chat, await centerBotHintFor(user), removeKeyboard);
  }

  const learner = isLearnerRole(user.role);
  if (text === BTN.attendance && learner) return replyAttendance(chat, user);
  if (text === BTN.payments && learner) return replyPayments(chat, user);
  if (text === BTN.assignments && learner) return replyAssignments(chat, user);
  if (text === BTN.lessons && !learner) return replyLessons(chat, user);
  if (text === BTN.orders && !learner) return replyOrders(chat, user);
  if (text === BTN.profile || cmd === '/profil') return replyProfile(chat, user);
  if (text === BTN.help || cmd === '/yordam' || cmd === '/help') return replyHelp(chat, user);

  // Menyu tugmasi emas, erkin savol: ulangan hisob uchun AI agent (rolga cheklangan)
  if (await replyWithAgent(chat, msg, text, user)) return;

  return say(
    chat,
    `Salom, <b>${e(user.fullName)}</b>! Quyidagi menyudan tanlang 👇`,
    menuFor(user.role)
  );
}
