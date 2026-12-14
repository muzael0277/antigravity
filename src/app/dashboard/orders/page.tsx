import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/permissions';
import { canWriteAny } from '@/lib/access-core';
import OrdersManager from '@/components/OrdersManager';

export default async function OrdersPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!(await can(user, 'orders', 'view'))) redirect('/dashboard');

  return <OrdersManager canManage={canWriteAny((await getAccess(user)).matrix, 'orders')} />;
}
