import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { centerInitials, pickStudentCode } from '@/lib/student-code-core';

/** Markazning ID prefiksi: birinchi marta nomdan olinadi va saqlanadi (keyin o'zgarmaydi) */
export async function centerCodePrefix(centerId: string): Promise<string> {
  const center = await prisma.center.findUnique({
    where: { id: centerId },
    select: { name: true, studentCodePrefix: true },
  });
  if (!center) return centerInitials('');
  if (center.studentCodePrefix) return center.studentCodePrefix;
  const prefix = centerInitials(center.name);
  await prisma.center.updateMany({
    where: { id: centerId, studentCodePrefix: null },
    data: { studentCodePrefix: prefix },
  });
  const again = await prisma.center.findUnique({
    where: { id: centerId },
    select: { studentCodePrefix: true },
  });
  return again?.studentCodePrefix || prefix;
}

async function usedCodes(centerId: string): Promise<Set<string>> {
  const [reg, users] = await Promise.all([
    prisma.studentCodeRegistry.findMany({ where: { centerId }, select: { code: true } }),
    prisma.user.findMany({
      where: { centerId, studentCode: { not: null } },
      select: { studentCode: true },
    }),
  ]);
  return new Set([...reg.map((r) => r.code), ...users.map((u) => u.studentCode as string)]);
}

function isUniqueError(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

/**
 * ID'si yo'q o'quvchilarga ID beradi (`userIds` berilsa, faqat ularga).
 * ID avval reestrda band qilinadi (markaz+ID birlamchi kalit): bir vaqtda ikki so'rov
 * bir xil ID tanlasa, ikkinchisi xato oladi va boshqa ID tanlaydi.
 * Qaytaradi: nechta o'quvchiga ID berildi.
 */
export async function ensureStudentCodes(centerId: string, userIds?: string[]): Promise<number> {
  const missing = await prisma.user.findMany({
    where: {
      centerId,
      role: 'STUDENT',
      studentCode: null,
      ...(userIds ? { id: { in: userIds } } : {}),
    },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!missing.length) return 0;

  const prefix = await centerCodePrefix(centerId);
  const used = await usedCodes(centerId);
  let assigned = 0;
  for (const { id } of missing) {
    // Oldin band qilingan, lekin users'ga yozilmay qolgan ID bo'lsa, o'shani ishlatamiz
    const reserved = await prisma.studentCodeRegistry.findUnique({ where: { userId: id } });
    let code = reserved?.code ?? null;
    for (let attempt = 0; !code && attempt < 8; attempt++) {
      const candidate = pickStudentCode(prefix, used);
      used.add(candidate);
      try {
        await prisma.studentCodeRegistry.create({ data: { centerId, code: candidate, userId: id } });
        code = candidate;
      } catch (e) {
        if (!isUniqueError(e)) throw e;
        // ID boshqa so'rov tomonidan olingan yoki bu o'quvchiga parallel ravishda berilgan
        const mine = await prisma.studentCodeRegistry.findUnique({ where: { userId: id } });
        if (mine) code = mine.code;
      }
    }
    if (!code) continue;
    const res = await prisma.user.updateMany({
      where: { id, centerId, studentCode: null },
      data: { studentCode: code },
    });
    if (res.count) assigned++;
  }
  return assigned;
}

/** Xatoga chidamli variant: ID berilmasa ham asosiy amal (o'quvchi qo'shish va h.k.) buzilmasin */
export async function ensureStudentCodesSafe(centerId: string, userIds?: string[]) {
  try {
    return await ensureStudentCodes(centerId, userIds);
  } catch (e) {
    console.error('Student code error:', e);
    return 0;
  }
}
