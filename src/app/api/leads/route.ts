import { NextRequest, NextResponse } from 'next/server';
import { LeadSource, LeadStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  if (!hasPermission(user.role, 'leads:view')) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const leads = await prisma.lead.findMany({
    where: { centerId: user.centerId },
    orderBy: { createdAt: 'desc' },
    include: {
      branch: { select: { id: true, name: true } },
    },
  });

  return NextResponse.json({ leads });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!hasPermission(user.role, 'leads:manage')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();
    const fullName = String(body.fullName || '').trim();
    const phone = String(body.phone || '').trim();
    const courseName = body.courseName ? String(body.courseName).trim() : null;
    const notes = body.notes ? String(body.notes).trim() : null;
    const source: LeadSource = [
      'INSTAGRAM',
      'TELEGRAM',
      'PHONE',
      'REFERRAL',
      'OTHER',
    ].includes(body.source)
      ? body.source
      : 'INSTAGRAM';

    if (!fullName || !phone) {
      return NextResponse.json(
        { error: 'Mijoz ismi va telefon raqamini kiriting' },
        { status: 400 }
      );
    }

    const lead = await prisma.lead.create({
      data: {
        centerId: user.centerId,
        branchId: user.branchId,
        fullName,
        phone,
        courseName,
        source,
        status: 'NEW',
        notes,
      },
      include: {
        branch: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ lead }, { status: 201 });
  } catch (error) {
    console.error('Create lead error:', error);
    return NextResponse.json(
      { error: "Lid qo'shishda xatolik yuz berdi" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!hasPermission(user.role, 'leads:manage')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();
    const id = String(body.id || '');
    const status = body.status as LeadStatus;

    if (
      !id ||
      !['NEW', 'CONTACTED', 'TRIAL', 'ENROLLED', 'LOST'].includes(status)
    ) {
      return NextResponse.json({ error: "Noto'g'ri ma'lumot" }, { status: 400 });
    }

    await prisma.lead.updateMany({
      where: { id, centerId: user.centerId },
      data: { status },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Update lead error:', error);
    return NextResponse.json(
      { error: 'Lid bosqichini yangilashda xatolik' },
      { status: 500 }
    );
  }
}
