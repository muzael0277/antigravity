import { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';

/**
 * Multi-tenant himoyasi: so'rovda kelgan ID'lar aynan shu markazga
 * (center_id) tegishli ekanini tekshiradi. Aks holda boshqa markaz
 * ma'lumotlariga ulanib qolish xavfi bo'ladi.
 */

export async function branchInCenter(branchId: string | null | undefined, centerId: string) {
  if (!branchId) return false;
  const b = await prisma.branch.findFirst({ where: { id: branchId, centerId }, select: { id: true } });
  return !!b;
}

export async function courseInCenter(courseId: string, centerId: string) {
  const c = await prisma.course.findFirst({ where: { id: courseId, centerId }, select: { id: true } });
  return !!c;
}

export async function roomInCenter(roomId: string, centerId: string) {
  const r = await prisma.room.findFirst({ where: { id: roomId, centerId }, select: { id: true } });
  return !!r;
}

export async function userInCenter(userId: string, centerId: string, role?: Role) {
  const u = await prisma.user.findFirst({
    where: { id: userId, centerId, ...(role ? { role } : {}) },
    select: { id: true },
  });
  return !!u;
}
