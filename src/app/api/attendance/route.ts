import { NextRequest, NextResponse } from 'next/server';
import {
  appendHistory,
  diffAttendanceFields,
  toAttendanceDTO,
} from '@/lib/attendance';
import { requireApiAuth } from '@/lib/auth';
import {
  ATTENDANCE_LOCATIONS,
  ATTENDANCE_STATUSES,
  type AttendanceLocation,
  type AttendanceStatus,
} from '@/lib/constants';
import {
  calculateTotalHours,
  formatTime12h,
  getCurrentMonthString,
  getMonthDatePrefix,
  getNowDateParts,
  isSundayDate,
  isValidCalendarDate,
  isValidMonthString,
  isWithinOfficeRadius,
} from '@/lib/datetime';
import { getAppTimezone } from '@/lib/env';
import { checkSameOrigin, hasUnsafeQueryParams, readSafeJson } from '@/lib/security';
import {
  createAttendanceRecord,
  findAttendanceByUserDate,
  findUserById,
  listAttendanceRecords,
  updateAttendanceRecord,
  type AttendanceQuery,
} from '@/lib/store';
import {
  adminCreateAttendanceSchema,
  userIdParamSchema,
  userMarkAttendanceSchema,
} from '@/lib/validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function buildAttendanceQuery(
  searchParams: URLSearchParams,
  isAdmin: boolean,
  currentUserId: string
): { ok: true; query: AttendanceQuery; month: string } | { ok: false; error: string } {
  if (hasUnsafeQueryParams(searchParams)) {
    return { ok: false, error: 'Invalid query parameters.' };
  }

  const query: AttendanceQuery = { limit: 1000 };
  const rawMonth = searchParams.get('month')?.trim() || getCurrentMonthString();

  if (!isValidMonthString(rawMonth)) {
    return { ok: false, error: 'Invalid month format. Use YYYY-MM.' };
  }

  const rawDate = searchParams.get('date')?.trim();
  const rawStartMonth = searchParams.get('startMonth')?.trim();
  const rawEndMonth = searchParams.get('endMonth')?.trim();

  if (rawDate) {
    if (!isValidCalendarDate(rawDate)) {
      return { ok: false, error: 'Invalid date format. Use YYYY-MM-DD.' };
    }
    query.date = rawDate;
  } else if (rawStartMonth || rawEndMonth) {
    const startM = rawStartMonth || rawEndMonth || rawMonth;
    const endM = rawEndMonth || rawStartMonth || rawMonth;
    if (!isValidMonthString(startM) || !isValidMonthString(endM)) {
      return { ok: false, error: 'Invalid month range format. Use YYYY-MM.' };
    }
    if (startM > endM) {
      return { ok: false, error: 'Start month cannot be after end month.' };
    }
    query.startDate = getMonthDatePrefix(startM).start;
    query.endDate = getMonthDatePrefix(endM).end;
  } else {
    const { start, end } = getMonthDatePrefix(rawMonth);
    query.startDate = start;
    query.endDate = end;
  }

  if (!isAdmin) {
    query.userId = currentUserId;
    return { ok: true, query, month: rawMonth };
  }

  const rawUserId = searchParams.get('userId')?.trim();
  if (rawUserId) {
    const parsedUserId = userIdParamSchema.safeParse(rawUserId);
    if (!parsedUserId.success) {
      return { ok: false, error: 'Invalid User ID filter.' };
    }
    query.userId = parsedUserId.data;
  }

  const rawStatus = searchParams.get('status')?.trim();
  if (rawStatus) {
    if (!(ATTENDANCE_STATUSES as readonly string[]).includes(rawStatus)) {
      return { ok: false, error: 'Invalid status filter.' };
    }
    query.status = rawStatus as AttendanceStatus;
  }

  const rawLocation = searchParams.get('location')?.trim();
  if (rawLocation) {
    if (!(ATTENDANCE_LOCATIONS as readonly string[]).includes(rawLocation)) {
      return { ok: false, error: 'Invalid location filter.' };
    }
    query.location = rawLocation as AttendanceLocation;
  }

  const rawQuery = searchParams.get('q')?.trim();
  if (rawQuery) {
    if (rawQuery.length > 60) {
      return { ok: false, error: 'Search query is too long.' };
    }
    query.q = rawQuery;
  }

  return { ok: true, query, month: rawMonth };
}

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const built = buildAttendanceQuery(
    req.nextUrl.searchParams,
    auth.user.role === 'admin',
    auth.user.userId
  );

  if (!built.ok) {
    return NextResponse.json({ error: built.error }, { status: 400 });
  }

  try {
    const docs = await listAttendanceRecords(built.query);
    const { date: today, time: currentTime } = getNowDateParts();
    return NextResponse.json({
      records: docs.map(toAttendanceDTO),
      month: built.month,
      today,
      currentTime,
      timezone: getAppTimezone(),
    });
  } catch (err) {
    console.error('GET /api/attendance error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load attendance records.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  }

  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const bodyResult = await readSafeJson(req);
  if (!bodyResult.ok) {
    return NextResponse.json({ error: bodyResult.error }, { status: 400 });
  }

  const isAdmin = auth.user.role === 'admin';
  const rawBody = bodyResult.data as Record<string, unknown>;
  const isAdminManualCreate = isAdmin && ('userId' in rawBody || 'date' in rawBody);

  try {
    if (isAdminManualCreate) {
      const parsed = adminCreateAttendanceSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || 'Invalid attendance data.' },
          { status: 400 }
        );
      }

      const data = parsed.data;
      const targetUser = await findUserById(data.userId);
      if (!targetUser) {
        return NextResponse.json({ error: 'User ID not found.' }, { status: 404 });
      }

      const existing = await findAttendanceByUserDate(data.userId, data.date);
      if (existing) {
        return NextResponse.json(
          { error: `An entry already exists for ${targetUser.name} on ${data.date}. Edit it instead.` },
          { status: 409 }
        );
      }

      const checkIn = data.checkIn ?? null;
      const checkOut = data.checkOut ?? null;
      const now = new Date();
      const history = appendHistory(
        [],
        auth.user,
        'created',
        'Entry added by admin',
        [
          ...(checkIn ? [{ field: 'checkIn' as const, from: null, to: checkIn }] : []),
          ...(checkOut ? [{ field: 'checkOut' as const, from: null, to: checkOut }] : []),
          { field: 'status' as const, from: null, to: data.status },
          ...(data.notes ? [{ field: 'notes' as const, from: null, to: data.notes }] : []),
        ],
        now
      );

      const created = await createAttendanceRecord({
        userId: targetUser.userId,
        name: targetUser.name,
        roleDepartment: targetUser.department,
        date: data.date,
        checkIn,
        checkOut,
        totalHours: calculateTotalHours(checkIn, checkOut),
        status: data.status,
        location: data.location,
        areaNote: data.areaNote,
        latitude: null,
        longitude: null,
        checkOutLatitude: null,
        checkOutLongitude: null,
        notes: data.notes,
        createdAt: now,
        updatedAt: now,
        updatedBy: auth.user.userId,
        history,
      });

      return NextResponse.json({ record: toAttendanceDTO(created) }, { status: 201 });
    }

    const parsed = userMarkAttendanceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid attendance input.' },
        { status: 400 }
      );
    }

    const {
      action,
      status,
      location,
      areaNote,
      notes,
      checkIn: inputCheckIn,
      checkOut: inputCheckOut,
      latitude: inputLat,
      longitude: inputLng,
    } = parsed.data;
    const { date: today, time: nowTime } = getNowDateParts();
    const isSunday = isSundayDate(today);
    const existing = await findAttendanceByUserDate(auth.user.userId, today);
    const now = new Date();

    if (isSunday) {
      if (action === 'auto_check_in') {
        return NextResponse.json(
          { autoCheckedIn: false, reason: 'sunday_holiday' },
          { status: 200 }
        );
      }
      return NextResponse.json(
        {
          error:
            'Today is Sunday (Weekly Holiday). Check-in, check-out, and leave are not required.',
        },
        { status: 400 }
      );
    }

    if (action === 'auto_check_in') {
      if (typeof inputLat !== 'number' || typeof inputLng !== 'number') {
        return NextResponse.json(
          { error: 'Location access is required for auto check-in.' },
          { status: 400 }
        );
      }

      if (existing) {
        return NextResponse.json(
          {
            autoCheckedIn: false,
            reason: 'already_marked',
            record: toAttendanceDTO(existing),
          },
          { status: 200 }
        );
      }

      const roundedLat = Math.round(inputLat * 1e6) / 1e6;
      const roundedLng = Math.round(inputLng * 1e6) / 1e6;
      const { inside, distanceMeters } = isWithinOfficeRadius(roundedLat, roundedLng);
      if (!inside) {
        return NextResponse.json(
          {
            autoCheckedIn: false,
            reason: 'outside_radius',
            distanceMeters,
          },
          { status: 200 }
        );
      }

      const history = appendHistory(
        [],
        auth.user,
        'check_in',
        'Auto check-in (Office geofence)',
        [
          { field: 'checkIn', from: null, to: nowTime },
          { field: 'status', from: null, to: 'Present' },
        ],
        now,
        { latitude: roundedLat, longitude: roundedLng }
      );

      const created = await createAttendanceRecord({
        userId: auth.user.userId,
        name: auth.user.name,
        roleDepartment: auth.user.department,
        date: today,
        checkIn: nowTime,
        checkOut: null,
        totalHours: null,
        status: 'Present',
        location: 'Office',
        areaNote: '',
        latitude: roundedLat,
        longitude: roundedLng,
        checkOutLatitude: null,
        checkOutLongitude: null,
        notes: '',
        createdAt: now,
        updatedAt: now,
        updatedBy: auth.user.userId,
        history,
      });

      return NextResponse.json(
        {
          autoCheckedIn: true,
          distanceMeters,
          record: toAttendanceDTO(created),
        },
        { status: 201 }
      );
    }

    if (action === 'on_leave') {
      if (existing) {
        return NextResponse.json(
          { error: `Attendance is already marked for today (${existing.status}).` },
          { status: 409 }
        );
      }

      const hasCoords = typeof inputLat === 'number' && typeof inputLng === 'number';
      const roundedLat = hasCoords ? Math.round(inputLat * 1e6) / 1e6 : null;
      const roundedLng = hasCoords ? Math.round(inputLng * 1e6) / 1e6 : null;

      const history = appendHistory(
        [],
        auth.user,
        'created',
        'Marked On Leave',
        [{ field: 'status', from: null, to: 'On Leave' }],
        now,
        hasCoords ? { latitude: roundedLat, longitude: roundedLng } : undefined
      );

      const created = await createAttendanceRecord({
        userId: auth.user.userId,
        name: auth.user.name,
        roleDepartment: auth.user.department,
        date: today,
        checkIn: null,
        checkOut: null,
        totalHours: null,
        status: 'On Leave',
        location: 'Remote',
        areaNote: '',
        latitude: roundedLat,
        longitude: roundedLng,
        checkOutLatitude: null,
        checkOutLongitude: null,
        notes: '',
        createdAt: now,
        updatedAt: now,
        updatedBy: auth.user.userId,
        history,
      });

      return NextResponse.json({ record: toAttendanceDTO(created) }, { status: 201 });
    }

    if (action === 'check_in') {
      if (existing?.checkIn) {
        return NextResponse.json(
          { error: `Already checked in today at ${formatTime12h(existing.checkIn)}.` },
          { status: 409 }
        );
      }
      if (typeof inputLat !== 'number' || typeof inputLng !== 'number') {
        return NextResponse.json(
          { error: 'Location access is required to check in. Please allow location and try again.' },
          { status: 400 }
        );
      }

      const chosenLocation = location ?? existing?.location ?? 'Office';
      const chosenStatus: AttendanceStatus = status ?? existing?.status ?? 'Present';
      const checkIn = nowTime;
      const checkOut = existing?.checkOut ?? null;
      const nextNotes = notes ?? existing?.notes ?? '';
      const roundedLat = Math.round(inputLat * 1e6) / 1e6;
      const roundedLng = Math.round(inputLng * 1e6) / 1e6;

      const history = appendHistory(
        existing?.history,
        auth.user,
        'check_in',
        'Checked in',
        [
          { field: 'checkIn', from: existing?.checkIn ?? null, to: checkIn },
          ...(!existing ? [{ field: 'status' as const, from: null, to: chosenStatus }] : []),
        ],
        now,
        { latitude: roundedLat, longitude: roundedLng }
      );

      if (existing) {
        const hasExistingInCoords =
          typeof existing.latitude === 'number' &&
          Number.isFinite(existing.latitude) &&
          typeof existing.longitude === 'number' &&
          Number.isFinite(existing.longitude);
        const updated = await updateAttendanceRecord(existing.id, {
          name: auth.user.name,
          roleDepartment: auth.user.department,
          checkIn,
          totalHours: calculateTotalHours(checkIn, checkOut),
          status: chosenStatus,
          location: chosenLocation,
          areaNote: areaNote ?? existing.areaNote,
          latitude: hasExistingInCoords ? existing.latitude! : roundedLat,
          longitude: hasExistingInCoords ? existing.longitude! : roundedLng,
          notes: nextNotes,
          updatedAt: now,
          updatedBy: auth.user.userId,
          history,
        });
        return NextResponse.json({ record: toAttendanceDTO(updated!) }, { status: 200 });
      }

      const created = await createAttendanceRecord({
        userId: auth.user.userId,
        name: auth.user.name,
        roleDepartment: auth.user.department,
        date: today,
        checkIn,
        checkOut: null,
        totalHours: null,
        status: chosenStatus,
        location: chosenLocation,
        areaNote: areaNote ?? '',
        latitude: roundedLat,
        longitude: roundedLng,
        checkOutLatitude: null,
        checkOutLongitude: null,
        notes: nextNotes,
        createdAt: now,
        updatedAt: now,
        updatedBy: auth.user.userId,
        history,
      });
      return NextResponse.json({ record: toAttendanceDTO(created) }, { status: 201 });
    }

    if (action === 'check_out') {
      if (!existing || !existing.checkIn) {
        return NextResponse.json(
          { error: 'Please check in before checking out.' },
          { status: 400 }
        );
      }
      if (existing.checkOut) {
        return NextResponse.json(
          { error: `Already checked out today at ${formatTime12h(existing.checkOut)}.` },
          { status: 409 }
        );
      }
      if (typeof inputLat !== 'number' || typeof inputLng !== 'number') {
        return NextResponse.json(
          { error: 'Location access is required to check out. Please allow location and try again.' },
          { status: 400 }
        );
      }

      const checkOut = nowTime;
      const totalHours = calculateTotalHours(existing.checkIn, checkOut);
      if (totalHours === null) {
        return NextResponse.json(
          { error: 'Check-out time cannot be earlier than check-in time.' },
          { status: 400 }
        );
      }

      const roundedLat = Math.round(inputLat * 1e6) / 1e6;
      const roundedLng = Math.round(inputLng * 1e6) / 1e6;
      const hasExistingOutCoords =
        typeof existing.checkOutLatitude === 'number' &&
        Number.isFinite(existing.checkOutLatitude) &&
        typeof existing.checkOutLongitude === 'number' &&
        Number.isFinite(existing.checkOutLongitude);

      const nextStatus = status ?? existing.status;
      const nextNotes = notes ?? existing.notes;
      const history = appendHistory(
        existing.history,
        auth.user,
        'check_out',
        'Checked out',
        [{ field: 'checkOut', from: null, to: checkOut }],
        now,
        { latitude: roundedLat, longitude: roundedLng }
      );

      const updated = await updateAttendanceRecord(existing.id, {
        checkOut,
        totalHours,
        location: location ?? existing.location,
        status: nextStatus,
        areaNote: areaNote ?? existing.areaNote,
        checkOutLatitude: hasExistingOutCoords ? existing.checkOutLatitude! : roundedLat,
        checkOutLongitude: hasExistingOutCoords ? existing.checkOutLongitude! : roundedLng,
        notes: nextNotes,
        updatedAt: now,
        updatedBy: auth.user.userId,
        history,
      });

      return NextResponse.json({ record: toAttendanceDTO(updated!) }, { status: 200 });
    }

    // action === 'save' (inline entry inside My Report for today)
    if (typeof inputLat !== 'number' || typeof inputLng !== 'number') {
      return NextResponse.json(
        { error: 'Location access is required to save attendance. Please allow location and try again.' },
        { status: 400 }
      );
    }

    const nextLocation = location ?? existing?.location ?? 'Office';
    const nextStatus: AttendanceStatus = status ?? existing?.status ?? 'Present';
    const nextAreaNote = areaNote ?? existing?.areaNote ?? '';
    const nextNotes = notes ?? existing?.notes ?? '';
    const nextCheckIn =
      inputCheckIn !== undefined ? inputCheckIn : existing?.checkIn ?? null;
    const nextCheckOut =
      inputCheckOut !== undefined ? inputCheckOut : existing?.checkOut ?? null;

    if (nextCheckIn && nextCheckOut) {
      const checkHours = calculateTotalHours(nextCheckIn, nextCheckOut);
      if (checkHours === null) {
        return NextResponse.json(
          { error: 'Check-out time cannot be earlier than check-in time.' },
          { status: 400 }
        );
      }
    }

    const nextTotalHours = calculateTotalHours(nextCheckIn, nextCheckOut);
    const roundedLat = Math.round(inputLat * 1e6) / 1e6;
    const roundedLng = Math.round(inputLng * 1e6) / 1e6;

    const hasExistingInCoords =
      typeof existing?.latitude === 'number' &&
      Number.isFinite(existing.latitude) &&
      typeof existing?.longitude === 'number' &&
      Number.isFinite(existing.longitude);
    const hasExistingOutCoords =
      typeof existing?.checkOutLatitude === 'number' &&
      Number.isFinite(existing.checkOutLatitude) &&
      typeof existing?.checkOutLongitude === 'number' &&
      Number.isFinite(existing.checkOutLongitude);

    // Lock Check-In location on first save; lock Check-Out location the first time checkOut is provided.
    const nextLat = hasExistingInCoords ? existing!.latitude! : roundedLat;
    const nextLng = hasExistingInCoords ? existing!.longitude! : roundedLng;
    const nextOutLat = hasExistingOutCoords
      ? existing!.checkOutLatitude!
      : nextCheckOut
        ? roundedLat
        : null;
    const nextOutLng = hasExistingOutCoords
      ? existing!.checkOutLongitude!
      : nextCheckOut
        ? roundedLng
        : null;

    if (existing) {
      const changes = diffAttendanceFields(existing, {
        checkIn: nextCheckIn,
        checkOut: nextCheckOut,
        status: nextStatus,
        notes: nextNotes,
      });
      const history =
        changes.length > 0
          ? appendHistory(
              existing.history,
              auth.user,
              'modified',
              '',
              changes,
              now,
              {
                latitude: roundedLat,
                longitude: roundedLng,
              }
            )
          : existing.history;

      const updated = await updateAttendanceRecord(existing.id, {
        name: auth.user.name,
        roleDepartment: auth.user.department,
        checkIn: nextCheckIn,
        checkOut: nextCheckOut,
        totalHours: nextTotalHours,
        status: nextStatus,
        location: nextLocation,
        areaNote: nextAreaNote,
        latitude: nextLat,
        longitude: nextLng,
        checkOutLatitude: nextOutLat,
        checkOutLongitude: nextOutLng,
        notes: nextNotes,
        updatedAt: now,
        updatedBy: auth.user.userId,
        history,
      });
      return NextResponse.json({ record: toAttendanceDTO(updated!) }, { status: 200 });
    }

    const history = appendHistory(
      [],
      auth.user,
      'created',
      '',
      [
        ...(nextCheckIn ? [{ field: 'checkIn' as const, from: null, to: nextCheckIn }] : []),
        ...(nextCheckOut ? [{ field: 'checkOut' as const, from: null, to: nextCheckOut }] : []),
        { field: 'status', from: null, to: nextStatus },
      ],
      now,
      { latitude: roundedLat, longitude: roundedLng }
    );

    const created = await createAttendanceRecord({
      userId: auth.user.userId,
      name: auth.user.name,
      roleDepartment: auth.user.department,
      date: today,
      checkIn: nextCheckIn,
      checkOut: nextCheckOut,
      totalHours: nextTotalHours,
      status: nextStatus,
      location: nextLocation,
      areaNote: nextAreaNote,
      latitude: nextLat,
      longitude: nextLng,
      checkOutLatitude: nextOutLat,
      checkOutLongitude: nextOutLng,
      notes: nextNotes,
      createdAt: now,
      updatedAt: now,
      updatedBy: auth.user.userId,
      history,
    });
    return NextResponse.json({ record: toAttendanceDTO(created) }, { status: 201 });
  } catch (err) {
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: number }).code === 11000
    ) {
      return NextResponse.json(
        { error: 'An attendance entry for this user and date already exists.' },
        { status: 409 }
      );
    }
    console.error('POST /api/attendance error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to save attendance record.' }, { status: 500 });
  }
}
