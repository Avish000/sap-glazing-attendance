import { NextRequest, NextResponse } from 'next/server';
import {
  appendHistory,
  diffAttendanceFields,
  toAttendanceDTO,
} from '@/lib/attendance';
import { requireApiAdmin, requireApiAuth } from '@/lib/auth';
import {
  calculateTotalHours,
  getNowDateParts,
  isSundayDate,
  timeToMinutes,
} from '@/lib/datetime';
import { checkSameOrigin, readSafeJson } from '@/lib/security';
import {
  deleteAttendanceRecord,
  findAttendanceRecordById,
  updateAttendanceRecord,
} from '@/lib/store';
import {
  adminUpdateAttendanceSchema,
  objectIdSchema,
  userEditAttendanceSchema,
} from '@/lib/validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  }

  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const parsedId = objectIdSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: 'Invalid attendance record ID.' }, { status: 400 });
  }

  const bodyResult = await readSafeJson(req);
  if (!bodyResult.ok) {
    return NextResponse.json({ error: bodyResult.error }, { status: 400 });
  }

  try {
    const existing = await findAttendanceRecordById(parsedId.data);
    if (!existing) {
      return NextResponse.json({ error: 'Attendance record not found.' }, { status: 404 });
    }

    const isAdmin = auth.user.role === 'admin';
    const now = new Date();

    if (!isAdmin) {
      if (existing.userId !== auth.user.userId) {
        return NextResponse.json(
          { error: 'You can only modify your own attendance record.' },
          { status: 403 }
        );
      }

      const { date: today } = getNowDateParts();
      if (existing.date !== today) {
        return NextResponse.json(
          { error: "You can only modify today's attendance record." },
          { status: 403 }
        );
      }
      if (isSundayDate(today)) {
        return NextResponse.json(
          { error: 'Today is Sunday (Weekly Holiday). Modification is not required.' },
          { status: 400 }
        );
      }

      const parsed = userEditAttendanceSchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || 'Invalid modification input.' },
          { status: 400 }
        );
      }

      if (
        typeof parsed.data.latitude !== 'number' ||
        !Number.isFinite(parsed.data.latitude) ||
        typeof parsed.data.longitude !== 'number' ||
        !Number.isFinite(parsed.data.longitude)
      ) {
        return NextResponse.json(
          {
            error:
              'Location access is required to modify attendance. Please allow location and try again.',
          },
          { status: 400 }
        );
      }

      const roundedLat = Math.round(parsed.data.latitude * 1e6) / 1e6;
      const roundedLng = Math.round(parsed.data.longitude * 1e6) / 1e6;

      const nextCheckIn =
        parsed.data.checkIn !== undefined ? parsed.data.checkIn : existing.checkIn;
      const nextCheckOut =
        parsed.data.checkOut !== undefined ? parsed.data.checkOut : existing.checkOut;

      if (nextCheckIn && nextCheckOut) {
        const start = timeToMinutes(nextCheckIn);
        const end = timeToMinutes(nextCheckOut);
        if (start !== null && end !== null && end < start) {
          return NextResponse.json(
            { error: 'Check-out time cannot be earlier than check-in time.' },
            { status: 400 }
          );
        }
      }

      const nextStatus = parsed.data.status ?? existing.status;
      const nextNotes = parsed.data.notes ?? existing.notes;
      const changes = diffAttendanceFields(existing, {
        checkIn: nextCheckIn,
        checkOut: nextCheckOut,
        status: nextStatus,
        notes: nextNotes,
      });

      if (changes.length === 0) {
        return NextResponse.json({ record: toAttendanceDTO(existing) });
      }

      const hasExistingInCoords =
        typeof existing.latitude === 'number' &&
        Number.isFinite(existing.latitude) &&
        typeof existing.longitude === 'number' &&
        Number.isFinite(existing.longitude);
      const hasExistingOutCoords =
        typeof existing.checkOutLatitude === 'number' &&
        Number.isFinite(existing.checkOutLatitude) &&
        typeof existing.checkOutLongitude === 'number' &&
        Number.isFinite(existing.checkOutLongitude);

      // Lock Check-In location only if none exists yet;
      // lock Check-Out location the first time checkOut is recorded.
      // Never overwrite either location once locked.
      const nextLat = hasExistingInCoords
        ? existing.latitude!
        : !existing.checkIn && nextCheckIn
          ? roundedLat
          : existing.latitude ?? null;
      const nextLng = hasExistingInCoords
        ? existing.longitude!
        : !existing.checkIn && nextCheckIn
          ? roundedLng
          : existing.longitude ?? null;
      const nextOutLat = hasExistingOutCoords
        ? existing.checkOutLatitude!
        : !existing.checkOut && nextCheckOut
          ? roundedLat
          : existing.checkOutLatitude ?? null;
      const nextOutLng = hasExistingOutCoords
        ? existing.checkOutLongitude!
        : !existing.checkOut && nextCheckOut
          ? roundedLng
          : existing.checkOutLongitude ?? null;

      // Always record the live GPS on this modification history entry as well.
      const history = appendHistory(
        existing.history,
        auth.user,
        'modified',
        parsed.data.reason?.trim() || '',
        changes,
        now,
        {
          latitude: roundedLat,
          longitude: roundedLng,
        }
      );

      const updated = await updateAttendanceRecord(existing.id, {
        checkIn: nextCheckIn,
        checkOut: nextCheckOut,
        totalHours: calculateTotalHours(nextCheckIn, nextCheckOut),
        status: nextStatus,
        latitude: nextLat,
        longitude: nextLng,
        checkOutLatitude: nextOutLat,
        checkOutLongitude: nextOutLng,
        notes: nextNotes,
        updatedAt: now,
        updatedBy: auth.user.userId,
        history,
      });

      return NextResponse.json({ record: toAttendanceDTO(updated!) });
    }

    const parsed = adminUpdateAttendanceSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid attendance update.' },
        { status: 400 }
      );
    }

    const nextCheckIn =
      parsed.data.checkIn !== undefined ? parsed.data.checkIn : existing.checkIn;
    const nextCheckOut =
      parsed.data.checkOut !== undefined ? parsed.data.checkOut : existing.checkOut;

    if (nextCheckIn && nextCheckOut) {
      const start = timeToMinutes(nextCheckIn);
      const end = timeToMinutes(nextCheckOut);
      if (start !== null && end !== null && end < start) {
        return NextResponse.json(
          { error: 'Check-out time cannot be earlier than check-in time.' },
          { status: 400 }
        );
      }
    }

    const nextStatus = parsed.data.status ?? existing.status;
    const nextNotes = parsed.data.notes ?? existing.notes;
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
            parsed.data.reason?.trim() || '',
            changes,
            now,
            {
              latitude: parsed.data.latitude ?? null,
              longitude: parsed.data.longitude ?? null,
            }
          )
        : existing.history;

    const updated = await updateAttendanceRecord(existing.id, {
      checkIn: nextCheckIn,
      checkOut: nextCheckOut,
      totalHours: calculateTotalHours(nextCheckIn, nextCheckOut),
      status: nextStatus,
      location: parsed.data.location ?? existing.location,
      areaNote: parsed.data.areaNote ?? existing.areaNote,
      notes: nextNotes,
      updatedAt: now,
      updatedBy: auth.user.userId,
      history,
    });

    return NextResponse.json({ record: toAttendanceDTO(updated!) });
  } catch (err) {
    console.error('PATCH /api/attendance/[id] error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to update attendance record.' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  }

  const auth = await requireApiAdmin();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const parsedId = objectIdSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: 'Invalid attendance record ID.' }, { status: 400 });
  }

  try {
    const deleted = await deleteAttendanceRecord(parsedId.data);
    if (!deleted) {
      return NextResponse.json({ error: 'Attendance record not found.' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/attendance/[id] error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to delete attendance record.' }, { status: 500 });
  }
}
