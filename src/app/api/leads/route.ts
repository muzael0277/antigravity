import { NextRequest, NextResponse } from 'next/server';
import { LeadSource, LeadStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';

const LEAD_STATUSES = ['NEW', 'CONTACTED', 'TRIAL', 'ENROLLED', 'LOST'];
const LEAD_SOURCES = ['INSTAGRAM', 'TELEGRAM', 'PHONE', 'REFERRAL', 'OTHER'];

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
    if (!id) {
      return NextResponse.json({ error: "Noto'g'ri ma'lumot" }, { status: 400 });
    }

    const data: {
      status?: LeadStatus;
      fullName?: string;
      phone?: string;
      courseName?: string | null;
      notes?: string | null;
      source?: LeadSource;
    } = {};

    if (body.status !== undefined) {
      if (!LEAD_STATUSES.includes(body.status)) {
        return NextResponse.json({ error: "Noto'g'ri bosqich" }, { status: 400 });
      }
      data.status = body.status as LeadStatus;
    }
    if (body.fullName !== undefined) {
      const fullName = String(body.fullName).trim();
      if (!fullName) return NextResponse.json({ error: 'Mijoz ismini kiriting' }, { status: 400 });
      data.fullName = fullName.slice(0, 120);
    }
    if (body.phone !== undefined) {
      const phone = String(body.phone).trim();
      if (!phone) return NextResponse.json({ error: 'Telefon raqamini kiriting' }, { status: 400 });
      data.phone = phone.slice(0, 40);
    }
    if (body.courseName !== undefined) {
      data.courseName = body.courseName ? String(body.courseName).trim().slice(0, 120) : null;
    }
    if (body.notes !== undefined) {
      data.notes = body.notes ? String(body.notes).trim().slice(0, 2000) : null;
    }
    if (body.source !== undefined && LEAD_SOURCES.includes(body.source)) {
      data.source = body.source as LeadSource;
    }

    const { count } = await prisma.lead.updateMany({
      where: { id, centerId: user.centerId },
      data,
    });
    if (count === 0) {
      return NextResponse.json({ error: 'Lid topilmadi' }, { status: 404 });
    }

    const lead = await prisma.lead.findUnique({
      where: { id },
      include: { branch: { select: { id: true, name: true } } },
    });
    return NextResponse.json({ ok: true, lead });
  } catch (error) {
    console.error('Update lead error:', error);
    return NextResponse.json(
      { error: 'Lid bosqichini yangilashda xatolik' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!hasPermission(user.role, 'leads:manage')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const id = new URL(req.url).searchParams.get('id') || '';
    const { count } = await prisma.lead.deleteMany({ where: { id, centerId: user.centerId } });
    if (count === 0) {
      return NextResponse.json({ error: 'Lid topilmadi' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Delete lead error:', error);
    return NextResponse.json({ error: "Lidni o'chirishda xatolik" }, { status: 500 });
  }
}
