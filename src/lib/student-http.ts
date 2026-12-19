/**
 * `/api/students/...` marshrutlari uchun umumiy tekshiruvlar: kirgan foydalanuvchi, markaz (tenant),
 * bo'lim huquqi va o'quvchining shu markazga tegishliligi. O'quvchi ID'si doim `centerId` bilan
 * birga qidiriladi: boshqa markaz o'quvchisiga murojaat "topilmadi" (404) bo'ladi.
 */
import { NextResponse } from 'next/server';
import type { StudentStatus } from '@prisma/client';
import { getCurrentUser } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { getAccess, rolesUserCanManage, type Access } from '@/lib/permissions';
import type { Action, Section } from '@/lib/access-core';
import { prisma } from '@/lib/prisma';

type SessionUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

export type Need = ReadonlyArray<readonly [Section, Action]>;

export const fail = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, ...extra }, { status });

export interface AuthCtx {
  user: SessionUser;
  centerId: string;
  access: Access;
}

export interface StudentCtx extends AuthCtx {
  student: {
    id: string;
    fullName: string;
    phone: string | null;
    branchId: string | null;
    studentStatus: StudentStatus;
    isActive: boolean;
    studentCode: string | null;
    photoPath: string | null;
  };
}

/** Kirgan va kamida bitta kerakli huquqqa ega foydalanuvchi (`need` dagi har qaysi biri yetarli) */
export async function requireAuth(need: Need): Promise<{ ctx: AuthCtx } | { res: NextResponse }> {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return { res: fail('Ruxsat berilmadi', 401) };
  const access = await getAccess(user);
  if (!need.some(([section, action]) => access.can(section, action))) {
    return { res: fail("Bu amal uchun huquqingiz yo'q", 403) };
  }
  return { ctx: { user, centerId: user.centerId, access } };
}

/** Yuqoridagiga qo'shimcha: o'quvchi shu markazda bor va roli STUDENT */
export async function requireStudent(
  params: Promise<{ id: string }>,
  need: Need
): Promise<{ ctx: StudentCtx } | { res: NextResponse }> {
  const auth = await requireAuth(need);
  if ('res' in auth) return auth;
  const { id } = await params;
  const student = await prisma.user.findFirst({
    where: { id, centerId: auth.ctx.centerId, role: 'STUDENT' },
    select: {
      id: true,
      fullName: true,
      phone: true,
      branchId: true,
      studentStatus: true,
      isActive: true,
      studentCode: true,
      photoPath: true,
    },
  });
  if (!student) return { res: fail("O'quvchi topilmadi", 404) };
  return { ctx: { ...auth.ctx, student } };
}

/**
 * O'zgartirish amali uchun: matritsadagi bo'lim huquqi ustiga rol ierarxiyasi ham tekshiriladi
 * (mavjud `/api/users` bilan bir xil qoida): foydalanuvchi o'quvchini boshqara oladigan bo'lishi kerak.
 */
export async function requireManage(user: SessionUser, action: Action): Promise<NextResponse | null> {
  const roles = await rolesUserCanManage(user, action);
  return roles.includes('STUDENT') ? null : fail("O'quvchini o'zgartirish huquqingiz yo'q", 403);
}

/** So'rov tanasi (JSON obyekt) yoki null */
export async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  const body = await req.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export const serverError = (where: string, err: unknown) => {
  console.error(`${where} error:`, err);
  return fail('Serverda xatolik yuz berdi', 500);
};

/**
 * Profilga tegishli kichik amallar (kontakt, izoh, hujjat, surat, kirish kartasi, filial) jurnalga
 * `Student` yozuvi ostida yoziladi: "Faoliyat tarixi" shu yozuvlarni ko'rsatadi. Maxfiy qiymatlar
 * (parol, telefon, izoh matni) `details` ga qo'yilmaydi.
 */
export function auditStudentEvent(
  user: SessionUser,
  studentId: string,
  summary: string,
  details: Record<string, unknown> = {}
) {
  audit(user, {
    section: 'students',
    action: 'UPDATE',
    entityType: 'Student',
    entityId: studentId,
    summary,
    after: { ...details, at: new Date().toISOString() },
  });
}

/** `students view` yoki `finance view`: o'quvchi profilini ko'rish uchun yetarli */
export const VIEW_PROFILE: Need = [
  ['students', 'view'],
  ['finance', 'view'],
];
