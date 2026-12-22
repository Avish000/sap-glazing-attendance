'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CalendarX2, LogIn, LogOut, Sun } from 'lucide-react';
import {
  formatDisplayDate,
  formatTime12h,
  isSundayDate,
  isWithinOfficeRadius,
} from '@/lib/datetime';
import type { AttendanceRecordDTO } from '@/lib/types';
import { AutoCheckInOverlay } from './AutoCheckInOverlay';

interface CheckInOutViewProps {
  initialToday: string;
  initialTimezone: string;
  initialRecord: AttendanceRecordDTO | null;
}

export function CheckInOutView({
  initialToday,
  initialTimezone,
  initialRecord,
}: CheckInOutViewProps) {
  const [today, setToday] = useState(initialToday);
  const [record, setRecord] = useState<AttendanceRecordDTO | null>(initialRecord);
  const [busy, setBusy] = useState<'check_in' | 'check_out' | 'on_leave' | null>(null);
  const [error, setError] = useState('');
  const [leavePrompt, setLeavePrompt] = useState(false);
  const [greenOverlay, setGreenOverlay] = useState<{
    open: boolean;
    date: string;
    checkInTime: string | null;
    distanceMeters: number | null;
  }>({ open: false, date: initialToday, checkInTime: null, distanceMeters: null });

  const autoAttemptedDateRef = useRef<string | null>(null);
  const recordRef = useRef<AttendanceRecordDTO | null>(record);
  recordRef.current = record;

  // Automatically roll forward if the page stays open past midnight (IST)
  useEffect(() => {
    function checkDayRollover() {
      const currentDate = new Intl.DateTimeFormat('en-CA', {
        timeZone: initialTimezone || 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());

      if (currentDate !== today) {
        setToday(currentDate);
        setRecord(null);
        setError('');
        void fetch(`/api/attendance?date=${encodeURIComponent(currentDate)}`, {
          cache: 'no-store',
        })
          .then(async (res) => {
            if (res.status === 401) {
              window.location.href = '/login';
              return;
            }
            if (!res.ok) return;
            const data = await res.json();
            const found = Array.isArray(data.records)
              ? (data.records[0] as AttendanceRecordDTO | undefined) ?? null
              : null;
            setRecord(found);
          })
          .catch(() => {
            // Keep UI clean on transient network issue
          });
      }
    }

    const interval = setInterval(checkDayRollover, 30_000);
    document.addEventListener('visibilitychange', checkDayRollover);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', checkDayRollover);
    };
  }, [today, initialTimezone]);

  // Request live browser location on open and auto check in when inside 20m office radius
  useEffect(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) return;
    if (autoAttemptedDateRef.current === today) return;
    autoAttemptedDateRef.current = today;

    if (recordRef.current) return;
    if (isSundayDate(today)) return;

    // Detect when opened from the 10:30 AM notification's "On Leave" action
    if (new URLSearchParams(window.location.search).get('action') === 'on_leave') {
      setLeavePrompt(true);
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (recordRef.current) return;
        if (isSundayDate(today)) return;
        const latitude = Math.round(pos.coords.latitude * 1e6) / 1e6;
        const longitude = Math.round(pos.coords.longitude * 1e6) / 1e6;
        const { inside } = isWithinOfficeRadius(latitude, longitude);
        if (!inside) return;

        try {
          const res = await fetch('/api/attendance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'auto_check_in',
              latitude,
              longitude,
            }),
          });
          if (res.status === 401) {
            window.location.href = '/login';
            return;
          }
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.autoCheckedIn || !data.record) return;

          const saved = data.record as AttendanceRecordDTO;
          setRecord(saved);
          setGreenOverlay({
            open: true,
            date: saved.date,
            checkInTime: saved.checkIn,
            distanceMeters:
              typeof data.distanceMeters === 'number' ? data.distanceMeters : null,
          });
        } catch {
          // User can still press Check In manually
        }
      },
      () => {
        // Permission prompt/error handled cleanly when user taps Check In / Check Out
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }, [today]);

  function getLiveLocation(): Promise<
    { latitude: number; longitude: number } | { error: string }
  > {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('geolocation' in navigator)) {
        resolve({ error: 'Location is not supported by this browser.' });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            latitude: Math.round(pos.coords.latitude * 1e6) / 1e6,
            longitude: Math.round(pos.coords.longitude * 1e6) / 1e6,
          });
        },
        (err) => {
          resolve({
            error:
              err.code === err.PERMISSION_DENIED
                ? 'Location permission denied. Allow location in your browser to continue.'
                : 'Unable to fetch live location. On phones, GPS works over HTTPS.',
          });
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    });
  }

  async function handleAction(action: 'check_in' | 'check_out') {
    setError('');
    setBusy(action);
    const geo = await getLiveLocation();
    if ('error' in geo) {
      setBusy(null);
      setError(geo.error);
      return;
    }

    try {
      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          latitude: geo.latitude,
          longitude: geo.longitude,
        }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not update attendance.');
        return;
      }

      const saved = data.record as AttendanceRecordDTO;
      setRecord(saved);

      if (action === 'check_in') {
        setGreenOverlay({
          open: true,
          date: saved.date,
          checkInTime: saved.checkIn,
          distanceMeters: null,
        });
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function handleOnLeave() {
    setError('');
    setLeavePrompt(false);
    setBusy('on_leave');

    // Capture GPS if available (optional for On Leave since user may be away from office)
    let latitude: number | null = null;
    let longitude: number | null = null;
    if (typeof window !== 'undefined' && 'geolocation' in navigator) {
      const coords = await new Promise<{ latitude: number; longitude: number } | null>(
        (resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              resolve({
                latitude: Math.round(pos.coords.latitude * 1e6) / 1e6,
                longitude: Math.round(pos.coords.longitude * 1e6) / 1e6,
              }),
            () => resolve(null),
            { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
          );
        }
      );
      if (coords) {
        latitude = coords.latitude;
        longitude = coords.longitude;
      }
    }

    try {
      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'on_leave',
          latitude,
          longitude,
        }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not mark On Leave.');
        return;
      }
      setRecord(data.record as AttendanceRecordDTO);
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  const isTodaySunday = isSundayDate(today);
  const isOnLeave = Boolean(record && record.status === 'On Leave' && !record.checkIn);
  const isCheckedOut = Boolean(record?.checkIn && record?.checkOut);
  const isCheckedInOnly = Boolean(record?.checkIn && !record?.checkOut);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-4 py-10">
      <div className="card w-full p-8 text-center">
        {error && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-left text-xs text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* State 3: After Check-Out — ONLY Check-In Time and Check-Out Time */}
        {isCheckedOut && record && (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-medium text-app-muted">Check-In Time</p>
              <p className="mt-1 text-2xl font-semibold text-app-text">
                {formatTime12h(record.checkIn)}
              </p>
            </div>
            <div className="border-t border-app-border pt-5">
              <p className="text-xs font-medium text-app-muted">Check-Out Time</p>
              <p className="mt-1 text-2xl font-semibold text-app-text">
                {formatTime12h(record.checkOut)}
              </p>
            </div>
          </div>
        )}

        {/* State 2: After Check-In — Date + Check-In Time + Check-Out Button */}
        {isCheckedInOnly && record && (
          <div className="space-y-6">
            <div>
              <p className="text-xs font-medium text-app-muted">Date</p>
              <p className="mt-1 text-base font-semibold text-app-text">
                {formatDisplayDate(record.date)}
              </p>
            </div>

            <div className="border-t border-app-border pt-5">
              <p className="text-xs font-medium text-app-muted">Check-In Time</p>
              <p className="mt-1 text-3xl font-semibold text-app-text">
                {formatTime12h(record.checkIn)}
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleAction('check_out')}
              disabled={busy !== null}
              className="btn-primary w-full py-3 text-base"
            >
              <LogOut className="h-5 w-5" />
              {busy === 'check_out' ? 'Checking out...' : 'Check Out'}
            </button>
          </div>
        )}

        {/* State: On Leave marked today */}
        {isOnLeave && record && (
          <div className="space-y-4">
            <div>
              <p className="text-xs font-medium text-app-muted">Date</p>
              <p className="mt-1 text-base font-semibold text-app-text">
                {formatDisplayDate(record.date)}
              </p>
            </div>
            <div className="border-t border-app-border pt-4">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 py-1.5 text-sm font-semibold text-red-700">
                <CalendarX2 className="h-4 w-4" />
                On Leave
              </span>
            </div>
          </div>
        )}

        {/* State: Sunday Weekly Holiday */}
        {isTodaySunday && !isCheckedOut && !isCheckedInOnly && !isOnLeave && (
          <div className="space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-app-accent">
              <Sun className="h-7 w-7" />
            </div>
            <div>
              <p className="text-xs font-medium text-app-muted">Date</p>
              <p className="mt-1 text-lg font-semibold text-app-text">
                {formatDisplayDate(today)}
              </p>
            </div>
            <div className="border-t border-app-border pt-4">
              <p className="text-base font-semibold text-app-accent">Weekly Holiday</p>
              <p className="mt-1 text-xs text-app-muted">
                Sunday off — no check-in or leave needed.
              </p>
            </div>
          </div>
        )}

        {/* State 1: Not Checked In Yet — Date + Check-In + On Leave */}
        {!isTodaySunday && !isOnLeave && !isCheckedOut && !isCheckedInOnly && (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-medium text-app-muted">Date</p>
              <p className="mt-1 text-lg font-semibold text-app-text">
                {formatDisplayDate(today)}
              </p>
            </div>

            {leavePrompt && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
                Confirm below to mark today as <strong>On Leave</strong>.
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleAction('check_in')}
              disabled={busy !== null}
              className="btn-primary w-full py-3 text-base"
            >
              <LogIn className="h-5 w-5" />
              {busy === 'check_in' ? 'Checking in...' : 'Check In'}
            </button>

            <button
              type="button"
              onClick={() => void handleOnLeave()}
              disabled={busy !== null}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 transition-colors"
            >
              <CalendarX2 className="h-4 w-4" />
              {busy === 'on_leave' ? 'Marking leave...' : 'On Leave'}
            </button>
          </div>
        )}
      </div>

      <AutoCheckInOverlay
        open={greenOverlay.open}
        date={greenOverlay.date}
        checkInTime={greenOverlay.checkInTime}
        distanceMeters={greenOverlay.distanceMeters}
        onClose={() => setGreenOverlay((prev) => ({ ...prev, open: false }))}
      />
    </main>
  );
}
