import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can, getAccess, type Action } from '@/lib/permissions';
import { canWriteAny } from '@/lib/access-core';
import { audit } from '@/lib/audit';
import { isYmd } from '@/lib/billing';
import { isCalendarYmd } from '@/lib/student-profile';
import { effectivePricingView, personalPriceWarning } from '@/lib/pricing-rules';
import { priceConfirmResponse } from '@/lib/price-guard';
import { parseDebtAmount, parseDebtDate } from '@/lib/opening-debt';
import { canEnterOpeningDebts } from '@/lib/opening-debt-access';
import {
  BillingError,
  cancelCharge,
  cancelFreeze,
  createFreeze,
  resumeFreeze,
  createOpeningDebts,
  getStudentLedger,
  manualCharge,
  todayYmd,
} from '@/lib/billing-service';
import { PaymentError, refundPayment } from '@/lib/payment-service';
import { ensureRefundReceipt, receiptForPrint } from '@/lib/receipts';
import { cleanMethodLabel, isPaymentMethod } from '@/lib/payment-methods';
import { cleanReason, normalizeIdempotencyKey } from '@/lib/payment-rules';
import { cleanText, parseMoney } from '@/lib/validate';

/** O'quvchi balansi, to'lovlar, hisoblar, muzlatishlar va shaxsiy narxlar */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!(await can(user, 'finance', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const { id } = await context.params;
  const ledger = await getStudentLedger(user.centerId, id);
  if (!ledger) return NextResponse.json({ error: "O'quvchi topilmadi" }, { status: 404 });
  return NextResponse.json(ledger);
}

/** Har bir amal uchun Moliya bo'limidagi kerakli huquq */
const ACTION_RIGHT: Record<string, Action> = {
  manualCharge: 'create',
  openingDebt: 'create',
  cancelCharge: 'archive',
  refundPayment: 'archive',
  freeze: 'edit',
  cancelFreeze: 'edit',
  resumeFreeze: 'edit',
  setPrice: 'edit',
  removePrice: 'edit',
};

/**
 * Amallar (body.action):
 * - manualCharge: { amount, comment, groupId? } — "Balansdan yechish"
 * - openingDebt: { amount, date?, note? } — "Eski qarz qo'shish" (faqat ADMIN)
 * - cancelCharge: { chargeId, reason? }
 * - refundPayment: { paymentId, amount?, reason, method?, methodLabel?, idempotencyKey? } — "To'lovni qaytarish"
 *   (amount bo'sh = qolgan qismi to'liq; qaytarish alohida yozuv va chek bilan saqlanadi)
 * - freeze: { groupId, fromDate, toDate, reason? }
 * - cancelFreeze: { freezeId }
 * - resumeFreeze: { freezeId, date? } — muzlatishni `date` (standart: bugun) dan tugatish; o'tgan kunlar muzlatilgan qoladi
 * - setPrice: { groupId, mode: PRICE|PERCENT|AMOUNT, value, validFrom?, validTo?, note? }
 * - removePrice: { priceId }
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!canWriteAny((await getAccess(user)).matrix, 'finance')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const centerId = user.centerId;
    const { id: studentId } = await context.params;
    const student = await prisma.user.findFirst({
      where: { id: studentId, centerId, role: 'STUDENT' },
      select: { id: true, fullName: true },
    });
    if (!student) return NextResponse.json({ error: "O'quvchi topilmadi" }, { status: 404 });

    const body = await req.json();
    if (!(await can(user, 'finance', ACTION_RIGHT[String(body.action)] ?? 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const groupInCenter = async (groupId: string) =>
      !!(await prisma.group.findFirst({ where: { id: groupId, centerId }, select: { id: true } }));

    switch (body.action) {
      case 'manualCharge': {
        const amount = parseMoney(body.amount);
        const comment = cleanText(body.comment, 500);
        const groupId = body.groupId ? String(body.groupId) : null;
        if (amount === null || !comment) {
          return NextResponse.json({ error: 'Summa va izohni kiriting' }, { status: 400 });
        }
        if (groupId && !(await groupInCenter(groupId))) {
          return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 400 });
        }
        const charge = await manualCharge({ centerId, studentId, amount, comment, groupId, actorId: user.id });
        audit(user, {
          section: 'finance',
          action: 'CREATE',
          entityType: 'Charge',
          entityId: charge.id,
          summary: `Qo'lda hisob (balansdan yechish): ${student.fullName}, ${amount.toLocaleString('ru-RU')} so'm`,
          after: { studentId, amount, comment, groupId, kind: 'MANUAL' },
        });
        return NextResponse.json({ charge }, { status: 201 });
      }
      case 'openingDebt': {
        if (!(await canEnterOpeningDebts(user))) {
          return NextResponse.json({ error: "Eski qarzni faqat markaz egasi (admin) kirita oladi" }, { status: 403 });
        }
        const amount = parseDebtAmount(body.amount);
        if (amount === null) {
          return NextResponse.json({ error: "Qarz summasini to'g'ri kiriting" }, { status: 400 });
        }
        const d = parseDebtDate(body.date, todayYmd());
        if ('error' in d) return NextResponse.json({ error: d.error }, { status: 400 });
        const note = cleanText(body.note, 500);
        const { created } = await createOpeningDebts({
          centerId,
          items: [{ studentId, amount, date: d.value, note }],
          source: 'MANUAL',
          actorId: user.id,
        });
        if (created.length === 0) {
          return NextResponse.json(
            { error: "Bu o'quvchiga shu summadagi eski qarz allaqachon kiritilgan. Xato bo'lsa, uni bekor qiling." },
            { status: 409 }
          );
        }
        audit(user, {
          section: 'finance',
          action: 'CREATE',
          entityType: 'Charge',
          entityId: created[0].id,
          summary: `Eski qarz kiritildi: ${student.fullName}, ${amount.toLocaleString('ru-RU')} so'm`,
          after: { studentId, amount, date: d.value, note, kind: 'OPENING' },
        });
        return NextResponse.json({ charge: created[0] }, { status: 201 });
      }
      case 'cancelCharge': {
        const chargeId = String(body.chargeId || '');
        const owned = await prisma.charge.findFirst({
          where: { id: chargeId, centerId, studentId },
          select: { id: true, status: true, amount: true, kind: true, period: true, comment: true },
        });
        if (!owned) return NextResponse.json({ error: 'Hisob topilmadi' }, { status: 404 });
        const reason = cleanText(body.reason, 500);
        await cancelCharge(centerId, chargeId, user.id, reason);
        audit(user, {
          section: 'finance',
          action: 'CANCEL',
          entityType: 'Charge',
          entityId: chargeId,
          summary: `Hisob bekor qilindi: ${student.fullName}, ${owned.amount.toLocaleString('ru-RU')} so'm${owned.period ? ` (${owned.period})` : ''}`,
          before: { status: owned.status, comment: owned.comment },
          after: { status: 'CANCELLED', comment: reason ?? owned.comment },
        });
        return NextResponse.json({ ok: true });
      }
      case 'refundPayment': {
        // Qaytarish alohida yozuv va alohida chek bilan saqlanadi; asl to'lov o'zgarmaydi (payment-service.ts)
        const paymentId = String(body.paymentId || '');
        const hasAmount = body.amount !== undefined && body.amount !== null && body.amount !== '';
        const amount = hasAmount ? parseMoney(body.amount) : null;
        if (hasAmount && amount === null) {
          return NextResponse.json({ error: "Qaytarish summasini to'g'ri kiriting" }, { status: 400 });
        }
        const reason = cleanReason(body.reason ?? body.note);
        if (!reason) {
          return NextResponse.json({ error: 'Qaytarish sababini yozing (kamida 3 belgi)' }, { status: 400 });
        }
        if (body.method !== undefined && body.method !== null && body.method !== '' && !isPaymentMethod(body.method)) {
          return NextResponse.json({ error: "Qaytarish usuli noto'g'ri" }, { status: 400 });
        }
        const done = await refundPayment({
          centerId,
          paymentId,
          studentId,
          amount,
          reason,
          method: isPaymentMethod(body.method) ? body.method : null,
          methodLabel: cleanMethodLabel(body.methodLabel),
          userId: user.id,
          idempotencyKey: normalizeIdempotencyKey(body.idempotencyKey),
        });
        if (!done.replay) {
          audit(user, {
            section: 'finance',
            action: 'REFUND',
            entityType: 'Payment',
            entityId: paymentId,
            summary: `To'lov qaytarildi: ${student.fullName}, ${done.refund.amount.toLocaleString('ru-RU')} so'm — ${reason}`,
            before: { refundedAmount: done.payment.refundedAmount - done.refund.amount },
            after: {
              refundedAmount: done.payment.refundedAmount,
              refundId: done.refund.id,
              method: done.refund.method,
              reason,
            },
          });
        }
        // Qaytarish cheki: xato qaytarishni to'xtatmaydi (chek keyin ham chop etiladi)
        let receipt = null;
        try {
          const r = await ensureRefundReceipt(done.refund.id, centerId, { id: user.id, fullName: user.fullName });
          receipt = r ? await receiptForPrint(r.id, centerId) : null;
        } catch (error) {
          console.error('Refund receipt error:', error);
        }
        return NextResponse.json({ payment: done.payment, refund: done.refund, receipt, replay: done.replay });
      }
      case 'freeze': {
        const groupId = String(body.groupId || '');
        const { fromDate, toDate } = body;
        if (!groupId || !isYmd(fromDate) || !isYmd(toDate)) {
          return NextResponse.json({ error: 'Guruh va muzlatish sanalarini kiriting' }, { status: 400 });
        }
        const freeze = await createFreeze({
          centerId,
          groupId,
          studentId,
          fromDate,
          toDate,
          reason: cleanText(body.reason, 500),
          actorId: user.id,
        });
        audit(user, {
          section: 'finance',
          action: 'CREATE',
          entityType: 'GroupFreeze',
          entityId: freeze.id,
          summary: `Muzlatish: ${student.fullName}, ${fromDate} — ${toDate}`,
          after: { groupId, fromDate, toDate, reason: freeze.reason },
        });
        return NextResponse.json({ freeze }, { status: 201 });
      }
      case 'cancelFreeze': {
        const freezeId = String(body.freezeId || '');
        const owned = await prisma.groupFreeze.findFirst({
          where: { id: freezeId, centerId, studentId },
          select: { id: true, fromDate: true, toDate: true, cancelledAt: true },
        });
        if (!owned) return NextResponse.json({ error: 'Muzlatish topilmadi' }, { status: 404 });
        await cancelFreeze(centerId, freezeId, user.id);
        audit(user, {
          section: 'finance',
          action: 'CANCEL',
          entityType: 'GroupFreeze',
          entityId: freezeId,
          summary: `Muzlatish bekor qilindi: ${student.fullName}, ${owned.fromDate} — ${owned.toDate}`,
          before: { cancelledAt: owned.cancelledAt },
          after: { cancelledAt: new Date() },
        });
        return NextResponse.json({ ok: true });
      }
      case 'resumeFreeze': {
        const freezeId = String(body.freezeId || '');
        if (body.date !== undefined && body.date !== null && body.date !== '' && !isCalendarYmd(body.date)) {
          return NextResponse.json({ error: "Davom ettirish sanasini to'g'ri kiriting" }, { status: 400 });
        }
        const resumeDate = body.date ? String(body.date) : todayYmd();
        const owned = await prisma.groupFreeze.findFirst({
          where: { id: freezeId, centerId, studentId },
          select: { id: true, fromDate: true, toDate: true, cancelledAt: true },
        });
        if (!owned) return NextResponse.json({ error: 'Muzlatish topilmadi' }, { status: 404 });
        const result = await resumeFreeze(centerId, freezeId, resumeDate, user.id);
        audit(user, {
          section: 'finance',
          action: result.cancelled ? 'CANCEL' : 'UPDATE',
          entityType: 'GroupFreeze',
          entityId: freezeId,
          summary: result.cancelled
            ? `Muzlatish bekor qilindi (davom ettirish): ${student.fullName}, ${owned.fromDate} — ${owned.toDate}`
            : `Muzlatish tugatildi (davom ettirish ${resumeDate}): ${student.fullName}, ${owned.fromDate} — ${result.newTo}`,
          before: { toDate: owned.toDate },
          after: result.cancelled ? { cancelledAt: new Date() } : { toDate: result.newTo },
        });
        return NextResponse.json({ ok: true, cancelled: result.cancelled, toDate: result.newTo });
      }
      case 'setPrice': {
        const groupId = String(body.groupId || '');
        const mode = String(body.mode || '');
        const validFrom = isYmd(body.validFrom) ? body.validFrom : todayYmd();
        const validTo = isYmd(body.validTo) ? body.validTo : null;
        if (!groupId || !(await groupInCenter(groupId))) {
          return NextResponse.json({ error: 'Guruhni tanlang' }, { status: 400 });
        }
        if (validTo && validTo < validFrom) {
          return NextResponse.json({ error: "Tugash sanasi boshlanishidan oldin bo'lmasin" }, { status: 400 });
        }
        const value = parseMoney(body.value, { allowZero: mode === 'PRICE' });
        if (value === null || !['PRICE', 'PERCENT', 'AMOUNT'].includes(mode)) {
          return NextResponse.json({ error: "Narx yoki chegirmani to'g'ri kiriting" }, { status: 400 });
        }
        if (mode === 'PERCENT' && value > 100) {
          return NextResponse.json({ error: "Chegirma foizi 1 dan 100 gacha bo'lsin" }, { status: 400 });
        }
        const enrolled = await prisma.groupStudent.findFirst({
          where: { centerId, groupId, studentId },
          select: { id: true },
        });
        if (!enrolled) {
          return NextResponse.json({ error: "O'quvchi bu guruhda emas" }, { status: 400 });
        }
        // Shubhali narx/chegirma (0, "260" ← 260 000, 100% chegirma) aniq tasdiqlanmaguncha saqlanmaydi.
        // Taqqoslash bazasi: guruhning shaxsiy chegirmasiz amaldagi narxi (hisoblash bilan bir xil qoida).
        const grp = await prisma.group.findFirst({
          where: { id: groupId, centerId },
          select: {
            pricingType: true,
            price: true,
            packageLessons: true,
            course: {
              select: { pricingType: true, monthlyFee: true, lessonPrice: true, packagePrice: true, packageLessons: true },
            },
          },
        });
        if (grp) {
          const warning = personalPriceWarning({ mode, value, base: effectivePricingView(grp.course, grp).price });
          const confirm = priceConfirmResponse(warning ? [{ ...warning, field: 'personalPrice' }] : [], body);
          if (confirm) return confirm;
        }
        const price = await prisma.studentPrice.create({
          data: {
            centerId,
            studentId,
            groupId,
            price: mode === 'PRICE' ? value : null,
            discountPercent: mode === 'PERCENT' ? value : null,
            discountAmount: mode === 'AMOUNT' ? value : null,
            validFrom,
            validTo,
            note: cleanText(body.note, 500),
            createdById: user.id,
          },
        });
        audit(user, {
          section: 'finance',
          action: 'CREATE',
          entityType: 'StudentPrice',
          entityId: price.id,
          summary: `Shaxsiy narx/chegirma: ${student.fullName}`,
          after: price,
          ignore: ['id', 'centerId', 'createdById', 'createdAt'],
        });
        return NextResponse.json({ price }, { status: 201 });
      }
      case 'removePrice': {
        const priceId = String(body.priceId || '');
        const old = await prisma.studentPrice.findFirst({ where: { id: priceId, centerId, studentId } });
        const { count } = await prisma.studentPrice.deleteMany({
          where: { id: priceId, centerId, studentId },
        });
        if (count === 0) return NextResponse.json({ error: 'Narx topilmadi' }, { status: 404 });
        audit(user, {
          section: 'finance',
          action: 'DELETE',
          entityType: 'StudentPrice',
          entityId: priceId,
          summary: `Shaxsiy narx olib tashlandi: ${student.fullName}`,
          before: old,
          ignore: ['id', 'centerId', 'createdById', 'createdAt'],
        });
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "Noto'g'ri amal" }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof BillingError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof PaymentError) {
      return NextResponse.json({ error: error.message, ...error.extra }, { status: error.status });
    }
    console.error('Student billing error:', error);
    return NextResponse.json({ error: 'Amalni bajarishda xatolik' }, { status: 500 });
  }
}
