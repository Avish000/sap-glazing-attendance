import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { sendNotification, setVapidDetails } from 'web-push';
import { getNowDateParts, isSundayDate } from '@/lib/datetime';
import { getCronSecret, getVapidConfig } from '@/lib/env';
import {
  listAllPushSubscriptions,
  listAllUsers,
  listAttendanceByDateSummary,
  removePushSubscription,
} from '@/lib/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function isAuthorized(req: NextRequest): boolean {
  const secret = getCronSecret();
  if (!secret) return false;
  const header = req.headers.get('authorization') || '';
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function runReminder(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const vapid = getVapidConfig();
  if (!vapid) {
    return NextResponse.json(
      { error: 'VAPID keys are not configured.' },
      { status: 503 }
    );
  }

  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  try {
    const { date: today } = getNowDateParts();
    if (isSundayDate(today)) {
      return NextResponse.json({
        ok: true,
        date: today,
        skippedHoliday: 'Sunday',
        sent: 0,
        skipped: 0,
        removed: 0,
        failed: 0,
      });
    }
    const [users, markedRows, subscriptions] = await Promise.all([
      listAllUsers(),
      listAttendanceByDateSummary(today),
      listAllPushSubscriptions(),
    ]);

    const activeUserIds = new Set(
      users.filter((u) => u.isActive).map((u) => u.userId)
    );
    const markedUserIds = new Set(markedRows.map((r) => r.userId));

    const payload = JSON.stringify({
      title: 'SAP GLAZING',
      body: '10:30 AM ho gaya! Please check in karo ya On Leave mark karo.',
      url: '/checkin',
      tag: `sap-daily-reminder-${today}`,
    });

    let sent = 0;
    let skipped = 0;
    let removed = 0;
    let failed = 0;

    for (const sub of subscriptions) {
      if (!activeUserIds.has(sub.userId) || markedUserIds.has(sub.userId)) {
        skipped += 1;
        continue;
      }

      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          payload,
          { TTL: 3600 }
        );
        sent += 1;
      } catch (err) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          await removePushSubscription(sub.endpoint);
          removed += 1;
        } else {
          failed += 1;
          console.error('Web Push send failed:', statusCode, err instanceof Error ? err.message : err);
        }
      }
    }

    return NextResponse.json({
      ok: true,
      date: today,
      sent,
      skipped,
      removed,
      failed,
    });
  } catch (err) {
    console.error(
      'Cron checkin-reminder error:',
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: 'Failed to send reminders.' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return runReminder(req);
}

export async function POST(req: NextRequest) {
  return runReminder(req);
}
