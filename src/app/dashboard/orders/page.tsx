import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import OrdersManager from '@/components/OrdersManager';

export default async function OrdersPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!hasPermission(user.role, 'orders:view')) redirect('/dashboard');

  return <OrdersManager canManage={hasPermission(user.role, 'orders:manage')} />;
}
