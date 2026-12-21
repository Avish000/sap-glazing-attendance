import { redirect } from 'next/navigation';
import { AppHeader } from '@/components/AppHeader';
import { CheckInOutView } from '@/components/CheckInOutView';
import { toAttendanceDTO } from '@/lib/attendance';
import { getCurrentUser } from '@/lib/auth';
import { getNowDateParts } from '@/lib/datetime';
import { getAppTimezone } from '@/lib/env';
import { findAttendanceByUserDate } from '@/lib/store';

export const dynamic = 'force-dynamic';

export default async function CheckInPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/login');
  }

  const { date } = getNowDateParts();
  const existing = await findAttendanceByUserDate(user.userId, date);

  return (
    <div className="flex min-h-screen flex-col bg-app-bg">
      <AppHeader user={user} />
      <CheckInOutView
        initialToday={date}
        initialTimezone={getAppTimezone()}
        initialRecord={existing ? toAttendanceDTO(existing) : null}
      />
    </div>
  );
}
