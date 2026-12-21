import { NextResponse } from 'next/server';
import { requireApiAdmin } from '@/lib/auth';
import { ATTENDANCE_STATUSES, type AttendanceStatus } from '@/lib/constants';
import { getTodayDateString } from '@/lib/datetime';
import { getAppTimezone } from '@/lib/env';
import { listActiveUsersSummary, listAttendanceByDateSummary } from '@/lib/store';
import type { DailySummary } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const auth = await requireApiAdmin();
  if (!auth.ok) return auth.response;

  try {
    const today = getTodayDateString();
    const [activeUsers, todayRecords] = await Promise.all([
      listActiveUsersSummary(),
      listAttendanceByDateSummary(today),
    ]);

    const counts: Record<AttendanceStatus, number> = {
      Present: 0,
      'Half-Day': 0,
      WFH: 0,
      'On Leave': 0,
    };

    const markedUserIds = new Set<string>();
    for (const rec of todayRecords) {
      markedUserIds.add(rec.userId);
      if ((ATTENDANCE_STATUSES as readonly string[]).includes(rec.status)) {
        counts[rec.status] += 1;
      }
    }

    const notMarkedUsers = activeUsers.filter((u) => !markedUserIds.has(u.userId));

    const summary: DailySummary = {
      date: today,
      timezone: getAppTimezone(),
      totalActiveUsers: activeUsers.length,
      markedCount: todayRecords.length,
      notMarkedCount: notMarkedUsers.length,
      counts,
      notMarkedUsers,
    };

    return NextResponse.json({ summary });
  } catch (err) {
    console.error('GET /api/admin/summary error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load daily summary.' }, { status: 500 });
  }
}
