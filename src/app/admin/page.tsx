import { redirect } from 'next/navigation';
import { AdminDashboard } from '@/components/AdminDashboard';
import { AppHeader } from '@/components/AppHeader';
import { getCurrentUser } from '@/lib/auth';
import { getNowDateParts } from '@/lib/datetime';
import { getAppTimezone } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/login');
  }
  if (user.role !== 'admin') {
    redirect('/dashboard');
  }

  const { date, month } = getNowDateParts();
  return (
    <div className="min-h-screen bg-app-bg">
      <AppHeader user={user} />
      <AdminDashboard
        currentAdmin={user}
        initialMonth={month}
        initialToday={date}
        initialTimezone={getAppTimezone()}
      />
    </div>
  );
}
