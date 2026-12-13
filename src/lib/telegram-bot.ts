import type { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { escapeHtml as e, sendMessage, type Bot } from '@/lib/telegram';
import { localDateString, localMonthString, tashkentNow } from '@/lib/dates';
import { parseDays } from '@/lib/schedule';
import { uz } from '@/i18n/uz';
import { generateAgentReply, storeInbound, storeOutbound } from '@/lib/social-agent';
import type { Identity } from '@/lib/social-tools';
import { clampReply } from '@/lib/social-core';

/** LXCRM Telegram boti: kirishni tasdiqlash, akkauntni ulash, ma'lumotlarni ko'rish */

interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}
interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: { id: number; type: string };
  text?: string;
  contact?: { phone_number: string; user_id?: number };
}
export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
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
  if (students.length === 0) return say(chat, "Bog'langan o'quvchi topilmadi.");
  const month = localMonthString(tashkentNow());
  const parts: string[] = [];
  for (const s of students) {
    const [enrollments, monthPays, recent] = await Promise.all([
      prisma.groupStudent.findMany({
        where: { studentId: s.id, group: { isActive: true } },
        select: { group: { select: { course: { select: { monthlyFee: true } } } } },
      }),
      prisma.payment.findMany({
        where: { studentId: s.id, forMonth: month },
        select: { amount: true, discount: true },
      }),
      prisma.payment.findMany({
        where: { studentId: s.id },
        orderBy: { paidAt: 'desc' },
        take: 5,
        select: { amount: true, forMonth: true, paidAt: true },
      }),
    ]);
    const fee = enrollments.reduce((sum, en) => sum + en.group.course.monthlyFee, 0);
    const paid = monthPays.reduce((sum, p) => sum + p.amount + p.discount, 0);
    const debt = Math.max(0, fee - paid);
    parts.push(
      `<b>${e(s.fullName)}</b> — ${month}\n` +
        `Oylik to'lov: ${fmtMoney(fee)}\nTo'langan: ${fmtMoney(paid)}\n` +
        (debt > 0 ? `❗ Qarz: <b>${fmtMoney(debt)}</b>` : "✅ Qarz yo'q") +
        (recent.length
          ? `\n\nSo'nggi to'lovlar:\n${recent
              .map((p) => `${tashkentDate(p.paidAt)} · ${fmtMoney(p.amount)} (${p.forMonth})`)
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

function replyHelp(chat: Chat, user: LinkedUser) {
  const forRole = isLearnerRole(user.role)
    ? "• Davomat, to'lovlar va vazifalarni shu yerdan ko'rasiz.\n• Darsga kelinmasa yoki to'lov qabul qilinsa, xabar keladi.\n"
    : "• Bugungi darslar va buyruqlarni ko'rasiz.\n• Yangi buyruq chiqsa, xabar keladi.\n";
  return say(
    chat,
    '<b>LXCRM boti</b>\n' +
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
  return say(
    chat,
    req.purpose === 'link'
      ? "✅ Telegram akkauntingiz ulandi! Saytga qayting — sahifa o'zi yangilanadi."
      : '✅ Tasdiqlandi! Saytga qayting — tizimga avtomatik kirasiz.',
    linked ? menuFor(linked.role) : {}
  );
}

function phoneVariants(raw: string): string[] {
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
    select: { id: true, fullName: true, telegramId: true, role: true },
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

  const contactId = String(chat.id);
  const fresh = await storeInbound(centerId, 'TELEGRAM', contactId, text.slice(0, 2000), `${chat.id}:${msg.message_id}`);
  if (!fresh) return true; // takroriy yuborilgan xabar: javob bermaymiz
  const identity: Identity = {
    centerId,
    user: user ? { id: user.id, role: user.role, fullName: user.fullName } : null,
  };
  const reply = clampReply(await generateAgentReply(centerId, 'TELEGRAM', contactId, text, identity));
  await say(chat, e(reply));
  await storeOutbound(centerId, 'TELEGRAM', contactId, reply);
  return true;
}

export async function handleTelegramUpdate(bot: Bot, update: TgUpdate) {
  const msg = update.message;
  if (!msg?.from || msg.chat.type !== 'private') return;
  const chat: Chat = { id: msg.chat.id, bot };
  const telegramId = String(msg.from.id);

  if (msg.contact) return linkByContact(chat, msg.from, msg.contact);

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
      "Assalomu alaykum! Bu <b>LXCRM</b> o'quv markazi boti.\n\n" +
        'Akkauntingizni ulash uchun pastdagi tugma orqali telefon raqamingizni yuboring ' +
        "(o'quv markazida ro'yxatdan o'tgan raqam).",
      askPhone
    );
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
