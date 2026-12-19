import { prisma } from '@/lib/prisma';
import { OPENING_KIND } from '@/lib/opening-debt';
import { tashkentYmd, CONTACT_STATUS_LABELS, type ContactStatus } from '@/lib/billing';
import { getBalances, listDebtors, todayYmd } from '@/lib/billing-service';
import { readPolicy } from '@/lib/billing-cycles';
import {
  AGING_BUCKETS,
  allocateDebt,
  bucketOf,
  chargeDue,
  daysBetween,
  debtAge,
  followUpState,
  summarizeAging,
  type AgingKey,
  type AgingSummaryRow,
  type ContactInput,
  type DebtCharge,
  type UnpaidPart,
} from '@/lib/debt-aging';

/**
 * Qarzdorlar CRM (Phase 6): bog'lanish holati, mas'ul menejer, sanalar, to'liq tarix, qarz yoshi va eski qarz tafsiloti.
 * Balans formulasi o'zgarmagan (`getBalances`); bu yerda faqat qoldiq qaysi hisoblarga tegishli ekani va bog'lanish ma'lumoti.
 */

/** Mas'ul menejer bo'lishi mumkin xodimlar */
const MANAGER_ROLES = ['ADMIN', 'MANAGER', 'RECEPTION', 'ACCOUNTANT'] as const;

export interface DebtorFilters {
  q?: string;
  groupId?: string;
  teacherId?: string;
  status?: string;
  /** Xodim id yoki 'NONE' (mas'ulsiz) */
  responsibleId?: string;
  bucket?: AgingKey;
  followUp?: 'due' | 'broken';
}

export async function listManagers(centerId: string) {
  return prisma.user.findMany({
    where: { centerId, isActive: true, role: { in: [...MANAGER_ROLES] } },
    orderBy: { fullName: 'asc' },
    select: { id: true, fullName: true, role: true },
  });
}

interface ChargeRow {
  id: string;
  studentId: string;
  kind: string;
  period: string | null;
  periodStart: string | null;
  createdAt: Date;
  amount: number;
  group: { name: string } | null;
  refunds: { amount: number }[];
}

const toDebtCharge = (c: ChargeRow, grace: number): DebtCharge => ({
  id: c.id,
  due: chargeDue({ periodStart: c.periodStart, period: c.period, createdYmd: tashkentYmd(c.createdAt) }, grace),
  net: c.amount - c.refunds.reduce((s, r) => s + r.amount, 0),
});

async function graceDaysOf(centerId: string): Promise<number> {
  const c = await prisma.center.findUnique({ where: { id: centerId }, select: { billingPolicy: true } });
  return readPolicy(c?.billingPolicy).graceDays;
}

export async function listDebtorsCrm(centerId: string, filters: DebtorFilters) {
  const base = await listDebtors(centerId, { q: filters.q, groupId: filters.groupId, teacherId: filters.teacherId });
  const today = todayYmd();
  const managers = await listManagers(centerId);
  const emptyAging = summarizeAging([]);
  if (base.rows.length === 0) {
    return { rows: [], count: 0, totalDebt: 0, aging: emptyAging, statusCounts: {}, followUpDue: 0, brokenPromises: 0, managers, today };
  }
  const ids = base.rows.map((r) => r.id);
  const [notes, charges, grace, reminders] = await Promise.all([
    prisma.debtorNote.findMany({ where: { centerId, studentId: { in: ids } } }),
    prisma.charge.findMany({
      where: { centerId, studentId: { in: ids }, status: 'ACTIVE' },
      select: {
        id: true,
        studentId: true,
        kind: true,
        period: true,
        periodStart: true,
        createdAt: true,
        amount: true,
        group: { select: { name: true } },
        refunds: { select: { amount: true } },
      },
    }),
    graceDaysOf(centerId),
    prisma.messageLog.groupBy({
      by: ['studentId'],
      where: {
        centerId,
        event: 'DEBT',
        studentId: { in: ids },
        status: { in: ['PENDING', 'SENDING', 'SENT', 'DRY_RUN'] },
      },
      _max: { createdAt: true },
    }),
  ]);

  const noteBy = new Map(notes.map((n) => [n.studentId, n]));
  const chargesBy = new Map<string, ChargeRow[]>();
  for (const c of charges) chargesBy.set(c.studentId, [...(chargesBy.get(c.studentId) ?? []), c]);
  const reminderBy = new Map(reminders.map((r) => [r.studentId, r._max.createdAt]));
  const managerName = new Map(managers.map((m) => [m.id, m.fullName]));

  // Aloqadan keyin kelgan to'lovlar (qisman to'lov belgisi)
  const lastContacts = notes.filter((n) => n.lastContactAt).map((n) => n.lastContactAt as Date);
  const paidSince = new Map<string, number>();
  if (lastContacts.length > 0) {
    const minDate = new Date(Math.min(...lastContacts.map((d) => d.getTime())));
    const pays = await prisma.payment.findMany({
      where: { centerId, studentId: { in: ids }, voidedAt: null, purpose: 'TUITION', paidAt: { gt: minDate } },
      select: { studentId: true, amount: true, paidAt: true },
    });
    for (const pay of pays) {
      const last = noteBy.get(pay.studentId)?.lastContactAt;
      if (last && pay.paidAt > last) paidSince.set(pay.studentId, (paidSince.get(pay.studentId) ?? 0) + pay.amount);
    }
  }

  const all = base.rows.map((r) => {
    const n = noteBy.get(r.id);
    const parts = allocateDebt((chargesBy.get(r.id) ?? []).map((c) => toDebtCharge(c, grace)), r.debt);
    const age = debtAge(parts, today);
    const status = n?.contactStatus ?? 'NONE';
    const fu = followUpState(
      { status, promisedDate: n?.promisedDate ?? null, nextContactAt: n?.nextContactAt ?? null },
      today
    );
    const paid = paidSince.get(r.id) ?? 0;
    return {
      ...r,
      ageDays: age.ageDays,
      oldestDue: age.oldestDue,
      agingBucket: age.bucket,
      byBucket: age.byBucket,
      responsibleId: n?.responsibleId ?? null,
      responsibleName: n?.responsibleId ? (managerName.get(n.responsibleId) ?? null) : null,
      lastContactAt: n?.lastContactAt ?? null,
      nextContactAt: n?.nextContactAt ?? null,
      promisedDate: n?.promisedDate ?? null,
      promisedAmount: n?.promisedAmount ?? null,
      followUpDue: fu.followUpDue,
      brokenPromise: fu.brokenPromise,
      lastReminderAt: reminderBy.get(r.id) ?? null,
      paidSinceContact: paid,
      partialPaid: paid > 0 && r.debt > 0,
    };
  });

  const statusCounts: Record<string, number> = {};
  for (const r of all) statusCounts[r.contactStatus] = (statusCounts[r.contactStatus] ?? 0) + 1;

  const matches = (r: (typeof all)[number], skip?: 'bucket') =>
    (!filters.status || r.contactStatus === filters.status) &&
    (!filters.responsibleId ||
      (filters.responsibleId === 'NONE' ? !r.responsibleId : r.responsibleId === filters.responsibleId)) &&
    (skip === 'bucket' || !filters.bucket || r.agingBucket === filters.bucket) &&
    (!filters.followUp || (filters.followUp === 'due' ? r.followUpDue : r.brokenPromise));

  // Qarz yoshi kartochkalari oraliq filtrisiz hisoblanadi (tanlash uchun hammasi ko'rinib tursin)
  const forAging = all.filter((r) => matches(r, 'bucket'));
  const rows = all
    .filter((r) => matches(r))
    .sort((a, b) => b.ageDays - a.ageDays || b.debt - a.debt);
  return {
    rows,
    count: rows.length,
    totalDebt: rows.reduce((s, r) => s + r.debt, 0),
    aging: summarizeAging(forAging.map((r) => r.byBucket)) as AgingSummaryRow[],
    statusCounts,
    followUpDue: all.filter((r) => r.followUpDue).length,
    brokenPromises: all.filter((r) => r.brokenPromise).length,
    managers,
    today,
  };
}

export async function getDebtorDetail(centerId: string, studentId: string) {
  const student = await prisma.user.findFirst({
    where: { id: studentId, centerId, role: 'STUDENT' },
    select: { id: true, fullName: true, phone: true, studentCode: true, isActive: true },
  });
  if (!student) return null;
  const today = todayYmd();
  const [balances, grace, note, charges, payments, contacts, reminders, managers] = await Promise.all([
    getBalances(centerId, [studentId]),
    graceDaysOf(centerId),
    prisma.debtorNote.findUnique({ where: { centerId_studentId: { centerId, studentId } } }),
    prisma.charge.findMany({
      where: { centerId, studentId, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        studentId: true,
        kind: true,
        period: true,
        periodStart: true,
        periodEnd: true,
        comment: true,
        createdAt: true,
        amount: true,
        group: { select: { name: true } },
        refunds: { select: { amount: true } },
      },
    }),
    prisma.payment.findMany({
      where: { centerId, studentId, voidedAt: null, purpose: 'TUITION' },
      orderBy: { paidAt: 'desc' },
      take: 20,
      select: { id: true, amount: true, discount: true, method: true, methodLabel: true, paidAt: true, forMonth: true, refundedAmount: true },
    }),
    prisma.debtorContact.findMany({
      where: { centerId, studentId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    prisma.messageLog.findMany({
      where: { centerId, studentId, event: 'DEBT' },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, channel: true, status: true, recipientType: true, recipientName: true, createdAt: true, text: true },
    }),
    listManagers(centerId),
  ]);
  const debt = Math.max(0, -(balances.get(studentId)?.balance ?? 0));
  const debtCharges = charges.map((c) => ({ row: c, dc: toDebtCharge(c as ChargeRow, grace) }));
  const parts = allocateDebt(debtCharges.map((x) => x.dc), debt);
  const unpaidBy = new Map<string, UnpaidPart>(parts.map((p) => [p.id, p]));
  const age = debtAge(parts, today);

  const unpaid = debtCharges
    .filter((x) => unpaidBy.has(x.row.id))
    .map((x) => {
      const part = unpaidBy.get(x.row.id) as UnpaidPart;
      const overdue = daysBetween(part.due, today);
      return {
        id: x.row.id,
        kind: x.row.kind,
        period: x.row.period,
        periodStart: x.row.periodStart,
        periodEnd: x.row.periodEnd,
        groupName: x.row.group?.name ?? null,
        comment: x.row.comment,
        amount: x.dc.net,
        unpaid: part.unpaid,
        due: part.due,
        overdueDays: Math.max(0, overdue),
        bucket: bucketOf(overdue).key,
      };
    })
    .sort((a, b) => (a.due < b.due ? -1 : 1));

  const opening = debtCharges
    .filter((x) => x.row.kind === OPENING_KIND)
    .map((x) => ({
      id: x.row.id,
      date: x.row.periodStart ?? x.row.period,
      amount: x.dc.net,
      unpaid: unpaidBy.get(x.row.id)?.unpaid ?? 0,
      paid: x.dc.net - (unpaidBy.get(x.row.id)?.unpaid ?? 0),
      comment: x.row.comment,
      createdAt: x.row.createdAt,
    }));

  const names = new Map(managers.map((m) => [m.id, m.fullName]));
  const actorIds = [...new Set(contacts.map((c) => c.actorId).filter((x): x is string => !!x))].filter((id) => !names.has(id));
  if (actorIds.length > 0) {
    const extra = await prisma.user.findMany({ where: { centerId, id: { in: actorIds } }, select: { id: true, fullName: true } });
    for (const u of extra) names.set(u.id, u.fullName);
  }
  const lastContactAt = note?.lastContactAt ?? null;
  return {
    student,
    debt,
    today,
    graceDays: grace,
    ageDays: age.ageDays,
    oldestDue: age.oldestDue,
    agingBucket: age.bucket,
    byBucket: age.byBucket,
    state: {
      contactStatus: note?.contactStatus ?? 'NONE',
      note: note?.note ?? null,
      responsibleId: note?.responsibleId ?? null,
      responsibleName: note?.responsibleId ? (names.get(note.responsibleId) ?? null) : null,
      lastContactAt,
      nextContactAt: note?.nextContactAt ?? null,
      promisedDate: note?.promisedDate ?? null,
      promisedAmount: note?.promisedAmount ?? null,
      ...followUpState(
        { status: note?.contactStatus ?? 'NONE', promisedDate: note?.promisedDate ?? null, nextContactAt: note?.nextContactAt ?? null },
        today
      ),
    },
    unpaid,
    opening,
    openingTotal: opening.reduce((s, o) => s + o.amount, 0),
    openingUnpaid: opening.reduce((s, o) => s + o.unpaid, 0),
    payments: payments.map((p) => ({
      id: p.id,
      amount: p.amount,
      discount: p.discount,
      method: p.method,
      methodLabel: p.methodLabel,
      paidAt: p.paidAt,
      forMonth: p.forMonth,
      refundedAmount: p.refundedAmount,
      afterContact: !!lastContactAt && p.paidAt > lastContactAt,
    })),
    contacts: contacts.map((c) => ({
      id: c.id,
      channel: c.channel,
      status: c.status,
      statusLabel: c.status ? (CONTACT_STATUS_LABELS[c.status as ContactStatus] ?? c.status) : null,
      note: c.note,
      promisedDate: c.promisedDate,
      promisedAmount: c.promisedAmount,
      nextContactAt: c.nextContactAt,
      debtAtTime: c.debtAtTime,
      actorId: c.actorId,
      actorName: c.actorId ? (names.get(c.actorId) ?? null) : null,
      createdAt: c.createdAt,
    })),
    reminders,
    managers,
  };
}

/**
 * Bog'lanishni yozish: tarixga yangi qator (hech qachon o'zgartirilmaydi) va joriy holatni yangilash.
 * Holat `RESOLVED` bo'lsa, va'da va keyingi bog'lanish sanasi tozalanadi. Sanalar yuborilmasa avvalgisi saqlanadi.
 */
export async function logContact(centerId: string, actorId: string, studentId: string, input: ContactInput) {
  const student = await prisma.user.findFirst({
    where: { id: studentId, centerId, role: 'STUDENT' },
    select: { id: true, fullName: true },
  });
  if (!student) return null;
  if (input.responsibleId) {
    const mgr = await prisma.user.findFirst({
      where: { id: input.responsibleId, centerId, isActive: true, role: { in: [...MANAGER_ROLES] } },
      select: { id: true },
    });
    if (!mgr) return 'BAD_RESPONSIBLE' as const;
  }
  const balances = await getBalances(centerId, [studentId]);
  const debt = Math.max(0, -(balances.get(studentId)?.balance ?? 0));
  const before = await prisma.debtorNote.findUnique({ where: { centerId_studentId: { centerId, studentId } } });
  const resolved = input.status === 'RESOLVED';
  const status = input.status ?? before?.contactStatus ?? 'NONE';
  const data = {
    contactStatus: status,
    ...(input.note !== null ? { note: input.note } : {}),
    updatedById: actorId,
    ...(input.responsibleId !== undefined ? { responsibleId: input.responsibleId } : {}),
    lastContactAt: new Date(),
    nextContactAt: resolved ? null : (input.nextContactAt ?? before?.nextContactAt ?? null),
    promisedDate: resolved ? null : (input.promisedDate ?? before?.promisedDate ?? null),
    promisedAmount: resolved ? null : (input.promisedAmount ?? (input.promisedDate ? null : (before?.promisedAmount ?? null))),
  };
  const [contact, saved] = await prisma.$transaction([
    prisma.debtorContact.create({
      data: {
        centerId,
        studentId,
        channel: input.channel,
        status,
        note: input.note,
        promisedDate: input.promisedDate,
        promisedAmount: input.promisedAmount,
        nextContactAt: input.nextContactAt,
        debtAtTime: debt,
        actorId,
      },
    }),
    prisma.debtorNote.upsert({
      where: { centerId_studentId: { centerId, studentId } },
      update: data,
      create: { centerId, studentId, ...data },
    }),
  ]);
  return { contact, note: saved, before, student };
}

/** Yuborilgan eslatmalarni bog'lanish tarixiga yozish ("oxirgi bog'lanish" yangilanadi, holat o'zgarmaydi) */
export async function recordReminderContacts(
  centerId: string,
  actorId: string,
  reminded: { studentId: string; channels: string[]; debt: number }[]
) {
  const now = new Date();
  for (let i = 0; i < reminded.length; i += 50) {
    const chunk = reminded.slice(i, i + 50);
    await prisma.$transaction([
      prisma.debtorContact.createMany({
        data: chunk.map((r) => ({
          centerId,
          studentId: r.studentId,
          channel: 'REMINDER',
          status: null,
          note: `Qarz eslatmasi yuborildi (${r.channels.join(', ')})`,
          debtAtTime: r.debt,
          actorId,
        })),
      }),
      ...chunk.map((r) =>
        prisma.debtorNote.upsert({
          where: { centerId_studentId: { centerId, studentId: r.studentId } },
          update: { lastContactAt: now, updatedById: actorId },
          create: { centerId, studentId: r.studentId, lastContactAt: now, updatedById: actorId },
        })
      ),
    ]);
  }
}

export { AGING_BUCKETS };
