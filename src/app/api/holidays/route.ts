import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { branchInCenter } from '@/lib/tenant';
import { addDays, isYmd, parseHolidayInput } from '@/lib/group-schedule';
import { todayYmd } from '@/lib/billing-service';

/** Bayram va dam olish kunlari: shu kunlarda darslar o'tmaydi (butun markaz yoki bitta filial uchun). */

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'groups', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const today = todayYmd();
  const fromRaw = sp.get('from');
  const toRaw = sp.get('to');
  const from = isYmd(fromRaw) ? fromRaw : addDays(today, -30);
  const to = isYmd(toRaw) ? toRaw : addDays(today, 400);
  const holidays = await prisma.holiday.findMany({
    where: { centerId: user.centerId, date: { gte: from, lte: to } },
    orderBy: { date: 'asc' },
  });
  return NextResponse.json({ holidays });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'groups', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

    const body = await req.json();
    const parsed = parseHolidayInput(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const branchId = body.branchId ? String(body.branchId) : null;
    if (branchId && !(await branchInCenter(branchId, user.centerId))) {
      return NextResponse.json({ error: 'Filial topilmadi' }, { status: 400 });
    }

    // branchId null bo'lganda unique indeks takrorni ushlamaydi — qo'lda tekshiriladi
    const dup = await prisma.holiday.findFirst({
      where: { centerId: user.centerId, date: parsed.data.date, branchId },
      select: { id: true },
    });
    if (dup) return NextResponse.json({ error: 'Bu kun allaqachon bayram sifatida belgilangan' }, { status: 409 });

    const holiday = await prisma.holiday.create({
      data: { centerId: user.centerId, branchId, ...parsed.data },
    });
    audit(user, {
      section: 'groups',
      action: 'CREATE',
      entityType: 'Holiday',
      entityId: holiday.id,
      summary: `Bayram kuni qo'shildi: ${holiday.name} (${holiday.date})`,
      after: { date: holiday.date, name: holiday.name, branchId },
    });
    return NextResponse.json({ holiday }, { status: 201 });
  } catch (error) {
    console.error('Create holiday error:', error);
    return NextResponse.json({ error: 'Bayram kunini saqlashda xatolik' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'groups', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id kerak' }, { status: 400 });
    const old = await prisma.holiday.findFirst({ where: { id, centerId: user.centerId } });
    if (!old) return NextResponse.json({ error: 'Bayram kuni topilmadi' }, { status: 404 });
    await prisma.holiday.deleteMany({ where: { id, centerId: user.centerId } });
    audit(user, {
      section: 'groups',
      action: 'DELETE',
      entityType: 'Holiday',
      entityId: id,
      summary: `Bayram kuni olib tashlandi: ${old.name} (${old.date})`,
      before: old,
      ignore: ['id', 'centerId'],
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Delete holiday error:', error);
    return NextResponse.json({ error: "Bayram kunini o'chirishda xatolik" }, { status: 500 });
  }
}
