import { redirect } from 'next/navigation';
import { AppHeader } from '@/components/AppHeader';
import { UserDashboard } from '@/components/UserDashboard';
import { getCurrentUser } from '@/lib/auth';
import { getNowDateParts } from '@/lib/datetime';
import { getAppTimezone } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/login');
  }

  const { date, month } = getNowDateParts();
  return (
    <div className="min-h-screen md:h-screen md:flex md:flex-col md:overflow-hidden bg-app-bg">
      <AppHeader user={user} />
      <UserDashboard
        user={user}
        initialMonth={month}
        initialToday={date}
        initialTimezone={getAppTimezone()}
      />
    </div>
  );
}
