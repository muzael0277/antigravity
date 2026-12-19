import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { isYmd } from '@/lib/group-schedule';
import { todayYmd } from '@/lib/billing-service';

/**
 * Guruhni bitirish (yakunlash). Guruh arxivga o'tadi (yangi hisoblar to'xtaydi), o'quvchilar ro'yxati va
 * barcha moliyaviy tarix o'zgarmaydi. Bitirishni qaytarish: PATCH { academicStatus: 'ACTIVE', isActive: true }.
 */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'groups', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const group = await prisma.group.findFirst({
      where: { id, centerId: user.centerId },
      select: { id: true, name: true, academicStatus: true, isActive: true },
    });
    if (!group) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
    if (group.academicStatus === 'GRADUATED') {
      return NextResponse.json({ error: 'Guruh allaqachon bitirilgan' }, { status: 409 });
    }
    const date = body.date === undefined || body.date === '' ? todayYmd() : body.date;
    if (!isYmd(date)) return NextResponse.json({ error: "Sanani to'g'ri kiriting" }, { status: 400 });

    const updated = await prisma.group.update({
      where: { id },
      data: { academicStatus: 'GRADUATED', graduatedOn: date, isActive: false, endDate: date },
      select: { id: true, name: true, academicStatus: true, graduatedOn: true, isActive: true, endDate: true },
    });
    const students = await prisma.groupStudent.count({ where: { groupId: id } });
    audit(user, {
      section: 'groups',
      action: 'UPDATE',
      entityType: 'Group',
      entityId: id,
      summary: `Guruh bitirildi: ${group.name} (${date}), ${students} ta o'quvchi`,
      before: { academicStatus: group.academicStatus, isActive: group.isActive },
      after: { academicStatus: 'GRADUATED', graduatedOn: date, isActive: false },
    });
    return NextResponse.json({ group: updated, students });
  } catch (error) {
    console.error('Graduate group error:', error);
    return NextResponse.json({ error: 'Guruhni bitirishda xatolik' }, { status: 500 });
  }
}
