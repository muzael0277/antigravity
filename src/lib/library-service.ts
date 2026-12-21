import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { escapeHtml, notifyUsers, studentAndParentIds } from './telegram';
import { tashkentYmd } from './billing';
import {
  addDaysYmd, canIssueCopy, formatCopyCode, loanState, MANUAL_COPY_STATUSES, MAX_RENEWALS, normalizeLibrary, parseCopyCodeNumber,
  reminderKind, resolveDueDate,
} from './library-core';

/**
 * Phase 15 — kutubxona servisi. Nusxa ikki marta berilmaydi: berish nusxa bo'yicha advisory-lock ostida
 * tranzaksiyada, `updateMany where status = AVAILABLE` bilan (count=1 bo'lsagina qarz yoziladi).
 */
type Tx = Prisma.TransactionClient;

export class LibraryError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
const safe = async (fn: () => Promise<unknown>) => {
  try { await fn(); } catch (e) { console.error('Library notify error:', e); }
};
export const todayTashkent = () => tashkentYmd(new Date());

export async function getLibraryConfig(centerId: string) {
  const c = await prisma.center.findUnique({ where: { id: centerId }, select: { library: true } });
  return normalizeLibrary(c?.library);
}

/** Yangi nusxalar (markaz bo'yicha ketma-ket KT-000001 kodlari; advisory-lock ostida) */
export async function addCopies(centerId: string, bookId: string, branchId: string | null, count: number, note: string | null) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`library-code:${centerId}`}))`;
    const book = await tx.libraryBook.findFirst({ where: { id: bookId, centerId }, select: { id: true } });
    if (!book) throw new LibraryError(404, 'Kitob topilmadi');
    if (branchId && !(await tx.branch.findFirst({ where: { id: branchId, centerId }, select: { id: true } }))) throw new LibraryError(400, 'Filial topilmadi');
    const codes = await tx.libraryCopy.findMany({ where: { centerId }, select: { code: true } });
    let max = 0;
    for (const c of codes) max = Math.max(max, parseCopyCodeNumber(c.code) ?? 0);
    const created: { id: string; code: string }[] = [];
    for (let i = 1; i <= count; i++) {
      const row = await tx.libraryCopy.create({ data: { centerId, bookId, branchId, code: formatCopyCode(max + i), note }, select: { id: true, code: true } });
      created.push(row);
    }
    return created;
  });
}

export async function setCopyStatus(centerId: string, copyId: string, status: string) {
  if (!(MANUAL_COPY_STATUSES as readonly string[]).includes(status)) throw new LibraryError(400, "Holat noto'g'ri");
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`library-copy:${copyId}`}))`;
    const copy = await tx.libraryCopy.findFirst({ where: { id: copyId, centerId }, select: { id: true, status: true } });
    if (!copy) throw new LibraryError(404, 'Nusxa topilmadi');
    if (copy.status === 'LOANED') throw new LibraryError(409, "Nusxa o'quvchida: avval qaytarib oling");
    await tx.libraryCopy.update({ where: { id: copyId }, data: { status } });
    return { ok: true };
  });
}

/** Kod yoki id bo'yicha nusxa (shtrix/QR skaneri kodni yuboradi) */
export async function findCopy(tx: Tx | typeof prisma, centerId: string, ref: string) {
  const code = ref.trim().toUpperCase();
  return tx.libraryCopy.findFirst({ where: { centerId, OR: [{ code }, { id: ref.trim() }] }, include: { book: { select: { id: true, title: true, isActive: true } } } });
}

export async function issueLoan(p: { centerId: string; copyRef: string; studentId: string; dueDate?: unknown; note?: string | null; byId: string }) {
  const cfg = await getLibraryConfig(p.centerId);
  const today = todayTashkent();
  const due = resolveDueDate(today, cfg.loanDays, p.dueDate);
  if (!due.ok) throw new LibraryError(400, due.error);
  const loan = await prisma.$transaction(async (tx) => {
    const found = await findCopy(tx, p.centerId, p.copyRef);
    if (!found) throw new LibraryError(404, 'Nusxa topilmadi');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`library-copy:${found.id}`}))`;
    const student = await tx.user.findFirst({ where: { id: p.studentId, centerId: p.centerId, role: 'STUDENT' }, select: { id: true, isActive: true, fullName: true } });
    if (!student) throw new LibraryError(404, "O'quvchi topilmadi");
    if (!student.isActive) throw new LibraryError(403, "O'quvchi faol emas");
    if (!found.book.isActive) throw new LibraryError(409, 'Kitob katalogdan olingan');
    // Bir o'quvchining qarzlari soni ham shu o'quvchi bo'yicha lock ostida tekshiriladi
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`library-student:${p.centerId}:${p.studentId}`}))`;
    const open = await tx.libraryLoan.count({ where: { centerId: p.centerId, studentId: p.studentId, returnedAt: null } });
    if (open >= cfg.maxLoansPerStudent) throw new LibraryError(409, `O'quvchi ${cfg.maxLoansPerStudent} tadan ko'p kitob ola olmaydi`);
    const moved = await tx.libraryCopy.updateMany({ where: { id: found.id, centerId: p.centerId, status: 'AVAILABLE' }, data: { status: 'LOANED' } });
    if (moved.count !== 1 || !canIssueCopy('AVAILABLE')) throw new LibraryError(409, 'Bu nusxa hozir berib bo‘lmaydi (allaqachon berilgan yoki hisobdan chiqarilgan)');
    const row = await tx.libraryLoan.create({
      data: { centerId: p.centerId, copyId: found.id, bookId: found.bookId, studentId: p.studentId, dueDate: due.due, note: p.note ?? null, issuedById: p.byId },
      select: { id: true, dueDate: true, studentId: true },
    });
    return { ...row, title: found.book.title, code: found.code };
  });
  await safe(() => notifyUsers([loan.studentId], `📚 Kutubxona: «${escapeHtml(loan.title)}» sizga berildi. Qaytarish muddati: <b>${loan.dueDate}</b>.`));
  return loan;
}

export async function returnLoan(centerId: string, loanId: string, byId: string, copyStatus: 'AVAILABLE' | 'LOST' = 'AVAILABLE') {
  return prisma.$transaction(async (tx) => {
    const loan = await tx.libraryLoan.findFirst({ where: { id: loanId, centerId }, select: { id: true, copyId: true, returnedAt: true } });
    if (!loan) throw new LibraryError(404, 'Qarz topilmadi');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`library-copy:${loan.copyId}`}))`;
    // Holat himoyasi: ikki marta qaytarish bir marta bajariladi
    const done = await tx.libraryLoan.updateMany({ where: { id: loanId, centerId, returnedAt: null }, data: { returnedAt: new Date(), returnedById: byId } });
    if (done.count !== 1) throw new LibraryError(409, 'Bu kitob allaqachon qaytarilgan');
    await tx.libraryCopy.update({ where: { id: loan.copyId }, data: { status: copyStatus } });
    return { ok: true, copyStatus };
  });
}

export async function renewLoan(centerId: string, loanId: string, requestedDue?: unknown) {
  const cfg = await getLibraryConfig(centerId);
  const today = todayTashkent();
  return prisma.$transaction(async (tx) => {
    const loan = await tx.libraryLoan.findFirst({ where: { id: loanId, centerId }, select: { id: true, copyId: true, dueDate: true, renewals: true, returnedAt: true } });
    if (!loan) throw new LibraryError(404, 'Qarz topilmadi');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`library-copy:${loan.copyId}`}))`;
    if (loan.returnedAt) throw new LibraryError(409, 'Kitob qaytarilgan');
    if (loan.renewals >= MAX_RENEWALS) throw new LibraryError(409, `Muddatni ${MAX_RENEWALS} martadan ko'p uzaytirib bo'lmaydi`);
    const base = loan.dueDate > today ? loan.dueDate : today;
    const due = requestedDue === undefined ? { ok: true as const, due: addDaysYmd(base, cfg.loanDays) } : resolveDueDate(today, cfg.loanDays, requestedDue);
    if (!due.ok) throw new LibraryError(400, due.error);
    if (due.due <= loan.dueDate) throw new LibraryError(400, "Yangi muddat joriy muddatdan keyin bo'lsin");
    const done = await tx.libraryLoan.updateMany({ where: { id: loanId, centerId, returnedAt: null, renewals: loan.renewals }, data: { dueDate: due.due, renewals: { increment: 1 }, lastReminderOn: null } });
    if (done.count !== 1) throw new LibraryError(409, "Qarz bir vaqtda o'zgartirildi, qayta urinib ko'ring");
    return { dueDate: due.due, renewals: loan.renewals + 1 };
  });
}

export function toLoanItem(l: { id: string; dueDate: string; issuedAt: Date; returnedAt: Date | null; renewals: number; note: string | null; book: { id: string; title: string; author: string | null }; copy: { code: string }; student?: { id: string; fullName: string; studentCode: string | null } }, today: string) {
  return {
    id: l.id, bookId: l.book.id, title: l.book.title, author: l.book.author, code: l.copy.code, issuedAt: l.issuedAt, dueDate: l.dueDate,
    returnedAt: l.returnedAt, renewals: l.renewals, note: l.note, state: loanState(l, today),
    student: l.student ? { id: l.student.id, fullName: l.student.fullName, studentCode: l.student.studentCode } : undefined,
  };
}

/** O'quvchi kutubxona profili: joriy, tarix, statistika */
export async function studentLibrary(centerId: string, studentId: string) {
  const today = todayTashkent();
  const rows = await prisma.libraryLoan.findMany({
    where: { centerId, studentId }, orderBy: { issuedAt: 'desc' }, take: 200,
    include: { book: { select: { id: true, title: true, author: true } }, copy: { select: { code: true } } },
  });
  const items = rows.map((r) => toLoanItem(r, today));
  return {
    current: items.filter((i) => i.state !== 'RETURNED'),
    history: items.filter((i) => i.state === 'RETURNED'),
    stats: { total: items.length, open: items.filter((i) => i.state !== 'RETURNED').length, overdue: items.filter((i) => i.state === 'OVERDUE').length },
  };
}

/** Kunlik eslatma (cron): muddatidan 1 kun oldin / muddat kuni / kechikkan. Kuniga bir marta (o'quvchi va ota-onasiga Telegram orqali). */
export async function runLibraryReminders() {
  const today = todayTashkent();
  const loans = await prisma.libraryLoan.findMany({
    where: { returnedAt: null, dueDate: { lte: addDaysYmd(today, 1) }, OR: [{ lastReminderOn: null }, { lastReminderOn: { not: today } }] },
    include: { book: { select: { title: true } } }, take: 2000,
  });
  let sent = 0;
  for (const l of loans) {
    const kind = reminderKind(l, today);
    if (!kind) continue;
    const t = escapeHtml(l.book.title);
    const text = kind === 'DUE_TOMORROW' ? `📚 «${t}» kitobini ertaga (${l.dueDate}) qaytarish kerak.`
      : kind === 'DUE_TODAY' ? `📚 «${t}» kitobini bugun qaytarish kerak.`
      : `⚠️ «${t}» kitobining qaytarish muddati o'tgan (${l.dueDate}). Iltimos, qaytaring.`;
    const claimed = await prisma.libraryLoan.updateMany({ where: { id: l.id, returnedAt: null, OR: [{ lastReminderOn: null }, { lastReminderOn: { not: today } }] }, data: { lastReminderOn: today } });
    if (claimed.count !== 1) continue;
    await safe(async () => notifyUsers(await studentAndParentIds(l.studentId), text));
    sent++;
  }
  return { checked: loans.length, sent };
}
