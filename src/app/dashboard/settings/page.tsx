import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { platformBot } from '@/lib/telegram';
import SettingsManager from '@/components/SettingsManager';

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');

  const center = await prisma.center.findUnique({
    where: { id: user.centerId },
    select: { name: true, phone: true, address: true, telegramBotUsername: true },
  });
  // Foydalanuvchi markaz botiga ulanadi; markaz boti bo'lmasa — platforma botiga
  const botUsername = center?.telegramBotUsername || platformBot()?.username || null;

  return (
    <SettingsManager
      user={{
        fullName: user.fullName,
        phone: user.phone,
        email: user.email,
        role: user.role,
        telegramId: user.telegramId,
      }}
      botUsername={botUsername}
      center={
        user.role === 'ADMIN' && center
          ? { name: center.name, phone: center.phone, address: center.address }
          : null
      }
    />
  );
}
