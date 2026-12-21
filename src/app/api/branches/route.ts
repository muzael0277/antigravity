import { archiveThenDelete } from '@/lib/archive-service';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { limitBlock } from '@/lib/plan-service';

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  const branches = await prisma.branch.findMany({
    where: { centerId: user.centerId },
    orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }],
    include: {
      _count: {
        select: { users: true, groups: true, rooms: true },
      },
    },
  });

  return NextResponse.json({ branches });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!(await can(user, 'branches', 'create'))) {
      return NextResponse.json(
        { error: "Sizda filial qo'shish huquqi yo'q" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const name = String(body.name || '').trim();
    const address = body.address ? String(body.address).trim() : null;
    const phone = body.phone ? String(body.phone).trim() : null;

    if (!name || name.length < 2) {
      return NextResponse.json(
        { error: 'Filial nomini kiriting' },
        { status: 400 }
      );
    }

    const sameBranch = await prisma.branch.findFirst({
      where: { centerId: user.centerId, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (sameBranch) {
      return NextResponse.json({ error: `"${name}" nomli filial allaqachon mavjud` }, { status: 409 });
    }

    const blocked = await limitBlock(user.centerId, 'branches');
    if (blocked) return NextResponse.json({ error: blocked, planLimit: true }, { status: 402 });

    const branch = await prisma.branch.create({
      data: {
        centerId: user.centerId,
        name,
        address,
        phone,
        isMain: false,
      },
      include: {
        _count: {
          select: { users: true, groups: true, rooms: true },
        },
      },
    });

    audit(user, {
      section: 'branches',
      action: 'CREATE',
      entityType: 'Branch',
      entityId: branch.id,
      summary: `Filial qo'shildi: ${branch.name}`,
      after: { name: branch.name, address: branch.address, phone: branch.phone },
    });
    return NextResponse.json({ branch }, { status: 201 });
  } catch (error) {
    console.error('Create branch error:', error);
    return NextResponse.json(
      { error: 'Filial yaratishda xatolik yuz berdi' },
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
    if (!(await can(user, 'branches', 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();
    const id = String(body.id || '');
    const name = String(body.name || '').trim();
    if (!name || name.length < 2) {
      return NextResponse.json({ error: 'Filial nomini kiriting' }, { status: 400 });
    }

    const sameBranch = await prisma.branch.findFirst({
      where: {
        centerId: user.centerId,
        id: { not: id },
        name: { equals: name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (sameBranch) {
      return NextResponse.json({ error: `"${name}" nomli filial allaqachon mavjud` }, { status: 409 });
    }

    const old = await prisma.branch.findFirst({
      where: { id, centerId: user.centerId },
      select: { name: true, address: true, phone: true },
    });
    const newData = {
      name: name.slice(0, 120),
      address: body.address ? String(body.address).trim().slice(0, 300) : null,
      phone: body.phone ? String(body.phone).trim().slice(0, 40) : null,
    };
    const { count } = await prisma.branch.updateMany({
      where: { id, centerId: user.centerId },
      data: newData,
    });
    if (count === 0) {
      return NextResponse.json({ error: 'Filial topilmadi' }, { status: 404 });
    }
    audit(user, {
      section: 'branches',
      action: 'UPDATE',
      entityType: 'Branch',
      entityId: id,
      summary: `Filial o'zgartirildi: ${newData.name}`,
      before: old,
      after: newData,
    });

    const branch = await prisma.branch.findUnique({
      where: { id },
      include: { _count: { select: { users: true, groups: true, rooms: true } } },
    });
    return NextResponse.json({ branch });
  } catch (error) {
    console.error('Update branch error:', error);
    return NextResponse.json({ error: 'Filialni yangilashda xatolik' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'branches', 'archive'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const id = new URL(req.url).searchParams.get('id') || '';
    const branch = await prisma.branch.findFirst({
      where: { id, centerId: user.centerId },
      include: { _count: { select: { groups: true, rooms: true } } },
    });
    if (!branch) {
      return NextResponse.json({ error: 'Filial topilmadi' }, { status: 404 });
    }
    if (branch.isMain) {
      return NextResponse.json({ error: "Asosiy filialni o'chirib bo'lmaydi" }, { status: 400 });
    }
    if (branch._count.groups > 0 || branch._count.rooms > 0) {
      return NextResponse.json(
        { error: "Filialda guruh yoki xonalar bor. Avval ularni o'chiring yoki ko'chiring." },
        { status: 400 }
      );
    }

    await archiveThenDelete(user, user.centerId, 'BRANCH', branch, (tx) => tx.branch.delete({ where: { id: branch.id } }));
    audit(user, {
      section: 'branches',
      action: 'DELETE',
      entityType: 'Branch',
      entityId: branch.id,
      summary: `Filial o'chirildi: ${branch.name}`,
      before: { name: branch.name, address: branch.address, phone: branch.phone },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Delete branch error:', error);
    return NextResponse.json({ error: "Filialni o'chirishda xatolik" }, { status: 500 });
  }
}
