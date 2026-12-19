import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { can, getAccess } from '@/lib/permissions';
import { canWriteAny } from '@/lib/access-core';
import { todayYmd } from '@/lib/billing-service';
import ScheduleCalendar from '@/components/groups/ScheduleCalendar';

export default async function SchedulePage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) redirect('/login');
  if (!(await can(user, 'groups', 'view'))) redirect('/dashboard');

  return (
    <ScheduleCalendar
      canManage={canWriteAny((await getAccess(user)).matrix, 'groups')}
      initialDate={todayYmd()}
    />
  );
}
