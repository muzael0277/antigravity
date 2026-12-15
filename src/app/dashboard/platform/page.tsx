import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { isPlatformAdmin } from '@/lib/platform-auth';
import PlatformManager from '@/components/PlatformManager';

/** Platforma egasi sahifasi (PLATFORM_ADMINS) */
export default async function PlatformPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!(await isPlatformAdmin(user))) redirect('/dashboard');
  return <PlatformManager />;
}
