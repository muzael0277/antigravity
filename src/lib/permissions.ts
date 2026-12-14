import { cache } from 'react';
import { NextResponse } from 'next/server';
import { prisma } from './prisma';
import {
  type Action,
  type Matrix,
  type Permission,
  type RoleName,
  type Section,
  allows,
  canHaveCustomRole,
  defaultMatrix,
  fullMatrix,
  legacyHasPermission,
  manageableRoles,
  resolveBuiltinMatrix,
  sanitizeMatrix,
} from './access-core';

/**
 * Yagona huquq tekshiruvi (serverda).
 *
 * Markazning rollar matritsasini o'qiydi (bir so'rov ichida keshlanadi), bo'lmasa
 * standart matritsaga qaytadi (`access-core.ts`, eski jadvalni aynan takrorlaydi).
 *  - ADMIN: har doim to'liq (o'zgartirib bo'lmaydi, o'zini qulflay olmaydi).
 *  - STUDENT / PARENT: portal rollari, standart (o'zgarmaydi).
 *  - Boshqa xodimlar: biriktirilgan faol maxsus rol → uning matritsasi;
 *    aks holda markaz saqlagan o'rnatilgan rol matritsasi; aks holda standart.
 *
 * Matritsa faqat bo'limga kirishni beradi yoki yopadi. Doiraviy qoidalar
 * (markaz, o'qituvchi faqat o'z guruhi va h.k.) route'larda o'zgarmay qoladi.
 */

export type { Action, Matrix, Permission, Section };

export interface AccessUser {
  id: string;
  role: string;
  centerId: string | null;
}

export interface Access {
  role: string;
  matrix: Matrix;
  /** ADMIN: o'zgartirib bo'lmaydigan to'liq huquq */
  locked: boolean;
  customRole: { id: string; name: string } | null;
  can(section: Section, action: Action): boolean;
}

function makeAccess(role: string, matrix: Matrix, customRole: Access['customRole'] = null): Access {
  return {
    role,
    matrix,
    locked: role === 'ADMIN',
    customRole,
    can: (section, action) => allows(matrix, section, action),
  };
}

const loadAccess = cache(async (userId: string, role: string, centerId: string | null): Promise<Access> => {
  if (role === 'ADMIN') return makeAccess(role, fullMatrix());
  if (!centerId || !canHaveCustomRole(role)) return makeAccess(role, defaultMatrix(role));

  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      centerId: true,
      customRole: { select: { id: true, name: true, centerId: true, archivedAt: true, permissions: true } },
      center: {
        select: { rolePermissions: { where: { role: role as RoleName }, select: { permissions: true } } },
      },
    },
  });
  if (!row || row.centerId !== centerId) return makeAccess(role, defaultMatrix(role));

  const custom = row.customRole;
  if (custom && !custom.archivedAt && custom.centerId === centerId) {
    return makeAccess(role, sanitizeMatrix(custom.permissions), { id: custom.id, name: custom.name });
  }
  const stored = row.center?.rolePermissions[0]?.permissions;
  return makeAccess(role, stored ? resolveBuiltinMatrix(role, stored) : defaultMatrix(role));
});

// Route handler'larda React `cache` so'rov doirasida ishlamasligi mumkin: bir xil
// foydalanuvchi obyekti uchun natija shu obyektga bog'lab saqlanadi (so'rov tugagach yo'qoladi).
const memo = new WeakMap<object, Promise<Access>>();

export function getAccess(user: AccessUser): Promise<Access> {
  let p = memo.get(user);
  if (!p) {
    p = loadAccess(user.id, user.role, user.centerId);
    memo.set(user, p);
  }
  return p;
}

export async function can(user: AccessUser, section: Section, action: Action): Promise<boolean> {
  return (await getAccess(user)).can(section, action);
}

/** Huquq bo'lmasa 403 javob, bo'lsa null */
export async function denyUnless(
  user: AccessUser,
  section: Section,
  action: Action,
  message = "Huquq yo'q"
): Promise<NextResponse | null> {
  if (await can(user, section, action)) return null;
  return NextResponse.json({ error: message }, { status: 403 });
}

/** Foydalanuvchi qo'sha/o'zgartira oladigan rollar (ierarxiya ∩ matritsa) */
export async function rolesUserCanManage(user: AccessUser, action: Action): Promise<RoleName[]> {
  return manageableRoles(user.role, (await getAccess(user)).matrix, action);
}

/**
 * Eski (matritsasiz) tekshiruv: faqat portal huquqlari (`student:portal`, `parent:portal`)
 * uchun. Bo'lim huquqlari uchun `can()` ishlating.
 */
export function hasPermission(role: string, permission: Permission): boolean {
  return legacyHasPermission(role, permission);
}
