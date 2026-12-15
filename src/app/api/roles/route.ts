import { NextRequest, NextResponse } from 'next/server';
import { featureBlock } from '@/lib/plan-service';
import type { Prisma, Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { audit } from '@/lib/audit';
import {
  ACTIONS,
  ACTION_LABELS,
  EDITABLE_ROLES,
  ROLE_LABELS,
  SECTIONS,
  type Matrix,
  type RoleName,
  defaultMatrix,
  matrixChanges,
  resolveBuiltinMatrix,
  sanitizeMatrix,
  toStoredMatrix,
} from '@/lib/access-core';

/**
 * Rollar matritsasi (Sozlamalar → Rollar). Faqat ADMIN (markaz egasi):
 * ADMIN roli o'zgarmaydi va o'zini qulflay olmaydi (har doim to'liq huquq).
 *
 *  GET                          — bo'limlar, o'rnatilgan va maxsus rollar
 *  PUT    { role, matrix }      — o'rnatilgan xodim rolining matritsasini saqlash
 *  DELETE ?role=MANAGER         — standart holatga qaytarish
 *  POST   { name, baseRole?, matrix? } — maxsus rol yaratish
 *  PATCH  { id, name?, matrix?, archived? } — maxsus rolni o'zgartirish / arxivlash / tiklash
 */

async function requireOwner() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return { error: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) } as const;
  }
  if (user.role !== 'ADMIN') {
    return { error: NextResponse.json({ error: 'Rollarni faqat admin boshqaradi' }, { status: 403 }) } as const;
  }
  return { user: { ...user, centerId: user.centerId } } as const;
}

const isEditable = (r: unknown): r is RoleName =>
  typeof r === 'string' && (EDITABLE_ROLES as string[]).includes(r);

function cleanName(v: unknown): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** Faollik tarixi uchun: faqat o'zgargan bo'limlar */
function matrixAudit(before: Matrix, after: Matrix) {
  return { before: toStoredMatrix(before), after: toStoredMatrix(after) };
}

function changeSummary(before: Matrix, after: Matrix) {
  const { added, removed } = matrixChanges(before, after);
  const parts = [];
  if (added.length) parts.push(`+${added.length} ruxsat`);
  if (removed.length) parts.push(`−${removed.length} ruxsat`);
  return parts.length ? parts.join(', ') : "o'zgarishsiz";
}

export async function GET() {
  const auth = await requireOwner();
  if ('error' in auth) return auth.error;
  const centerId = auth.user.centerId;

  const [stored, customs, counts, customCounts] = await Promise.all([
    prisma.rolePermission.findMany({ where: { centerId }, select: { role: true, permissions: true, updatedAt: true } }),
    prisma.customRole.findMany({
      where: { centerId },
      orderBy: [{ archivedAt: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, baseRole: true, permissions: true, archivedAt: true, createdAt: true },
    }),
    prisma.user.groupBy({ by: ['role'], where: { centerId, isActive: true }, _count: { _all: true } }),
    prisma.user.groupBy({
      by: ['customRoleId'],
      where: { centerId, isActive: true, customRoleId: { not: null } },
      _count: { _all: true },
    }),
  ]);
  const storedBy = new Map(stored.map((s) => [s.role as string, s]));
  const countBy = new Map(counts.map((c) => [c.role as string, c._count._all]));
  const customCountBy = new Map(customCounts.map((c) => [c.customRoleId, c._count._all]));

  return NextResponse.json({
    sections: SECTIONS,
    actions: ACTIONS.map((a) => ({ key: a, label: ACTION_LABELS[a] })),
    admin: { role: 'ADMIN', label: ROLE_LABELS.ADMIN, userCount: countBy.get('ADMIN') ?? 0 },
    builtin: EDITABLE_ROLES.map((role) => {
      const row = storedBy.get(role);
      return {
        role,
        label: ROLE_LABELS[role],
        matrix: row ? resolveBuiltinMatrix(role, row.permissions) : defaultMatrix(role),
        defaultMatrix: defaultMatrix(role),
        customized: !!row,
        updatedAt: row?.updatedAt ?? null,
        userCount: countBy.get(role) ?? 0,
      };
    }),
    custom: customs.map((c) => ({
      id: c.id,
      name: c.name,
      baseRole: c.baseRole,
      matrix: sanitizeMatrix(c.permissions),
      archivedAt: c.archivedAt,
      userCount: customCountBy.get(c.id) ?? 0,
    })),
  });
}

/** O'rnatilgan xodim rolining matritsasi */
export async function PUT(req: NextRequest) {
  const auth = await requireOwner();
  if ('error' in auth) return auth.error;
  const { user } = auth;
  const body = await req.json().catch(() => ({}));
  if (!isEditable(body.role)) {
    return NextResponse.json(
      { error: "Bu rolni o'zgartirib bo'lmaydi (admin, o'quvchi va ota-ona rollari qulflangan)" },
      { status: 400 }
    );
  }
  const role = body.role as RoleName;
  const matrix = sanitizeMatrix(body.matrix);
  const existing = await prisma.rolePermission.findUnique({
    where: { centerId_role: { centerId: user.centerId, role: role as Role } },
    select: { permissions: true },
  });
  const before = existing ? resolveBuiltinMatrix(role, existing.permissions) : defaultMatrix(role);
  const stored = toStoredMatrix(matrix) as unknown as Prisma.InputJsonValue;
  await prisma.rolePermission.upsert({
    where: { centerId_role: { centerId: user.centerId, role: role as Role } },
    create: { centerId: user.centerId, role: role as Role, permissions: stored, updatedById: user.id },
    update: { permissions: stored, updatedById: user.id },
  });
  audit(user, {
    section: 'roles',
    action: 'UPDATE',
    entityType: 'RolePermission',
    entityId: role,
    summary: `Rol huquqlari o'zgartirildi: ${ROLE_LABELS[role]} (${changeSummary(before, matrix)})`,
    ...matrixAudit(before, matrix),
  });
  return NextResponse.json({ ok: true, role, matrix: resolveBuiltinMatrix(role, stored) });
}

/** Standart holatga qaytarish */
export async function DELETE(req: NextRequest) {
  const auth = await requireOwner();
  if ('error' in auth) return auth.error;
  const { user } = auth;
  const role = req.nextUrl.searchParams.get('role');
  if (!isEditable(role)) {
    return NextResponse.json({ error: "Bu rolni o'zgartirib bo'lmaydi" }, { status: 400 });
  }
  const existing = await prisma.rolePermission.findUnique({
    where: { centerId_role: { centerId: user.centerId, role: role as Role } },
    select: { permissions: true },
  });
  if (existing) {
    await prisma.rolePermission.delete({
      where: { centerId_role: { centerId: user.centerId, role: role as Role } },
    });
    const before = resolveBuiltinMatrix(role, existing.permissions);
    const after = defaultMatrix(role);
    audit(user, {
      section: 'roles',
      action: 'RESTORE',
      entityType: 'RolePermission',
      entityId: role,
      summary: `Rol huquqlari standart holatga qaytarildi: ${ROLE_LABELS[role]} (${changeSummary(before, after)})`,
      ...matrixAudit(before, after),
    });
  }
  return NextResponse.json({ ok: true, role, matrix: defaultMatrix(role) });
}

/** Maxsus rol yaratish (namuna: o'rnatilgan rolning joriy matritsasi) */
export async function POST(req: NextRequest) {
  const auth = await requireOwner();
  if ('error' in auth) return auth.error;
  const { user } = auth;
  {
    const blocked = await featureBlock(user.centerId!, 'customRoles');
    if (blocked) return NextResponse.json({ error: blocked, planLimit: true }, { status: 402 });
  }
  const body = await req.json().catch(() => ({}));
  const name = cleanName(body.name);
  if (name.length < 2) return NextResponse.json({ error: 'Rol nomini kiriting' }, { status: 400 });
  const baseRole = isEditable(body.baseRole) ? (body.baseRole as RoleName) : null;

  const [count, clash] = await Promise.all([
    prisma.customRole.count({ where: { centerId: user.centerId } }),
    prisma.customRole.findFirst({
      where: { centerId: user.centerId, archivedAt: null, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    }),
  ]);
  if (count >= 50) return NextResponse.json({ error: "Maxsus rollar soni 50 tadan oshmasin" }, { status: 400 });
  if (clash) return NextResponse.json({ error: 'Bu nomdagi rol mavjud' }, { status: 409 });

  let matrix: Matrix;
  if (body.matrix !== undefined) {
    matrix = sanitizeMatrix(body.matrix);
  } else if (baseRole) {
    const stored = await prisma.rolePermission.findUnique({
      where: { centerId_role: { centerId: user.centerId, role: baseRole as Role } },
      select: { permissions: true },
    });
    matrix = stored ? resolveBuiltinMatrix(baseRole, stored.permissions) : defaultMatrix(baseRole);
  } else {
    matrix = {};
  }
  const created = await prisma.customRole.create({
    data: {
      centerId: user.centerId,
      name,
      baseRole: baseRole as Role | null,
      permissions: toStoredMatrix(matrix) as unknown as Prisma.InputJsonValue,
      createdById: user.id,
    },
    select: { id: true, name: true, baseRole: true, archivedAt: true },
  });
  audit(user, {
    section: 'roles',
    action: 'CREATE',
    entityType: 'CustomRole',
    entityId: created.id,
    summary: `Maxsus rol yaratildi: ${name}${baseRole ? ` (namuna: ${ROLE_LABELS[baseRole]})` : ''}`,
    after: { name, baseRole, ...toStoredMatrix(matrix) },
  });
  return NextResponse.json({ role: { ...created, matrix: sanitizeMatrix(matrix), userCount: 0 } }, { status: 201 });
}

/** Maxsus rolni o'zgartirish: nom, matritsa, arxivlash (archived: true) yoki tiklash (false) */
export async function PATCH(req: NextRequest) {
  const auth = await requireOwner();
  if ('error' in auth) return auth.error;
  const { user } = auth;
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || '');
  const current = await prisma.customRole.findFirst({
    where: { id, centerId: user.centerId },
    select: { id: true, name: true, permissions: true, archivedAt: true },
  });
  if (!current) return NextResponse.json({ error: 'Rol topilmadi' }, { status: 404 });

  const data: { name?: string; permissions?: Prisma.InputJsonValue; archivedAt?: Date | null } = {};
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (name.length < 2) return NextResponse.json({ error: 'Rol nomini kiriting' }, { status: 400 });
    if (name !== current.name) {
      const clash = await prisma.customRole.findFirst({
        where: { centerId: user.centerId, archivedAt: null, id: { not: id }, name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      });
      if (clash) return NextResponse.json({ error: 'Bu nomdagi rol mavjud' }, { status: 409 });
      data.name = name;
    }
  }
  const beforeMatrix = sanitizeMatrix(current.permissions);
  let afterMatrix = beforeMatrix;
  if (body.matrix !== undefined) {
    if (current.archivedAt) {
      return NextResponse.json({ error: "Arxivdagi rolni tahrirlab bo'lmaydi. Avval tiklang" }, { status: 400 });
    }
    afterMatrix = sanitizeMatrix(body.matrix);
    data.permissions = toStoredMatrix(afterMatrix) as unknown as Prisma.InputJsonValue;
  }
  let archiveAction: 'ARCHIVE' | 'RESTORE' | null = null;
  if (typeof body.archived === 'boolean' && body.archived !== !!current.archivedAt) {
    data.archivedAt = body.archived ? new Date() : null;
    archiveAction = body.archived ? 'ARCHIVE' : 'RESTORE';
  }
  if (Object.keys(data).length === 0) return NextResponse.json({ ok: true });

  const updated = await prisma.customRole.update({
    where: { id },
    data,
    select: { id: true, name: true, baseRole: true, archivedAt: true, permissions: true },
  });
  audit(user, {
    section: 'roles',
    action: archiveAction ?? 'UPDATE',
    entityType: 'CustomRole',
    entityId: id,
    summary:
      archiveAction === 'ARCHIVE'
        ? `Maxsus rol arxivlandi: ${updated.name} (xodimlar asosiy rol huquqlariga qaytdi)`
        : archiveAction === 'RESTORE'
          ? `Maxsus rol tiklandi: ${updated.name}`
          : data.name && data.permissions === undefined
            ? `Maxsus rol nomi o'zgartirildi: ${current.name} → ${updated.name}`
            : `Maxsus rol o'zgartirildi: ${updated.name} (${changeSummary(beforeMatrix, afterMatrix)})`,
    before: { name: current.name, archivedAt: current.archivedAt, ...toStoredMatrix(beforeMatrix) },
    after: { name: updated.name, archivedAt: updated.archivedAt, ...toStoredMatrix(afterMatrix) },
  });
  return NextResponse.json({
    role: { ...updated, permissions: undefined, matrix: sanitizeMatrix(updated.permissions) },
  });
}
