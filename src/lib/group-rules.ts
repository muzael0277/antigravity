import { prisma } from '@/lib/prisma';
import { schedulesOverlap } from '@/lib/schedule';

/**
 * Guruh uchun takrorlanish va jadval to'qnashuvini tekshiradi.
 * Xato matnini qaytaradi yoki null (hammasi joyida).
 */
export async function checkGroupRules(params: {
  centerId: string;
  excludeId?: string;
  name: string;
  teacherId: string;
  roomId: string | null;
  daysOfWeek: string;
  startTime: string;
  endTime: string;
}): Promise<string | null> {
  const { centerId, excludeId, name } = params;

  const sameName = await prisma.group.findFirst({
    where: {
      centerId,
      name: { equals: name.trim(), mode: 'insensitive' },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
  if (sameName) return `"${name}" nomli guruh allaqachon mavjud`;

  const others = await prisma.group.findMany({
    where: {
      centerId,
      isActive: true,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: [
        { teacherId: params.teacherId },
        ...(params.roomId ? [{ roomId: params.roomId }] : []),
      ],
    },
    select: {
      name: true,
      teacherId: true,
      roomId: true,
      daysOfWeek: true,
      startTime: true,
      endTime: true,
    },
  });

  for (const g of others) {
    if (!schedulesOverlap(g, params)) continue;
    if (g.teacherId === params.teacherId) {
      return `O'qituvchi shu vaqtda "${g.name}" guruhida dars o'tadi (${g.daysOfWeek}, ${g.startTime}-${g.endTime})`;
    }
    if (params.roomId && g.roomId === params.roomId) {
      return `Xona shu vaqtda "${g.name}" guruhi bilan band (${g.daysOfWeek}, ${g.startTime}-${g.endTime})`;
    }
  }
  return null;
}
