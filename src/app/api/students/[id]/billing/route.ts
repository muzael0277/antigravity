import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { isYmd } from '@/lib/billing';
import {
  BillingError,
  cancelCharge,
  cancelFreeze,
  createFreeze,
  getStudentLedger,
  manualCharge,
  refundPayment,
  todayYmd,
} from '@/lib/billing-service';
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
  if (!hasPermission(user.role, 'finance:view')) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const { id } = await context.params;
  const ledger = await getStudentLedger(user.centerId, id);
  if (!ledger) return NextResponse.json({ error: "O'quvchi topilmadi" }, { status: 404 });
  return NextResponse.json(ledger);
}

/**
 * Amallar (body.action):
 * - manualCharge: { amount, comment, groupId? } — "Balansdan yechish"
 * - cancelCharge: { chargeId, reason? }
 * - refundPayment: { paymentId, amount?, note? } — "To'lovni qaytarish"
 * - freeze: { groupId, fromDate, toDate, reason? }
 * - cancelFreeze: { freezeId }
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
    if (!hasPermission(user.role, 'finance:manage')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const centerId = user.centerId;
    const { id: studentId } = await context.params;
    const student = await prisma.user.findFirst({
      where: { id: studentId, centerId, role: 'STUDENT' },
      select: { id: true },
    });
    if (!student) return NextResponse.json({ error: "O'quvchi topilmadi" }, { status: 404 });

    const body = await req.json();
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
        return NextResponse.json({ charge }, { status: 201 });
      }
      case 'cancelCharge': {
        const chargeId = String(body.chargeId || '');
        const owned = await prisma.charge.findFirst({
          where: { id: chargeId, centerId, studentId },
          select: { id: true },
        });
        if (!owned) return NextResponse.json({ error: 'Hisob topilmadi' }, { status: 404 });
        await cancelCharge(centerId, chargeId, user.id, cleanText(body.reason, 500));
        return NextResponse.json({ ok: true });
      }
      case 'refundPayment': {
        const paymentId = String(body.paymentId || '');
        const owned = await prisma.payment.findFirst({
          where: { id: paymentId, centerId, studentId },
          select: { id: true },
        });
        if (!owned) return NextResponse.json({ error: "To'lov topilmadi" }, { status: 404 });
        const amount =
          body.amount === undefined || body.amount === null || body.amount === ''
            ? null
            : parseMoney(body.amount);
        if (amount === null && body.amount !== undefined && body.amount !== null && body.amount !== '') {
          return NextResponse.json({ error: "Qaytarish summasini to'g'ri kiriting" }, { status: 400 });
        }
        const payment = await refundPayment({
          centerId,
          paymentId,
          amount,
          note: cleanText(body.note, 500),
        });
        return NextResponse.json({ payment });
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
        return NextResponse.json({ freeze }, { status: 201 });
      }
      case 'cancelFreeze': {
        const freezeId = String(body.freezeId || '');
        const owned = await prisma.groupFreeze.findFirst({
          where: { id: freezeId, centerId, studentId },
          select: { id: true },
        });
        if (!owned) return NextResponse.json({ error: 'Muzlatish topilmadi' }, { status: 404 });
        await cancelFreeze(centerId, freezeId, user.id);
        return NextResponse.json({ ok: true });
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
        return NextResponse.json({ price }, { status: 201 });
      }
      case 'removePrice': {
        const { count } = await prisma.studentPrice.deleteMany({
          where: { id: String(body.priceId || ''), centerId, studentId },
        });
        if (count === 0) return NextResponse.json({ error: 'Narx topilmadi' }, { status: 404 });
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "Noto'g'ri amal" }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof BillingError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Student billing error:', error);
    return NextResponse.json({ error: 'Amalni bajarishda xatolik' }, { status: 500 });
  }
}
