import { NextRequest, NextResponse, after } from 'next/server';
import { onGroupJoined } from '@/lib/messages';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { addDays, isYmd } from '@/lib/billing';
import { enrollGuard } from '@/lib/group-schedule-service';
import {
  BillingError,
  enrollStudent,
  leaveGroup,
  todayYmd,
  transferStudent,
} from '@/lib/billing-service';

/** Sana bugundan juda uzoq bo'lmasin (xato kiritishdan himoya) */
function checkDate(raw: unknown, today: string): string | null {
  if (raw === undefined || raw === null || raw === '') return today;
  if (!isYmd(raw)) return null;
  if (raw < addDays(today, -62) || raw > addDays(today, 62)) return null;
  return raw;
}

const DATE_ERROR = "Sanani to'g'ri kiriting (bugundan ±2 oy oralig'ida)";

/**
 * O'quvchini guruhga qo'shish (body: studentId, startDate?) yoki boshqa guruhga ko'chirish
 * (body: action: 'transfer', studentId, toGroupId, date). Qo'shilganda oylik narx oy oxirigacha
 * proporsional hisoblanadi.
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

    if (!(await can(user, 'groups', 'edit'))) {
      return NextResponse.json(
        { error: "Sizda guruhga o'quvchi qo'shish huquqi yo'q" },
        { status: 403 }
      );
    }

    const { id: groupId } = await context.params;
    const body = await req.json();
    const studentId = String(body.studentId || '');
    const today = todayYmd();

    if (!studentId) {
      return NextResponse.json({ error: "O'quvchini tanlang" }, { status: 400 });
    }

    // Guruh va o'quvchi aynan shu markazga (centerId) tegishli ekanligini tekshirish
    const [group, student] = await Promise.all([
      prisma.group.findFirst({
        where: { id: groupId, centerId: user.centerId },
      }),
      prisma.user.findFirst({
        where: { id: studentId, centerId: user.centerId, role: 'STUDENT' },
      }),
    ]);

    if (!group || !student) {
      return NextResponse.json(
        { error: "Guruh yoki o'quvchi topilmadi" },
        { status: 404 }
      );
    }

    if (body.action === 'transfer') {
      const toGroupId = String(body.toGroupId || '');
      const date = checkDate(body.date, today);
      if (!toGroupId) return NextResponse.json({ error: 'Yangi guruhni tanlang' }, { status: 400 });
      if (!date) return NextResponse.json({ error: DATE_ERROR }, { status: 400 });
      const guard = await enrollGuard(user.centerId, toGroupId, studentId, groupId);
      if (!guard.ok) return NextResponse.json({ error: guard.error, full: guard.full }, { status: 409 });
      const { enrollment, charged } = await transferStudent({
        centerId: user.centerId,
        fromGroupId: groupId,
        toGroupId,
        studentId,
        date,
        actorId: user.id,
      });
      const toGroup = await prisma.group.findFirst({
        where: { id: toGroupId, centerId: user.centerId },
        select: { name: true },
      });
      const centerId = user.centerId;
      after(() =>
        onGroupJoined({
          centerId,
          enrollmentId: enrollment.id,
          groupName: toGroup?.name ?? '',
          studentId,
          startDate: date,
        })
      );
      audit(user, {
        section: 'groups',
        action: 'UPDATE',
        entityType: 'GroupStudent',
        entityId: enrollment.id,
        summary: `Ko'chirildi: ${student.fullName}, ${group.name} → ${toGroup?.name ?? ''} (${date})`,
        before: { groupId },
        // studentId faqat `after` da: o'quvchi profilidagi "Faoliyat tarixi" ko'chirishni shu orqali topadi
        after: { groupId: toGroupId, studentId, date },
      });
      return NextResponse.json({ enrollment, charged }, { status: 201 });
    }

    // Arxivdagi o'quvchi guruhga qo'shilmaydi: avval profilidan tiklash kerak (holat va hisoblar aralashmasin)
    if (student.studentStatus === 'ARCHIVED') {
      return NextResponse.json(
        { error: "Arxivdagi o'quvchini guruhga qo'shib bo'lmaydi. Avval uni tiklang" },
        { status: 409 }
      );
    }

    const startDate = checkDate(body.startDate, today);
    if (!startDate) return NextResponse.json({ error: DATE_ERROR }, { status: 400 });

    const already = await prisma.groupStudent.findUnique({
      where: { groupId_studentId: { groupId, studentId } },
      select: { id: true },
    });
    if (already) {
      return NextResponse.json({ error: "Bu o'quvchi allaqachon shu guruhda" }, { status: 409 });
    }

    const guard = await enrollGuard(user.centerId, groupId, studentId);
    if (!guard.ok) return NextResponse.json({ error: guard.error, full: guard.full }, { status: 409 });

    const { enrollment, charged } = await enrollStudent({
      centerId: user.centerId,
      groupId,
      studentId,
      startDate,
      actorId: user.id,
    });
    // Kutish ro'yxatida bo'lsa — endi guruhda, ro'yxatdan chiqariladi
    await prisma.groupWaitlist.deleteMany({ where: { groupId, studentId } });

    // Avtomatik SMS/Telegram ("Guruhga qo'shildi" qoidasi yoqilgan bo'lsa), javobni kechiktirmaydi
    const centerId = user.centerId;
    after(() =>
      onGroupJoined({ centerId, enrollmentId: enrollment.id, groupName: group.name, studentId, startDate })
    );

    audit(user, {
      section: 'groups',
      action: 'CREATE',
      entityType: 'GroupStudent',
      entityId: enrollment.id,
      summary: `Guruhga qo'shildi: ${student.fullName} → ${group.name} (${startDate})`,
      after: { groupId, studentId, startDate, charged },
    });
    return NextResponse.json({ enrollment, charged }, { status: 201 });
  } catch (error) {
    if (error instanceof BillingError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Enroll student error:', error);
    return NextResponse.json(
      { error: "O'quvchini guruhga qo'shishda xatolik yuz berdi" },
      { status: 500 }
    );
  }
}

/**
 * Guruhdan chiqarish. `lastDay` (YYYY-MM-DD, standart: bugun) — oxirgi dars kuni;
 * undan keyingi to'langan dars kunlari balansga qaytariladi.
 */
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!(await can(user, 'groups', 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const { id: groupId } = await context.params;
    const { searchParams } = new URL(req.url);
    const studentId = searchParams.get('studentId');
    const lastDay = checkDate(searchParams.get('lastDay'), todayYmd());
    const leaveReason = (searchParams.get('reason') ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || null;

    if (!studentId) {
      return NextResponse.json({ error: 'studentId kerak' }, { status: 400 });
    }
    if (!lastDay) return NextResponse.json({ error: DATE_ERROR }, { status: 400 });

    const [g, st] = await Promise.all([
      prisma.group.findFirst({ where: { id: groupId, centerId: user.centerId }, select: { name: true } }),
      prisma.user.findFirst({ where: { id: studentId, centerId: user.centerId }, select: { fullName: true } }),
    ]);
    await leaveGroup({
      centerId: user.centerId,
      groupId,
      studentId,
      lastDay,
      actorId: user.id,
    });
    audit(user, {
      section: 'groups',
      action: 'DELETE',
      entityType: 'GroupStudent',
      entityId: `${groupId}:${studentId}`,
      summary: `Guruhdan chiqarildi: ${st?.fullName ?? studentId} ← ${g?.name ?? groupId} (oxirgi kun ${lastDay})${leaveReason ? `, sabab: ${leaveReason}` : ''}`,
      before: { groupId, studentId },
      after: { lastDay, reason: leaveReason },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof BillingError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Remove student error:', error);
    return NextResponse.json(
      { error: "O'quvchini chiqarishda xatolik" },
      { status: 500 }
    );
  }
}
