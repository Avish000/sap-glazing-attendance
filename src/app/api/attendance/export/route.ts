import { NextRequest, NextResponse } from 'next/server';
import {
  buildAttendanceHtmlReport,
  buildWeeklySummaryData,
  toAttendanceDTO,
  type ExportSection,
} from '@/lib/attendance';
import { buildAttendanceExcelBuffer } from '@/lib/excel';
import { buildAttendancePdfBuffer } from '@/lib/pdf';
import { requireApiAuth } from '@/lib/auth';
import {
  ATTENDANCE_LOCATIONS,
  ATTENDANCE_STATUSES,
  type AttendanceLocation,
  type AttendanceStatus,
} from '@/lib/constants';
import {
  getCurrentMonthString,
  getMonthDatePrefix,
  isValidCalendarDate,
  isValidMonthString,
} from '@/lib/datetime';
import { getAppTimezone } from '@/lib/env';
import { hasUnsafeQueryParams } from '@/lib/security';
import {
  listAllUsers,
  listAttendanceRecords,
  type AttendanceQuery,
} from '@/lib/store';
import { userIdParamSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  if (hasUnsafeQueryParams(sp)) {
    return NextResponse.json({ error: 'Invalid query parameters.' }, { status: 400 });
  }

  const format = sp.get('format')?.trim().toLowerCase() || 'pdf';
  if (format !== 'pdf' && format !== 'xlsx' && format !== 'json' && format !== 'html') {
    return NextResponse.json(
      { error: 'Format must be pdf, xlsx, html, or json.' },
      { status: 400 }
    );
  }

  const rawView = sp.get('view')?.trim().toLowerCase() || 'monthly';
  const view = rawView === 'daily' ? 'monthly' : rawView;
  if (view !== 'weekly' && view !== 'monthly' && view !== 'all') {
    return NextResponse.json(
      { error: 'View must be weekly, monthly, or all.' },
      { status: 400 }
    );
  }

  const rawSection = sp.get('section')?.trim().toLowerCase() || 'attendance';
  if (
    rawSection !== 'attendance' &&
    rawSection !== 'summary' &&
    rawSection !== 'hours' &&
    rawSection !== 'history'
  ) {
    return NextResponse.json(
      { error: 'Section must be attendance, summary, hours, or history.' },
      { status: 400 }
    );
  }
  const section: ExportSection = rawSection;

  const isAdmin = auth.user.role === 'admin';

  // JSON and full "all" report exports are restricted to Admins only.
  if (!isAdmin && format === 'json') {
    return NextResponse.json(
      { error: 'JSON export is available to administrators only.' },
      { status: 403 }
    );
  }
  if (!isAdmin && view === 'all') {
    return NextResponse.json(
      { error: 'All-time report export is available to administrators only.' },
      { status: 403 }
    );
  }

  const query: AttendanceQuery = { limit: view === 'all' ? 20000 : 5000 };
  const month = sp.get('month')?.trim() || getCurrentMonthString();
  const rawDate = sp.get('date')?.trim();
  const rawStartMonth = sp.get('startMonth')?.trim();
  const rawEndMonth = sp.get('endMonth')?.trim();
  let dateLabel = 'all-time';

  if (view !== 'all') {
    if (rawDate) {
      if (!isValidCalendarDate(rawDate)) {
        return NextResponse.json({ error: 'Invalid date format. Use YYYY-MM-DD.' }, { status: 400 });
      }
      query.date = rawDate;
      dateLabel = rawDate;
    } else if (rawStartMonth || rawEndMonth) {
      const startM = rawStartMonth || rawEndMonth || month;
      const endM = rawEndMonth || rawStartMonth || month;
      if (!isValidMonthString(startM) || !isValidMonthString(endM)) {
        return NextResponse.json({ error: 'Invalid month range format. Use YYYY-MM.' }, { status: 400 });
      }
      if (startM > endM) {
        return NextResponse.json({ error: 'Start month cannot be after end month.' }, { status: 400 });
      }
      query.startDate = getMonthDatePrefix(startM).start;
      query.endDate = getMonthDatePrefix(endM).end;
      dateLabel = startM === endM ? startM : `${startM}_to_${endM}`;
    } else {
      if (!isValidMonthString(month)) {
        return NextResponse.json({ error: 'Invalid month format. Use YYYY-MM.' }, { status: 400 });
      }
      const { start, end } = getMonthDatePrefix(month);
      query.startDate = start;
      query.endDate = end;
      dateLabel = month;
    }
  }

  if (!isAdmin) {
    query.userId = auth.user.userId;
  } else {
    const rawUserId = sp.get('userId')?.trim();
    if (rawUserId) {
      const parsedUserId = userIdParamSchema.safeParse(rawUserId);
      if (!parsedUserId.success) {
        return NextResponse.json({ error: 'Invalid User ID filter.' }, { status: 400 });
      }
      query.userId = parsedUserId.data;
    }

    const rawStatus = sp.get('status')?.trim();
    if (rawStatus) {
      if (!(ATTENDANCE_STATUSES as readonly string[]).includes(rawStatus)) {
        return NextResponse.json({ error: 'Invalid status filter.' }, { status: 400 });
      }
      query.status = rawStatus as AttendanceStatus;
    }

    const rawLocation = sp.get('location')?.trim();
    if (rawLocation) {
      if (!(ATTENDANCE_LOCATIONS as readonly string[]).includes(rawLocation)) {
        return NextResponse.json({ error: 'Invalid location filter.' }, { status: 400 });
      }
      query.location = rawLocation as AttendanceLocation;
    }

    const rawQuery = sp.get('q')?.trim();
    if (rawQuery) {
      if (rawQuery.length > 60) {
        return NextResponse.json({ error: 'Search query is too long.' }, { status: 400 });
      }
      query.q = rawQuery;
    }
  }

  try {
    const [docs, allUsers] = await Promise.all([
      listAttendanceRecords(query),
      isAdmin ? listAllUsers() : Promise.resolve([]),
    ]);
    const adminUserIds = new Set(
      allUsers.filter((u) => u.role === 'admin').map((u) => u.userId)
    );
    if (isAdmin) {
      adminUserIds.add(auth.user.userId);
    }
    const records = docs
      .filter((d) => !adminUserIds.has(d.userId))
      .map(toAttendanceDTO);
    const timezone = getAppTimezone();

    const scopeLabel = isAdmin ? 'admin' : auth.user.userId.toLowerCase();
    const filenameBase = (
      isAdmin
        ? `sap-glazing-${section}-${view}-${dateLabel}`
        : `sap-glazing-${scopeLabel}-${view}-${dateLabel}`
    ).replace(/[^a-z0-9_-]/gi, '');

    if (format === 'pdf') {
      const pdfBuffer = buildAttendancePdfBuffer(records, {
        view,
        section,
        period: dateLabel,
        scopeLabel: isAdmin
          ? 'All Users'
          : `${auth.user.name} · ${auth.user.department}`,
        timezone,
        isAdmin,
      });

      return new NextResponse(new Uint8Array(pdfBuffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${filenameBase}.pdf"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (format === 'html') {
      const html = buildAttendanceHtmlReport(records, {
        view,
        section,
        period: dateLabel,
        scopeLabel: isAdmin
          ? 'All Users'
          : `${auth.user.name} · ${auth.user.department}`,
        timezone,
        showUserColumn: isAdmin,
      });

      return new NextResponse(html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filenameBase}.html"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (format === 'json') {
      const payload =
        view === 'weekly'
          ? {
              app: 'SAP GLAZING',
              exportedAt: new Date().toISOString(),
              timezone,
              scope: 'admin',
              view: 'weekly',
              period: dateLabel,
              users: buildWeeklySummaryData(records),
            }
          : {
              app: 'SAP GLAZING',
              exportedAt: new Date().toISOString(),
              timezone,
              scope: 'admin',
              view,
              period: dateLabel,
              count: records.length,
              records,
            };

      return new NextResponse(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filenameBase}.json"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    }

    const excelBuffer = await buildAttendanceExcelBuffer(records, {
      view,
      section,
      period: dateLabel,
      scopeLabel: isAdmin
        ? 'All Users'
        : `${auth.user.name} · ${auth.user.department}`,
      timezone,
      isAdmin,
    });

    return new NextResponse(new Uint8Array(excelBuffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filenameBase}.xlsx"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('GET /api/attendance/export error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to export attendance report.' }, { status: 500 });
  }
}
