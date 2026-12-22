import { randomBytes } from 'crypto';
import { Prisma, type AttendanceStatus, type LeadStatus, type StudentStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { botForCenter, escapeHtml, sendMessage, type Bot } from '@/lib/telegram';
import { sendSms } from '@/lib/sms';
import { notifyAbsences, notifyPayment } from '@/lib/notify';
import { getBalances, todayYmd } from '@/lib/billing-service';
import * as S from '@/lib/sms-core';
import { tashkentYmd } from '@/lib/trial-core';
import { JOB_MESSAGES, runJob, type JobOutcome } from '@/lib/job-runs';
import { cooldownSince, reminderRef } from '@/lib/debt-aging';

/**
 * SMS va Telegram xabarlari: qabul qiluvchilarni yig'ish, tarixga (MessageLog) yozish va yuborish.
 * Avtomatik qoidalar (to'lov, guruhga qo'shish, kelmadi, qarz, tug'ilgan kun) va ommaviy yuborish
 * shu yerda. Hamma narsa markaz (centerId) bo'yicha cheklangan.
 */

// ---------------------------------------------------------------------------
// Qabul qiluvchilar
// ---------------------------------------------------------------------------

export interface Recipient {
  recipientType: 'STUDENT' | 'PARENT' | 'LEAD';
  userId: string | null;
  studentId: string | null;
  leadId: string | null;
  name: string;
  /** 998XXXXXXXXX yoki null */
  phone: string | null;
  telegramId: string | null;
  vars: S.TemplateVars;
}

interface StudentInfo {
  id: string;
  fullName: string;
  phone: string | null;
  telegramId: string | null;
  isActive: boolean;
  groups: string[];
  parents: { id: string; fullName: string; phone: string | null; telegramId: string | null }[];
}

/** 2026-12-14 → 14.12.2026 */
export function displayDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return y && m && d ? `${d}.${m}.${y}` : ymd;
}

async function studentInfos(centerId: string, studentIds: string[]): Promise<Map<string, StudentInfo>> {
  const map = new Map<string, StudentInfo>();
  for (let i = 0; i < studentIds.length; i += 1000) {
    const rows = await prisma.user.findMany({
      where: { centerId, role: 'STUDENT', id: { in: studentIds.slice(i, i + 1000) } },
      select: {
        id: true,
        fullName: true,
        phone: true,
        telegramId: true,
        isActive: true,
        enrollments: { select: { group: { select: { name: true } } } },
        studentLinks: {
          where: { centerId },
          select: {
            parent: {
              select: { id: true, fullName: true, phone: true, telegramId: true, isActive: true, centerId: true },
            },
          },
        },
      },
    });
    for (const r of rows) {
      map.set(r.id, {
        id: r.id,
        fullName: r.fullName,
        phone: r.phone,
        telegramId: r.telegramId,
        isActive: r.isActive,
        groups: r.enrollments.map((e) => e.group.name),
        parents: r.studentLinks
          .map((l) => l.parent)
          .filter((p) => p.isActive && p.centerId === centerId)
          .map((p) => ({ id: p.id, fullName: p.fullName, phone: p.phone, telegramId: p.telegramId })),
      });
    }
  }
  return map;
}

async function centerName(centerId: string): Promise<string> {
  const c = await prisma.center.findUnique({ where: { id: centerId }, select: { name: true } });
  return c?.name ?? '';
}

/** O'quvchi va (kerak bo'lsa) ota-onalari uchun qabul qiluvchilar. `vars` — o'quvchi haqidagi qiymatlar. */
function recipientsFor(
  info: StudentInfo,
  vars: S.TemplateVars,
  opts: { toStudent: boolean; toParent: boolean }
): Recipient[] {
  const out: Recipient[] = [];
  if (opts.toStudent) {
    out.push({
      recipientType: 'STUDENT',
      userId: info.id,
      studentId: info.id,
      leadId: null,
      name: info.fullName,
      phone: S.smsPhone(info.phone),
      telegramId: info.telegramId,
      vars,
    });
  }
  if (opts.toParent) {
    for (const p of info.parents) {
      out.push({
        recipientType: 'PARENT',
        userId: p.id,
        studentId: info.id,
        leadId: null,
        name: p.fullName,
        phone: S.smsPhone(p.phone),
        telegramId: p.telegramId,
        vars,
      });
    }
  }
  return out;
}

/** Xabar matni: SMS uchun apostroflar oddiy ' ga almashtiriladi (160 belgi), Telegram uchun asl matn */
function finalText(template: string, vars: S.TemplateVars, channel: S.MessageChannel): string {
  const text = S.renderTemplate(template, vars);
  return channel === 'SMS' ? S.smsSafeText(text) : text;
}

function contactFor(r: Recipient, channel: S.MessageChannel): string | null {
  return channel === 'SMS' ? r.phone : r.telegramId;
}

// ---------------------------------------------------------------------------
// Yuborish
// ---------------------------------------------------------------------------

/** PENDING yozuvlarni yuboradi (har biri atomik "qulf" bilan: ikki marta yuborilmaydi) */
export async function deliverLogs(centerId: string, ids: string[]) {
  let bot: Bot | null | undefined;
  const one = async (id: string) => {
    const claimed = await prisma.messageLog.updateMany({
      where: { id, centerId, status: 'PENDING' },
      data: { status: 'SENDING' },
    });
    if (claimed.count !== 1) return;
    const log = await prisma.messageLog.findUnique({ where: { id } });
    if (!log) return;
    let result: { status: string; error?: string | null; providerId?: string | null };
    try {
      if (log.channel === 'SMS') {
        if (!log.phone) result = { status: 'SKIPPED', error: "Telefon raqami yo'q" };
        else if (log.parts > S.MAX_SMS_PARTS) result = { status: 'FAILED', error: 'Matn juda uzun' };
        else result = await sendSms(centerId, log.phone, log.text);
      } else {
        if (bot === undefined) bot = await botForCenter(centerId);
        if (!log.telegramId) result = { status: 'SKIPPED', error: 'Telegram ulanmagan' };
        else if (!bot) result = { status: 'FAILED', error: 'Telegram bot ulanmagan' };
        else {
          const r = await sendMessage(bot, log.telegramId, escapeHtml(log.text));
          result = r.ok
            ? { status: 'SENT' }
            : { status: 'FAILED', error: (r.description || 'Telegram xatosi').slice(0, 300) };
        }
      }
    } catch (error) {
      console.error('Message deliver error:', error);
      result = { status: 'FAILED', error: 'Ichki xato' };
    }
    await prisma.messageLog.update({
      where: { id },
      data: {
        status: result.status,
        error: result.error ?? null,
        providerId: result.providerId ?? null,
        sentAt: result.status === 'SENT' || result.status === 'DRY_RUN' ? new Date() : null,
      },
    });
  };
  for (let i = 0; i < ids.length; i += 5) {
    await Promise.all(ids.slice(i, i + 5).map(one));
  }
}

function logRow(
  centerId: string,
  r: Recipient,
  channel: S.MessageChannel,
  text: string,
  extra: { kind: 'AUTO' | 'BULK'; event?: string | null; batchId?: string | null; dedupeKey?: string | null; sentById?: string | null }
): Prisma.MessageLogCreateManyInput {
  return {
    centerId,
    channel,
    kind: extra.kind,
    event: extra.event ?? null,
    batchId: extra.batchId ?? null,
    dedupeKey: extra.dedupeKey ?? null,
    sentById: extra.sentById ?? null,
    recipientType: r.recipientType,
    userId: r.userId,
    studentId: r.studentId,
    leadId: r.leadId,
    recipientName: r.name.slice(0, 200),
    phone: channel === 'SMS' ? r.phone : null,
    telegramId: channel === 'TELEGRAM' ? r.telegramId : null,
    text,
    parts: channel === 'SMS' ? Math.max(1, S.smsInfo(text).parts) : 1,
    status: 'PENDING',
  };
}

// ---------------------------------------------------------------------------
// Avtomatik qoidalar
// ---------------------------------------------------------------------------

type Rule = NonNullable<Awaited<ReturnType<typeof prisma.messageRule.findUnique>>>;

async function enabledRule(centerId: string, event: S.MessageEvent): Promise<Rule | null> {
  const rule = await prisma.messageRule.findUnique({ where: { centerId_event: { centerId, event } } });
  return rule?.enabled && (rule.sendSms || rule.sendTelegram) && (rule.toStudent || rule.toParent) ? rule : null;
}

/**
 * Qoida bo'yicha xabarlar: har bir o'quvchi (va ota-onasi) uchun, takrorlanmas kalit bilan.
 * Bir xil kalit ikkinchi marta yozilmaydi (cron qayta ishlasa ham).
 */
async function runRule(
  centerId: string,
  rule: Rule,
  items: { studentId: string; ref: string; vars?: S.TemplateVars }[],
  opts: { includeInactive?: boolean; estimate?: { messages: number; smsParts: number } } = {}
): Promise<number> {
  if (items.length === 0) return 0;
  const event = rule.event as S.MessageEvent;
  const ids = [...new Set(items.map((i) => i.studentId))];
  const [infos, school, balances] = await Promise.all([
    studentInfos(centerId, ids),
    centerName(centerId),
    getBalances(centerId, ids),
  ]);
  const channels: S.MessageChannel[] = [
    ...(rule.sendSms ? (['SMS'] as const) : []),
    ...(rule.sendTelegram ? (['TELEGRAM'] as const) : []),
  ];
  const texts = {
    STUDENT: rule.studentText?.trim() || S.DEFAULT_TEXTS[event].student,
    PARENT: rule.parentText?.trim() || S.DEFAULT_TEXTS[event].parent,
  };
  const today = todayYmd();
  const created: string[] = [];
  const quiet = await isQuietNow(centerId);
  if (!quiet && !opts.estimate) await safely(event, () => flushQueued(centerId));

  for (const item of items) {
    const info = infos.get(item.studentId);
    if (!info || (!info.isActive && !opts.includeInactive)) continue;
    const balance = balances.get(info.id)?.balance ?? 0;
    const vars: S.TemplateVars = {
      student: info.fullName,
      group: info.groups.join(', '),
      date: displayDate(today),
      balance,
      debt: Math.max(0, -balance),
      school,
      ...item.vars,
    };
    for (const r of recipientsFor(info, vars, { toStudent: rule.toStudent, toParent: rule.toParent })) {
      for (const channel of channels) {
        const contact = contactFor(r, channel);
        if (!contact) continue;
        const text = finalText(texts[r.recipientType as 'STUDENT' | 'PARENT'], r.vars, channel);
        if (!text) continue;
        if (opts.estimate) {
          // Taxmin: yubormaydi va bazaga yozmaydi
          opts.estimate.messages++;
          if (channel === 'SMS') opts.estimate.smsParts += Math.max(1, S.smsInfo(text).parts);
          continue;
        }
        const key = S.dedupeKey({ centerId, event, ref: item.ref, recipient: r.userId || contact, channel });
        try {
          const row = await prisma.messageLog.create({
            data: { ...logRow(centerId, r, channel, text, { kind: 'AUTO', event, dedupeKey: key }), ...(quiet ? { status: 'QUEUED' } : {}) },
            select: { id: true },
          });
          created.push(row.id);
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') continue;
          throw error;
        }
      }
    }
  }
  // Jim soatda xabar "QUEUED" bo'lib qoladi; keyinroq `flushQueued` yuboradi
  if (!quiet) await deliverLogs(centerId, created);
  return created.length;
}

/**
 * Qoida bo'yicha bugun yuboriladigan xabarlar sonining taxmini (yubormaydi, bazaga yozmaydi).
 * Kunlik hodisalar uchun — haqiqiy nomzodlar; voqea bo'yicha ishlaydiganlar uchun `null`.
 */
export async function estimateRule(centerId: string, rule: Rule, ymd: string = todayYmd()) {
  const event = rule.event as S.MessageEvent;
  if (!(S.DAILY_EVENTS as readonly string[]).includes(event)) return null;
  const c = await dailyCandidates(centerId, rule, ymd);
  const est = { messages: 0, smsParts: 0 };
  await runRule(centerId, rule, c.students, { estimate: est });
  if (rule.sendSms) {
    for (const l of c.leads) {
      const phone = S.smsPhone(l.phone);
      if (!phone) continue;
      const text = finalText(rule.studentText?.trim() || S.DEFAULT_TEXTS[event].student, { ...l.vars }, 'SMS');
      est.messages++;
      est.smsParts += Math.max(1, S.smsInfo(text).parts);
    }
  }
  return { candidates: c.students.length + c.leads.length, ...est };
}

// ---------------------------------------------------------------------------
// Jim soatlar, qayta urinish
// ---------------------------------------------------------------------------

async function quietWindow(centerId: string) {
  const s = await prisma.messageSettings.findUnique({ where: { centerId }, select: { quietFrom: true, quietTo: true } });
  return { from: s?.quietFrom ?? null, to: s?.quietTo ?? null };
}

export async function isQuietNow(centerId: string, now: Date = new Date()): Promise<boolean> {
  const w = await quietWindow(centerId);
  return S.inQuietHours(S.tashkentHm(now), w.from, w.to);
}

const trialRef = (t: { id: string; scheduledAt: Date }) => `trial:${t.id}/${t.scheduledAt.getTime()}`;

/** Sinov darsi ko'chirilgan yoki bekor qilingan bo'lsa, navbatdagi va xato bergan eslatmalar yuborilmaydi */
async function skipOutdatedTrialReminders(centerId: string) {
  const rows = await prisma.messageLog.findMany({
    where: { centerId, status: { in: ['QUEUED', 'FAILED'] }, event: 'TRIAL_REMINDER' },
    select: { id: true, dedupeKey: true },
  });
  if (rows.length === 0) return;
  // Kalit: markaz:TRIAL_REMINDER:trial:<id>/<vaqt>:qabul qiluvchi:kanal
  const refOf = (key: string | null) => key?.split(':')[3] ?? '';
  const trials = await prisma.trialLesson.findMany({
    where: { centerId, status: 'SCHEDULED', id: { in: rows.map((r) => refOf(r.dedupeKey).split('/')[0]) } },
    select: { id: true, scheduledAt: true },
  });
  // Avval yozilgan kalitlarda vaqt yo'q, faqat id
  const current = new Set(trials.flatMap((t) => [`${t.id}/${t.scheduledAt.getTime()}`, t.id]));
  const outdated = rows.filter((r) => !current.has(refOf(r.dedupeKey)));
  await prisma.messageLog.updateMany({
    where: { id: { in: outdated.map((r) => r.id) }, status: { in: ['QUEUED', 'FAILED'] } },
    data: { status: 'SKIPPED', error: "Sinov darsi ko'chirilgan yoki bekor qilingan" },
  });
}

/** Jim soat tugagan bo'lsa, navbatdagi (QUEUED) xabarlarni yuboradi. Qaytadi: yuborishga olinganlar soni */
export async function flushQueued(centerId: string): Promise<number> {
  // 3 kundan ortiq kutgan xabar eskirgan, kechikib yuborilmaydi
  await prisma.messageLog.updateMany({
    where: { centerId, status: 'QUEUED', createdAt: { lt: new Date(Date.now() - 3 * 86400000) } },
    data: { status: 'SKIPPED', error: 'Navbatda 3 kundan ortiq turdi, eskirgani uchun yuborilmadi' },
  });
  if (await isQuietNow(centerId)) return 0;
  await skipOutdatedTrialReminders(centerId);
  const rows = await prisma.messageLog.findMany({
    where: { centerId, status: 'QUEUED' },
    orderBy: { createdAt: 'asc' },
    take: 500,
    select: { id: true },
  });
  if (rows.length === 0) return 0;
  const claimed = await prisma.messageLog.updateMany({
    where: { centerId, status: 'QUEUED', id: { in: rows.map((r) => r.id) } },
    data: { status: 'PENDING' },
  });
  if (claimed.count > 0) await deliverLogs(centerId, rows.map((r) => r.id));
  return claimed.count;
}

/** Barcha markazlar navbati. Boshqa cron ishlari ichidan chaqiriladi, shuning uchun xato tashlamaydi. */
export async function flushAllQueued() {
  const centers = await safely('flush', () =>
    prisma.messageLog.findMany({ where: { status: 'QUEUED' }, select: { centerId: true }, distinct: ['centerId'] })
  );
  for (const { centerId } of centers ?? []) {
    await safely('flush', () => flushQueued(centerId));
  }
}

/**
 * Xato bilan tugagan xabarlarni qayta yuboradi (har biri uchun urinishlar soni cheklangan, foydasiz xatolar — telefon yo'q,
 * Telegram ulanmagan — qayta urinilmaydi). `ids` berilsa faqat shular, aks holda so'nggi 3 kundagi barcha qayta urinishga loyiqlari.
 */
export async function retryFailed(centerId: string, ids?: string[]): Promise<{ retried: number; skipped: number }> {
  await skipOutdatedTrialReminders(centerId);
  const since = new Date(Date.now() - 3 * 86400000);
  const rows = await prisma.messageLog.findMany({
    where: { centerId, status: 'FAILED', ...(ids ? { id: { in: ids.slice(0, 500) } } : { createdAt: { gte: since } }) },
    take: 500,
    select: { id: true, status: true, error: true, attempts: true },
  });
  const ok = rows.filter((r) => S.isRetryable(r));
  let retried = 0;
  const go: string[] = [];
  for (const r of ok) {
    // Parallel qayta urinishdan himoya: faqat hali FAILED bo'lsa PENDING ga o'tadi
    const c = await prisma.messageLog.updateMany({
      where: { id: r.id, centerId, status: 'FAILED', attempts: r.attempts },
      data: { status: 'PENDING', attempts: { increment: 1 }, error: null },
    });
    if (c.count === 1) go.push(r.id);
  }
  if (go.length) {
    await deliverLogs(centerId, go);
    retried = go.length;
  }
  return { retried, skipped: rows.length - retried };
}

/**
 * Voqea qoidasi yoqilgan bo'lsa, ro'yxatdagi o'quvchilarga xabar (takrorlanmas kalit `ref` bilan).
 * Qaytadi: qoida Telegramni qamraganmi.
 */
export async function fireEvent(
  centerId: string,
  event: S.MessageEvent,
  items: { studentId: string; ref: string; vars?: S.TemplateVars }[],
  opts: { includeInactive?: boolean } = {}
): Promise<boolean> {
  const rule = await safely(event, () => enabledRule(centerId, event));
  if (!rule) return false;
  await safely(event, () => runRule(centerId, rule, items, opts));
  return rule.sendTelegram;
}

/** Lidga (hali o'quvchi emas) qoida bo'yicha xabar: faqat SMS (lidda Telegram yo'q) */
async function runLeadRule(
  centerId: string,
  rule: Rule,
  items: { leadId: string; name: string; phone: string; ref: string; vars: S.TemplateVars }[]
): Promise<number> {
  if (items.length === 0 || !rule.sendSms) return 0;
  const event = rule.event as S.MessageEvent;
  const school = await centerName(centerId);
  const template = rule.studentText?.trim() || S.DEFAULT_TEXTS[event].student;
  const quiet = await isQuietNow(centerId);
  if (!quiet) await safely(event, () => flushQueued(centerId));
  const created: string[] = [];
  for (const it of items) {
    const phone = S.smsPhone(it.phone);
    if (!phone) continue;
    const r: Recipient = { recipientType: 'LEAD', userId: null, studentId: null, leadId: it.leadId, name: it.name, phone, telegramId: null, vars: { school, ...it.vars } };
    const text = finalText(template, r.vars, 'SMS');
    if (!text) continue;
    const key = S.dedupeKey({ centerId, event, ref: it.ref, recipient: `lead:${it.leadId}`, channel: 'SMS' });
    try {
      const row = await prisma.messageLog.create({
        data: { ...logRow(centerId, r, 'SMS', text, { kind: 'AUTO', event, dedupeKey: key }), ...(quiet ? { status: 'QUEUED' } : {}) },
        select: { id: true },
      });
      created.push(row.id);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') continue;
      throw error;
    }
  }
  if (!quiet) await deliverLogs(centerId, created);
  return created.length;
}

async function safely<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (error) {
    console.error(`Auto message (${label}) error:`, error);
    return null;
  }
}

/**
 * To'lov qabul qilindi. `after()` ichida chaqiriladi. Qoidada Telegram yoqilgan bo'lsa, eski
 * Telegram xabari (notify.ts) yuborilmaydi — o'rniga qoida matni ketadi.
 */
export async function onPaymentCreated(p: {
  centerId: string;
  paymentId: string;
  studentId: string;
  studentName: string;
  /** Bo'lingan to'lovda hamma qatorlar yig'indisi (bitta xabar) */
  amount: number;
  discount: number;
  forMonth: string;
  /** "naqd" yoki "naqd + karta" (payment-methods.ts: methodsNotice) */
  methodText: string;
}) {
  const rule = await safely('payment', () => enabledRule(p.centerId, 'PAYMENT'));
  if (rule) {
    await safely('payment', () =>
      runRule(p.centerId, rule, [{ studentId: p.studentId, ref: p.paymentId, vars: { amount: p.amount } }], {
        includeInactive: true,
      })
    );
  }
  if (!rule?.sendTelegram) {
    await notifyPayment({
      studentId: p.studentId,
      studentName: p.studentName,
      amount: p.amount,
      discount: p.discount,
      forMonth: p.forMonth,
      methodText: p.methodText,
    });
  }
}

/** O'quvchi guruhga qo'shildi (yoki ko'chirildi) */
export async function onGroupJoined(p: {
  centerId: string;
  enrollmentId: string;
  groupName: string;
  studentId: string;
  startDate: string;
}) {
  const rule = await safely('group', () => enabledRule(p.centerId, 'GROUP_ADD'));
  if (!rule) return;
  await safely('group', () =>
    runRule(p.centerId, rule, [
      {
        studentId: p.studentId,
        ref: p.enrollmentId,
        vars: { group: p.groupName, date: displayDate(p.startDate) },
      },
    ])
  );
}

/**
 * Davomat: "Kelmadi" va "Kechikdi" uchun qoidalar. Qoida Telegramni qamrasa, shu holat uchun eski Telegram xabari
 * (notify.ts) yuborilmaydi — o'rniga qoida matni ketadi.
 */
export async function onAbsences(p: {
  centerId: string;
  groupId: string;
  groupName: string;
  lessonDate: string;
  items: { studentId: string; status: AttendanceStatus }[];
}) {
  const mk = (i: { studentId: string }) => ({
    studentId: i.studentId,
    ref: `${p.groupId}/${p.lessonDate}/${i.studentId}`,
    vars: { group: p.groupName, date: displayDate(p.lessonDate) },
  });
  const [absentRule, lateRule] = await Promise.all([
    safely('absent', () => enabledRule(p.centerId, 'ABSENT')),
    safely('late', () => enabledRule(p.centerId, 'LATE')),
  ]);
  const absent = p.items.filter((i) => i.status === 'ABSENT');
  const late = p.items.filter((i) => i.status === 'LATE');
  if (absentRule && absent.length > 0) await safely('absent', () => runRule(p.centerId, absentRule, absent.map(mk)));
  if (lateRule && late.length > 0) await safely('late', () => runRule(p.centerId, lateRule, late.map(mk)));
  const legacy = p.items.filter((i) => {
    if (i.status === 'ABSENT') return !absentRule?.sendTelegram;
    if (i.status === 'LATE') return !lateRule?.sendTelegram;
    return true;
  });
  if (legacy.length > 0) await notifyAbsences(p.groupName, p.lessonDate, legacy);
}

/**
 * Yangi o'quvchi ro'yxatdan o'tdi (qo'lda yoki lid konvertatsiyasi). Excel importda ataylab chaqirilmaydi:
 * yuzlab mavjud o'quvchiga birdan SMS ketib qolmasin.
 */
export async function onStudentRegistered(centerId: string, studentId: string) {
  await fireEvent(centerId, 'REGISTRATION', [{ studentId, ref: studentId }]);
}

/** Guruhga yangi uy vazifasi berildi: guruhning faol o'quvchilariga */
export async function onHomeworkAssigned(p: { centerId: string; assignmentId: string; groupId: string; groupName: string; title: string; dueDate: string | null }) {
  const members = await prisma.groupStudent.findMany({ where: { centerId: p.centerId, groupId: p.groupId }, select: { studentId: true } });
  await fireEvent(
    p.centerId,
    'NEW_HOMEWORK',
    members.map((m) => ({
      studentId: m.studentId,
      ref: `${p.assignmentId}/${m.studentId}`,
      vars: { group: p.groupName, title: p.title, date: p.dueDate ? displayDate(p.dueDate) : '—' },
    }))
  );
}

/** Dars jadvali o'zgardi (dars ko'chirildi/bekor qilindi/qo'shimcha dars): guruh o'quvchilariga */
export async function onScheduleChanged(p: { centerId: string; groupId: string; groupName: string; changeId: string; summary: string }) {
  const members = await prisma.groupStudent.findMany({ where: { centerId: p.centerId, groupId: p.groupId }, select: { studentId: true } });
  await fireEvent(
    p.centerId,
    'SCHEDULE_CHANGE',
    members.map((m) => ({ studentId: m.studentId, ref: `${p.changeId}/${m.studentId}`, vars: { group: p.groupName, title: p.summary } }))
  );
}

/**
 * Dars o'zgarishi olib tashlandi. Birinchi xabar hali navbatda bo'lsa u bekor qilinadi va ikkinchisi kerak emas;
 * kimgadir yetib borgan bo'lsa, guruhga odatdagi jadval qaytgani aytiladi.
 */
export async function onScheduleChangeRemoved(p: { centerId: string; groupId: string; groupName: string; changeId: string; summary: string }) {
  await safely('SCHEDULE_CHANGE', async () => {
    const own = { centerId: p.centerId, event: 'SCHEDULE_CHANGE', dedupeKey: { contains: `:${p.changeId}/` } };
    await prisma.messageLog.updateMany({
      where: { ...own, status: { in: ['QUEUED', 'FAILED'] } },
      data: { status: 'SKIPPED', error: "Dars o'zgarishi olib tashlandi" },
    });
    const told = await prisma.messageLog.count({ where: { ...own, status: { in: ['PENDING', 'SENDING', 'SENT', 'DRY_RUN'] } } });
    if (told > 0) await onScheduleChanged({ ...p, changeId: `${p.changeId}/bekor` });
  });
}

/**
 * Imtihon natijasi. Qoida yoqilgan bo'lsa natija qoida bo'yicha (SMS/Telegram) yuboriladi. `telegram: true` bo'lsa eski
 * Telegram yuborish kerak emas (qoida Telegramni qamragan). `sent` va `failed` — o'quvchi ID lari.
 */
export async function onExamResults(p: { centerId: string; examId: string; title: string; force?: boolean; items: { studentId: string; value: string }[] }) {
  // Xato bilan tugagan xabar kalitni bo'shatadi (tugma qayta bosilganda ketadi) va qayta urinilmaydi, aks holda ikki marta boradi
  await prisma.messageLog.updateMany({
    where: { centerId: p.centerId, event: 'EXAM_RESULT', status: 'FAILED', dedupeKey: { contains: `:${p.examId}/` } },
    data: { dedupeKey: null, status: 'SKIPPED', error: 'Qayta yuborildi' },
  });
  // Majburiy qayta yuborishda kalit yangi, aks holda takror deb tashlab yuboriladi
  const stamp = p.force ? `/${Date.now()}` : '';
  const items = p.items.map((i) => ({ studentId: i.studentId, ref: `${p.examId}/${i.studentId}${stamp}`, vars: { title: p.title, value: i.value } }));
  const telegram = await fireEvent(p.centerId, 'EXAM_RESULT', items);

  const logs = await prisma.messageLog.findMany({
    where: { centerId: p.centerId, event: 'EXAM_RESULT', studentId: { in: items.map((i) => i.studentId) } },
    select: { studentId: true, status: true, dedupeKey: true },
  });
  const refs = new Set(items.map((i) => i.ref));
  const sent = new Set<string>();
  const failed = new Set<string>();
  for (const log of logs) {
    if (!log.studentId || !refs.has(log.dedupeKey?.split(':')[2] ?? '')) continue;
    if (['SENT', 'DRY_RUN', 'QUEUED'].includes(log.status)) sent.add(log.studentId);
    else if (log.status === 'FAILED') failed.add(log.studentId);
  }
  return { telegram, sent, failed };
}

// ---------------------------------------------------------------------------
// Har kungi xabarlar
// ---------------------------------------------------------------------------

type DailyCandidates = {
  students: { studentId: string; ref: string; vars?: S.TemplateVars }[];
  leads: { leadId: string; name: string; phone: string; ref: string; vars: S.TemplateVars }[];
};

/** Tashkent kuni [ymd] ning UTC chegaralari */
function tashkentDayRange(ymd: string): { gte: Date; lt: Date } {
  const gte = new Date(`${ymd}T00:00:00+05:00`);
  return { gte, lt: new Date(gte.getTime() + 86400000) };
}

const REMINDER_TRIAL_SELECT = {
  id: true,
  scheduledAt: true,
  courseName: true,
  group: { select: { name: true } },
  studentId: true,
  lead: { select: { id: true, fullName: true, phone: true } },
} satisfies Prisma.TrialLessonSelect;

/** Sinov darsi eslatmasi: o'quvchiga aylangan bo'lsa o'quvchiga, aks holda lidga */
function addTrialReminder(out: DailyCandidates, t: Prisma.TrialLessonGetPayload<{ select: typeof REMINDER_TRIAL_SELECT }>) {
  const vars: S.TemplateVars = {
    date: displayDate(tashkentYmd(t.scheduledAt)),
    time: S.tashkentHm(t.scheduledAt),
    title: t.group?.name || t.courseName || 'sinov darsi',
  };
  if (t.studentId) out.students.push({ studentId: t.studentId, ref: trialRef(t), vars });
  else if (t.lead) out.leads.push({ leadId: t.lead.id, name: t.lead.fullName, phone: t.lead.phone, ref: trialRef(t), vars: { ...vars, student: t.lead.fullName } });
}

/**
 * Sinov darsi vaqti o'zgardi: eslatma allaqachon yozilgan bo'lsa, yangi vaqt darhol yuboriladi.
 * Eski yozuvlar kalitni bo'shatadi, avvalgi vaqtga qaytarilsa ham xabar ketishi uchun.
 */
export async function onTrialRescheduled(centerId: string, leadId: string) {
  await safely('trial', async () => {
    const rule = await enabledRule(centerId, 'TRIAL_REMINDER');
    if (!rule) return;
    const trials = await prisma.trialLesson.findMany({
      where: { centerId, leadId, status: 'SCHEDULED', scheduledAt: { gt: new Date() } },
      select: REMINDER_TRIAL_SELECT,
    });
    for (const t of trials) {
      const logs = await prisma.messageLog.findMany({
        where: { centerId, event: 'TRIAL_REMINDER', dedupeKey: { contains: `:trial:${t.id}` } },
        select: { id: true, status: true, dedupeKey: true },
      });
      if (logs.length === 0) continue;
      for (const log of logs) {
        if (log.dedupeKey!.includes(`:${trialRef(t)}:`) || log.dedupeKey!.includes(':eski:')) continue;
        await prisma.messageLog.update({
          where: { id: log.id },
          data: {
            dedupeKey: `${log.dedupeKey}:eski:${log.id}`,
            ...(log.status === 'QUEUED' || log.status === 'FAILED' ? { status: 'SKIPPED', error: "Sinov darsi vaqti o'zgardi" } : {}),
          },
        });
      }
      const out: DailyCandidates = { students: [], leads: [] };
      addTrialReminder(out, t);
      await runRule(centerId, rule, out.students);
      await runLeadRule(centerId, rule, out.leads);
    }
  });
}

/** Qoida uchun bugun kimga xabar ketishi (yubormasdan): cron ham, "taxminiy son" ham shundan foydalanadi */
export async function dailyCandidates(centerId: string, rule: Rule, ymd: string): Promise<DailyCandidates> {
  const out: DailyCandidates = { students: [], leads: [] };
  const event = rule.event as S.MessageEvent;
  if (event === 'DEBT') {
    const days = S.parseDaysOfMonth(rule.daysOfMonth) ?? [];
    if (!S.isDebtDay(days, ymd)) return out;
    const balances = await getBalances(centerId);
    const min = Math.max(0, rule.minDebt ?? 0);
    out.students = [...balances.entries()]
      .filter(([, b]) => -b.balance > min && b.balance < 0)
      .map(([studentId]) => ({ studentId, ref: `${ymd}/${studentId}` }));
  } else if (event === 'BIRTHDAY') {
    const md = ymd.slice(5);
    const students = await prisma.user.findMany({
      where: {
        centerId,
        role: 'STUDENT',
        isActive: true,
        // Arxivdagi va bitirgan o'quvchilar tabrik xabarini olmaydi (akademik holat hisob faolligidan alohida)
        studentStatus: { in: ['ACTIVE', 'TRIAL'] as StudentStatus[] },
        birthDate: { not: null },
        ...(md === '02-28' ? {} : { birthDate: { endsWith: `-${md}` } }),
      },
      select: { id: true, birthDate: true },
    });
    out.students = students.filter((s) => S.isBirthday(s.birthDate, ymd)).map((s) => ({ studentId: s.id, ref: `${ymd}/${s.id}` }));
  } else if (event === 'UPCOMING_PAYMENT') {
    const days = S.parseDaysOfMonth(rule.daysOfMonth) ?? [];
    // Qarzdan farqli: bo'sh kunlar "har kuni" emas, aks holda deyarli hammaga har kuni SMS ketadi
    if (days.length === 0 || !S.isDebtDay(days, ymd)) return out;
    // Keyingi oylik to'lov = faol oylik guruhlar narxi yig'indisi (guruh narxi yoki kurs narxi; shaxsiy chegirma hisobga olinmaydi)
    const enr = await prisma.groupStudent.findMany({
      where: { centerId, group: { isActive: true }, student: { isActive: true, studentStatus: { in: ['ACTIVE', 'TRIAL'] as StudentStatus[] } } },
      select: { studentId: true, group: { select: { pricingType: true, price: true, course: { select: { pricingType: true, monthlyFee: true } } } } },
    });
    const fee = new Map<string, number>();
    for (const e of enr) {
      if ((e.group.pricingType ?? e.group.course.pricingType) !== 'MONTHLY') continue;
      fee.set(e.studentId, (fee.get(e.studentId) ?? 0) + (e.group.price ?? e.group.course.monthlyFee));
    }
    if (fee.size === 0) return out;
    const balances = await getBalances(centerId, [...fee.keys()]);
    out.students = [...fee.entries()]
      .filter(([id, f]) => {
        const b = balances.get(id)?.balance ?? 0;
        return f > 0 && b >= 0 && b < f;
      })
      .map(([studentId]) => ({ studentId, ref: `${ymd}/${studentId}` }));
  } else if (event === 'SUBSCRIPTION_EXPIRY') {
    const target = S.addDaysYmd(ymd, rule.daysBefore ?? 3);
    const groups = await prisma.group.findMany({
      where: { centerId, isActive: true, endDate: target },
      select: { id: true, name: true, endDate: true, students: { where: { student: { isActive: true, studentStatus: { in: ['ACTIVE', 'TRIAL'] as StudentStatus[] } } }, select: { studentId: true } } },
    });
    for (const g of groups)
      for (const m of g.students)
        out.students.push({ studentId: m.studentId, ref: `${g.id}/${g.endDate}/${m.studentId}`, vars: { group: g.name, date: displayDate(target) } });
  } else if (event === 'TRIAL_REMINDER') {
    const target = S.addDaysYmd(ymd, rule.daysBefore ?? 1);
    const trials = await prisma.trialLesson.findMany({
      where: { centerId, status: 'SCHEDULED', scheduledAt: tashkentDayRange(target) },
      select: REMINDER_TRIAL_SELECT,
    });
    for (const t of trials) addTrialReminder(out, t);
  }
  return out;
}

/** Har kungi xabarlar (qarz, tug'ilgan kun, sinov darsi, yaqinlashayotgan to'lov, guruh tugashi). Idempotent. */
export async function runDailyMessages(centerId: string, ymd: string = todayYmd()) {
  const result = { centerId, debt: 0, birthday: 0, other: 0, retried: 0, flushed: 0 };
  result.flushed = await flushQueued(centerId);
  const rules = await prisma.messageRule.findMany({
    where: { centerId, enabled: true, event: { in: [...S.DAILY_EVENTS] } },
  });
  for (const rule of rules) {
    if (!(rule.sendSms || rule.sendTelegram) || !(rule.toStudent || rule.toParent)) continue;
    const c = await dailyCandidates(centerId, rule, ymd);
    const n = (await runRule(centerId, rule, c.students)) + (await runLeadRule(centerId, rule, c.leads));
    if (rule.event === 'DEBT') result.debt = n;
    else if (rule.event === 'BIRTHDAY') result.birthday = n;
    else result.other += n;
  }
  result.retried = (await retryFailed(centerId)).retried;
  return result;
}

/** Fon ishi tanasi (cron va qayta urinish): idempotent, chunki xabarlar `dedupeKey` bilan takrorlanmaydi */
export async function messagesJobBody(centerId: string, ymd: string = todayYmd()): Promise<JobOutcome> {
  const r = await runDailyMessages(centerId, ymd);
  return { processed: r.debt + r.birthday + r.other, failed: 0, detail: { debt: r.debt, birthday: r.birthday, other: r.other, retried: r.retried, flushed: r.flushed } };
}

export async function runDailyMessagesAllCenters(ymd: string = todayYmd()) {
  // Qoidasi yoqilgan markazlar + navbatda (jim soatdan qolgan) yoki qayta urinishga loyiq xabari borlar
  const [withRules, withQueue] = await Promise.all([
    prisma.messageRule.findMany({ where: { enabled: true, event: { in: [...S.DAILY_EVENTS] } }, select: { centerId: true }, distinct: ['centerId'] }),
    prisma.messageLog.findMany({
      where: { OR: [{ status: 'QUEUED' }, { status: 'FAILED', createdAt: { gte: new Date(Date.now() - 3 * 86400000) } }] },
      select: { centerId: true },
      distinct: ['centerId'],
    }),
  ]);
  const centers = [...new Set([...withRules, ...withQueue].map((c) => c.centerId))];
  const results = [];
  for (const centerId of centers) {
    try {
      const run = await runJob({ name: JOB_MESSAGES, centerId, trigger: 'CRON' }, () => messagesJobBody(centerId, ymd));
      results.push({
        centerId,
        debt: Number(run.detail?.debt ?? 0),
        birthday: Number(run.detail?.birthday ?? 0),
        other: Number(run.detail?.other ?? 0),
        retried: Number(run.detail?.retried ?? 0),
        flushed: Number(run.detail?.flushed ?? 0),
      });
    } catch (error) {
      console.error('Daily messages error:', centerId, error);
      results.push({ centerId, debt: 0, birthday: 0, other: 0, retried: 0, flushed: 0, error: true });
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Ommaviy yuborish
// ---------------------------------------------------------------------------

export const MAX_BULK_MESSAGES = 3000;

async function audienceSubjects(centerId: string, a: S.Audience) {
  let studentIds: string[] = [];
  let leads: { id: string; fullName: string; phone: string }[] = [];
  if (a.type === 'groups') {
    const rows = await prisma.groupStudent.findMany({
      where: { centerId, groupId: { in: a.groupIds } },
      select: { studentId: true },
    });
    studentIds = rows.map((r) => r.studentId);
  } else if (a.type === 'courses') {
    const rows = await prisma.groupStudent.findMany({
      where: { centerId, group: { courseId: { in: a.courseIds }, centerId } },
      select: { studentId: true },
    });
    studentIds = rows.map((r) => r.studentId);
  } else if (a.type === 'students') {
    const rows = await prisma.user.findMany({
      where: {
        centerId,
        role: 'STUDENT',
        // "Faol" — hisobi faol va o'qiyotgan yoki sinovdagi; "Nofaol" — hisobi o'chirilgan yoki bitirgan/arxivdagi
        ...(a.studentStatus === 'ALL'
          ? {}
          : a.studentStatus === 'ACTIVE'
            ? { isActive: true, studentStatus: { in: ['ACTIVE', 'TRIAL'] as StudentStatus[] } }
            : { OR: [{ isActive: false }, { studentStatus: { in: ['GRADUATED', 'ARCHIVED'] as StudentStatus[] } }] }),
      },
      select: { id: true },
    });
    studentIds = rows.map((r) => r.id);
  } else if (a.type === 'debtors') {
    const balances = await getBalances(centerId);
    studentIds = [...balances.entries()]
      .filter(([, b]) => b.balance < 0 && -b.balance > a.minDebt)
      .map(([id]) => id);
  } else if (a.type === 'leads') {
    leads = await prisma.lead.findMany({
      where: {
        centerId,
        ...(a.leadStatuses.length ? { status: { in: a.leadStatuses as LeadStatus[] } } : {}),
      },
      select: { id: true, fullName: true, phone: true },
    });
  }
  return { studentIds: [...new Set(studentIds)], leads };
}

/** Auditoriya bo'yicha qabul qiluvchilar (o'quvchi va/yoki ota-ona, lidlar) */
export async function audienceRecipients(
  centerId: string,
  a: S.Audience,
  opts: { toStudents: boolean; toParents: boolean }
): Promise<{ subjects: number; recipients: Recipient[] }> {
  const { studentIds, leads } = await audienceSubjects(centerId, a);
  const school = await centerName(centerId);
  const date = displayDate(todayYmd());
  if (a.type === 'leads') {
    return {
      subjects: leads.length,
      recipients: opts.toStudents
        ? leads.map((l) => ({
            recipientType: 'LEAD' as const,
            userId: null,
            studentId: null,
            leadId: l.id,
            name: l.fullName,
            phone: S.smsPhone(l.phone),
            telegramId: null,
            vars: { student: l.fullName, school, date },
          }))
        : [],
    };
  }
  const [infos, balances] = await Promise.all([studentInfos(centerId, studentIds), getBalances(centerId, studentIds)]);
  const recipients: Recipient[] = [];
  for (const info of infos.values()) {
    const balance = balances.get(info.id)?.balance ?? 0;
    const vars: S.TemplateVars = {
      student: info.fullName,
      group: info.groups.join(', '),
      date,
      balance,
      debt: Math.max(0, -balance),
      school,
    };
    recipients.push(...recipientsFor(info, vars, { toStudent: opts.toStudents, toParent: opts.toParents }));
  }
  return { subjects: infos.size, recipients };
}

export function countByChannel(recipients: Recipient[], channels: { sms: boolean; telegram: boolean }) {
  const sms = channels.sms ? recipients.filter((r) => r.phone).length : 0;
  const telegram = channels.telegram ? recipients.filter((r) => r.telegramId).length : 0;
  const noContact = recipients.filter(
    (r) => !(channels.sms && r.phone) && !(channels.telegram && r.telegramId)
  ).length;
  return { sms, telegram, total: sms + telegram, noContact };
}

/** Ommaviy yuborish uchun tarix yozuvlarini yaratadi (PENDING). Yuborish `deliverBatch` da. */
export async function createBulkBatch(params: {
  centerId: string;
  actorId: string;
  recipients: Recipient[];
  text: string;
  channels: { sms: boolean; telegram: boolean };
}) {
  const batchId = `b_${randomBytes(10).toString('hex')}`;
  const rows: Prisma.MessageLogCreateManyInput[] = [];
  let parts = 0;
  for (const r of params.recipients) {
    for (const channel of ['SMS', 'TELEGRAM'] as const) {
      if (channel === 'SMS' && !params.channels.sms) continue;
      if (channel === 'TELEGRAM' && !params.channels.telegram) continue;
      if (!contactFor(r, channel)) continue;
      const text = finalText(params.text, r.vars, channel);
      if (!text) continue;
      const row = logRow(params.centerId, r, channel, text, { kind: 'BULK', batchId, sentById: params.actorId });
      if (channel === 'SMS') parts += row.parts ?? 1;
      rows.push(row);
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    await prisma.messageLog.createMany({ data: rows.slice(i, i + 500) });
  }
  return { batchId, count: rows.length, smsParts: parts };
}

export async function deliverBatch(centerId: string, batchId: string) {
  try {
    const rows = await prisma.messageLog.findMany({
      where: { centerId, batchId, status: 'PENDING' },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    await deliverLogs(
      centerId,
      rows.map((r) => r.id)
    );
  } catch (error) {
    console.error('Bulk deliver error:', error);
  }
}

// ---------------------------------------------------------------------------
// Qarz eslatmalari (Qarzdorlar CRM)
// ---------------------------------------------------------------------------

export interface DebtReminderResult {
  /** Tanlangan o'quvchilardan haqiqatan qarzdorlari */
  debtors: number;
  /** Yaqinda (kutish muddatida) eslatma olgani uchun o'tkazib yuborilganlar */
  skippedCooldown: string[];
  /** Faol emas yoki aloqa ma'lumoti yo'q (tanlangan kanal/qabul qiluvchi bo'yicha) */
  skippedNoContact: string[];
  /** Qarzi yo'q (tanlash eskirgan) */
  skippedNoDebt: string[];
  /** Bugun shu qabul qiluvchi/kanalga allaqachon yozilgan (takror) xabarlar soni */
  duplicates: number;
  messages: number;
  sms: number;
  telegram: number;
  /** Eslatma yozilgan o'quvchilar va kanallari */
  reminded: { studentId: string; channels: S.MessageChannel[]; debt: number }[];
  logIds: string[];
  batchId: string | null;
}

/**
 * Tanlangan qarzdorlarga qarz eslatmasi. Takrorlanishdan himoya (ikki qatlam):
 *  1) kutish muddati: oxirgi `cooldownDays` kunda shu o'quvchi uchun DEBT eslatmasi (avtomatik yoki qo'lda) yaratilgan bo'lsa, o'tkazib yuboriladi;
 *  2) kun + o'quvchi + qabul qiluvchi + kanal bo'yicha takrorlanmas kalit (`dedupeKey`): qayta bosilsa ham ikkinchi marta yozilmaydi.
 * `dryRun` — hech narsa yozilmaydi, faqat hisob-kitob. Mavjud SMS/Telegram infratuzilmasi (`deliverLogs`) ishlatiladi.
 */
export async function queueDebtReminders(p: {
  centerId: string;
  actorId: string;
  studentIds: string[];
  channels: { sms: boolean; telegram: boolean };
  toStudents: boolean;
  toParents: boolean;
  text: string | null;
  cooldownDays: number;
  dryRun: boolean;
  ymd?: string;
}): Promise<DebtReminderResult> {
  const ymd = p.ymd ?? todayYmd();
  const ids = [...new Set(p.studentIds)];
  const result: DebtReminderResult = {
    debtors: 0,
    skippedCooldown: [],
    skippedNoContact: [],
    skippedNoDebt: [],
    duplicates: 0,
    messages: 0,
    sms: 0,
    telegram: 0,
    reminded: [],
    logIds: [],
    batchId: null,
  };
  if (ids.length === 0) return result;

  const balances = await getBalances(p.centerId, ids);
  const debtorIds = ids.filter((id) => (balances.get(id)?.balance ?? 0) < 0);
  result.skippedNoDebt = ids.filter((id) => !debtorIds.includes(id));
  result.debtors = debtorIds.length;
  if (debtorIds.length === 0) return result;

  let remaining = debtorIds;
  if (p.cooldownDays > 0) {
    const recent = await prisma.messageLog.findMany({
      where: {
        centerId: p.centerId,
        event: 'DEBT',
        studentId: { in: debtorIds },
        status: { in: ['PENDING', 'SENDING', 'SENT', 'DRY_RUN'] },
        createdAt: { gte: cooldownSince(new Date(), p.cooldownDays) },
      },
      select: { studentId: true },
      distinct: ['studentId'],
    });
    const recentSet = new Set(recent.map((r) => r.studentId));
    result.skippedCooldown = debtorIds.filter((id) => recentSet.has(id));
    remaining = debtorIds.filter((id) => !recentSet.has(id));
  }
  if (remaining.length === 0) return result;

  const [infos, school] = await Promise.all([studentInfos(p.centerId, remaining), centerName(p.centerId)]);
  const channels: S.MessageChannel[] = [
    ...(p.channels.sms ? (['SMS'] as const) : []),
    ...(p.channels.telegram ? (['TELEGRAM'] as const) : []),
  ];
  const texts = {
    STUDENT: p.text?.trim() || S.DEFAULT_TEXTS.DEBT.student,
    PARENT: p.text?.trim() || S.DEFAULT_TEXTS.DEBT.parent,
  };
  const batchId = `b_${randomBytes(10).toString('hex')}`;
  const today = todayYmd();

  for (const studentId of remaining) {
    const info = infos.get(studentId);
    if (!info || !info.isActive) {
      result.skippedNoContact.push(studentId);
      continue;
    }
    const balance = balances.get(studentId)?.balance ?? 0;
    const vars: S.TemplateVars = {
      student: info.fullName,
      group: info.groups.join(', '),
      date: displayDate(today),
      balance,
      debt: Math.max(0, -balance),
      school,
    };
    const used = new Set<S.MessageChannel>();
    for (const r of recipientsFor(info, vars, { toStudent: p.toStudents, toParent: p.toParents })) {
      for (const channel of channels) {
        const contact = contactFor(r, channel);
        if (!contact) continue;
        const text = finalText(texts[r.recipientType as 'STUDENT' | 'PARENT'], r.vars, channel);
        if (!text) continue;
        const key = S.dedupeKey({
          centerId: p.centerId,
          event: 'DEBT',
          ref: reminderRef(ymd, studentId),
          recipient: r.userId || contact,
          channel,
        });
        if (p.dryRun) {
          const exists = await prisma.messageLog.findUnique({ where: { dedupeKey: key }, select: { id: true } });
          if (exists) {
            result.duplicates++;
            continue;
          }
        } else {
          try {
            const row = await prisma.messageLog.create({
              data: logRow(p.centerId, r, channel, text, {
                kind: 'BULK',
                event: 'DEBT',
                batchId,
                dedupeKey: key,
                sentById: p.actorId,
              }),
              select: { id: true },
            });
            result.logIds.push(row.id);
          } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
              result.duplicates++;
              continue;
            }
            throw error;
          }
        }
        result.messages++;
        if (channel === 'SMS') result.sms++;
        else result.telegram++;
        used.add(channel);
      }
    }
    if (used.size === 0) result.skippedNoContact.push(studentId);
    else result.reminded.push({ studentId, channels: [...used], debt: Math.max(0, -balance) });
  }
  result.batchId = result.logIds.length > 0 ? batchId : null;
  return result;
}
