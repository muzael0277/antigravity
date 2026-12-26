/**
 * Eski Excel import standart "123456" parol bilan ochgan hisoblarni topadi.
 *
 *   DATABASE_URL=... node scripts/reset-default-passwords.mjs          # faqat ro'yxat (hech narsa o'zgarmaydi)
 *   DATABASE_URL=... node scripts/reset-default-passwords.mjs --apply  # parolni bekor qiladi va sessiyalarni yopadi
 *
 * --apply dan keyin bu foydalanuvchilar parol bilan kira olmaydi: administrator ularga yangi parol
 * beradi yoki ular Telegram orqali kiradi.
 */
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

const found = [];
let cursor;
for (;;) {
  const users = await prisma.user.findMany({
    where: { passwordHash: { not: null } },
    select: { id: true, centerId: true, role: true, passwordHash: true },
    orderBy: { id: 'asc' },
    take: 500,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  if (users.length === 0) break;
  cursor = users[users.length - 1].id;
  for (const u of users) if (await bcrypt.compare('123456', u.passwordHash)) found.push(u);
}

const byRole = {};
for (const u of found) byRole[u.role] = (byRole[u.role] ?? 0) + 1;
console.log(`"123456" parolli hisoblar: ${found.length}`, byRole);

if (apply && found.length) {
  const r = await prisma.user.updateMany({
    where: { id: { in: found.map((u) => u.id) } },
    data: { passwordHash: null, sessionVersion: { increment: 1 } },
  });
  console.log(`Parol bekor qilindi: ${r.count}`);
} else if (found.length) {
  console.log("O'zgartirish uchun --apply qo'shing.");
}
await prisma.$disconnect();
