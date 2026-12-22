'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit2,
  History,
  MapPin,
  Save,
} from 'lucide-react';
import { USER_ALLOWED_STATUSES, type AttendanceStatus } from '@/lib/constants';
import {
  calculateTotalHours,
  calculateWeeklyAndMonthlyHours,
  formatCoords,
  formatDisplayDate,
  formatHours,
  formatTime12h,
  getGoogleMapsUrl,
  getWeekRangeForDate,
  isSundayDate,
  isWithinOfficeRadius,
  timeToMinutes,
} from '@/lib/datetime';
import type { AttendanceRecordDTO, SafeUser } from '@/lib/types';
import { AutoCheckInOverlay } from './AutoCheckInOverlay';
import { HistoryModal } from './HistoryModal';
import { StatusBadge } from './StatusBadge';
import { Time12hPicker } from './Time12hPicker';
import { UserEditTimeModal } from './UserEditTimeModal';

interface UserDashboardProps {
  user: SafeUser;
  initialMonth: string;
  initialToday: string;
  initialTimezone: string;
}

function formatMonthShort(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return '';
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, 1));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

function MonthPill({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
}) {
  const formatted = formatMonthShort(value);
  return (
    <label
      htmlFor={id}
      className="relative inline-flex h-[34px] items-center gap-2 rounded-md border border-app-border bg-white px-3 text-xs cursor-pointer hover:bg-gray-50 focus-within:border-app-accent focus-within:ring-2 focus-within:ring-app-accent/20"
    >
      <span className="font-medium text-app-muted whitespace-nowrap">{label}</span>
      {formatted && (
        <span className="font-medium text-app-text whitespace-nowrap">{formatted}</span>
      )}
      <Calendar className="h-3.5 w-3.5 text-app-muted shrink-0" />
      <input
        id={id}
        type="month"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => {
          const el = e.currentTarget as HTMLInputElement & { showPicker?: () => void };
          try {
            el.showPicker?.();
          } catch {
            // Fallback to native focus click behavior
          }
        }}
        className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
        aria-label={label}
      />
    </label>
  );
}

export function UserDashboard({
  initialMonth,
  initialToday,
  initialTimezone,
}: UserDashboardProps) {
  const [month, setMonth] = useState(initialMonth);
  const [startMonth, setStartMonth] = useState('');
  const [endMonth, setEndMonth] = useState('');
  const [today, setToday] = useState(initialToday);
  const [timezone, setTimezone] = useState(initialTimezone);
  const [records, setRecords] = useState<AttendanceRecordDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  // Inline "Today" row draft inside My Report table
  const [draftCheckIn, setDraftCheckIn] = useState('');
  const [draftCheckOut, setDraftCheckOut] = useState('');
  const [draftStatus, setDraftStatus] = useState<AttendanceStatus>('Present');
  const [locating, setLocating] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);

  // Modals & full-screen auto check-in confirmation
  const [editRecord, setEditRecord] = useState<AttendanceRecordDTO | null>(null);
  const [historyRecord, setHistoryRecord] = useState<AttendanceRecordDTO | null>(null);
  const [autoCheckInOverlay, setAutoCheckInOverlay] = useState<{
    open: boolean;
    date: string;
    checkInTime: string | null;
    distanceMeters: number | null;
  }>({ open: false, date: initialToday, checkInTime: null, distanceMeters: null });
  const autoCheckInDateRef = useRef<string | null>(null);
  const recordsRef = useRef<AttendanceRecordDTO[]>(records);
  recordsRef.current = records;

  const isRangeActive = Boolean(startMonth || endMonth);

  const loadRecords = useCallback(
    async (targetMonth: string, rangeStart: string, rangeEnd: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (rangeStart || rangeEnd) {
          const s = rangeStart || rangeEnd;
          const e = rangeEnd || rangeStart;
          if (s > e) {
            setFeedback({ type: 'error', message: 'Start month cannot be after end month.' });
            setLoading(false);
            return;
          }
          params.set('startMonth', s);
          params.set('endMonth', e);
        } else {
          params.set('month', targetMonth);
        }

        const res = await fetch(`/api/attendance?${params.toString()}`, {
          cache: 'no-store',
        });
        if (res.status === 401) {
          window.location.href = '/login';
          return;
        }
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setFeedback({ type: 'error', message: err.error || 'Could not load attendance.' });
          return;
        }
        const data = await res.json();
        const loaded = (data.records || []) as AttendanceRecordDTO[];
        setRecords(loaded);
        if (data.today) setToday(data.today);
        if (data.timezone) setTimezone(data.timezone);
      } catch {
        setFeedback({ type: 'error', message: 'Network error while loading attendance.' });
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadRecords(month, startMonth, endMonth);
  }, [month, startMonth, endMonth, loadRecords]);

  // Automatically roll forward to the new month when the calendar month ends
  useEffect(() => {
    function checkCalendarRollover() {
      const nowParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone || 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      const newMonth = nowParts.slice(0, 7);
      const oldMonth = today.slice(0, 7);
      if (nowParts !== today) {
        setToday(nowParts);
        setEditRecord((prev) => (prev && prev.date !== nowParts ? null : prev));
        if (month === oldMonth && !startMonth && !endMonth && newMonth !== oldMonth) {
          setMonth(newMonth);
        }
      }
    }

    const interval = setInterval(checkCalendarRollover, 30_000);
    document.addEventListener('visibilitychange', checkCalendarRollover);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', checkCalendarRollover);
    };
  }, [today, month, startMonth, endMonth, timezone]);

  // Request browser location permission on open, and auto check in if within 20m of the office
  useEffect(() => {
    if (loading) return;
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      return;
    }

    const todayMonthStr = today.slice(0, 7);
    const currentViewIncludesToday =
      startMonth || endMonth
        ? todayMonthStr >= (startMonth || endMonth) && todayMonthStr <= (endMonth || startMonth)
        : month === todayMonthStr;

    if (!currentViewIncludesToday) return;
    if (isSundayDate(today)) return;
    if (autoCheckInDateRef.current === today) return;
    autoCheckInDateRef.current = today;

    const alreadyMarkedToday = recordsRef.current.some((r) => r.date === today);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (alreadyMarkedToday) return;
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
          setRecords((prev) => {
            const exists = prev.some((r) => r.id === saved.id || r.date === saved.date);
            if (exists) {
              return prev.map((r) =>
                r.id === saved.id || r.date === saved.date ? saved : r
              );
            }
            return [saved, ...prev].sort((a, b) => (a.date < b.date ? 1 : -1));
          });
          setAutoCheckInOverlay({
            open: true,
            date: saved.date,
            checkInTime: saved.checkIn,
            distanceMeters:
              typeof data.distanceMeters === 'number' ? data.distanceMeters : null,
          });
        } catch {
          // Silently skip auto check-in on transient network errors; user can still save manually
        }
      },
      () => {
        // If denied/unavailable, saving or editing stays blocked until location is allowed
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }, [loading, today, month, startMonth, endMonth]);

  function applySavedRecord(saved: AttendanceRecordDTO) {
    const savedMonth = saved.date.slice(0, 7);
    const matchesRange = isRangeActive
      ? savedMonth >= (startMonth || endMonth) && savedMonth <= (endMonth || startMonth)
      : month === savedMonth;

    if (matchesRange) {
      setRecords((prev) => {
        const exists = prev.some((r) => r.id === saved.id || r.date === saved.date);
        if (exists) {
          return prev.map((r) =>
            r.id === saved.id || r.date === saved.date ? saved : r
          );
        }
        return [saved, ...prev].sort((a, b) => (a.date < b.date ? 1 : -1));
      });
    }
  }

  const weeklySummary = useMemo(
    () => calculateWeeklyAndMonthlyHours(records),
    [records]
  );

  const sortedRecords = useMemo(() => {
    const copy = [...records];
    copy.sort((a, b) => {
      if (a.date === b.date) return 0;
      return sortOrder === 'desc' ? (a.date < b.date ? 1 : -1) : a.date < b.date ? -1 : 1;
    });
    return copy;
  }, [records, sortOrder]);

  const currentWeek = useMemo(() => {
    const todayWeekStart = getWeekRangeForDate(today).weekStart;
    const match = weeklySummary.weeks.find((w) => w.weekStart === todayWeekStart);
    if (match) return match;
    return weeklySummary.weeks[weeklySummary.weeks.length - 1] ?? null;
  }, [weeklySummary, today]);

  const stats = useMemo(() => {
    let present = 0;
    let halfDay = 0;
    let wfh = 0;
    let onLeave = 0;

    for (const r of records) {
      if (r.status === 'Present') present += 1;
      if (r.status === 'Half-Day') halfDay += 1;
      if (r.status === 'WFH') wfh += 1;
      if (r.status === 'On Leave') onLeave += 1;
    }

    return {
      daysLogged: records.length,
      weeklyHours: currentWeek?.hours ?? 0,
      weeklyLabel: currentWeek?.label ?? getWeekRangeForDate(today).label,
      present,
      halfDay,
      wfh,
      onLeave,
    };
  }, [records, currentWeek, today]);

  const todayMonth = today.slice(0, 7);
  const viewingIncludesToday = isRangeActive
    ? todayMonth >= (startMonth || endMonth) && todayMonth <= (endMonth || startMonth)
    : month === todayMonth;

  const hasTodayRecord = useMemo(
    () => records.some((r) => r.date === today),
    [records, today]
  );

  const showTodayDraftRow = viewingIncludesToday && !hasTodayRecord && !isSundayDate(today);
  const draftHours = useMemo(
    () => calculateTotalHours(draftCheckIn || null, draftCheckOut || null),
    [draftCheckIn, draftCheckOut]
  );

  function captureCurrentLocation(): Promise<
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
          const msg =
            err.code === err.PERMISSION_DENIED
              ? 'Location permission denied. Allow location in your browser to save or edit attendance.'
              : 'Unable to fetch live location. On phones, GPS works over HTTPS (or localhost on PC).';
          resolve({ error: msg });
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    });
  }

  async function handleSaveTodayDraft() {
    setFeedback(null);
    if (draftCheckIn && draftCheckOut) {
      const start = timeToMinutes(draftCheckIn);
      const end = timeToMinutes(draftCheckOut);
      if (start !== null && end !== null && end < start) {
        setFeedback({
          type: 'error',
          message: 'Check-out time cannot be earlier than check-in time.',
        });
        return;
      }
    }

    setSavingDraft(true);
    setLocating(true);
    const geo = await captureCurrentLocation();
    setLocating(false);

    if ('error' in geo) {
      setSavingDraft(false);
      setFeedback({
        type: 'error',
        message: `${geo.error} Attendance was not saved.`,
      });
      return;
    }

    try {
      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          checkIn: draftCheckIn || null,
          checkOut: draftCheckOut || null,
          status: draftStatus,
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
        setFeedback({ type: 'error', message: data.error || 'Could not save attendance.' });
        return;
      }
      const saved = data.record as AttendanceRecordDTO;
      applySavedRecord(saved);
      setDraftCheckIn('');
      setDraftCheckOut('');
      setDraftStatus('Present');
      setFeedback({
        type: 'success',
        message: `Saved attendance for ${formatDisplayDate(saved.date)} with live confirmed location.`,
      });
    } catch {
      setFeedback({ type: 'error', message: 'Network error. Please try again.' });
    } finally {
      setSavingDraft(false);
    }
  }

  const exportUrl = (view: 'weekly' | 'monthly') => {
    const params = new URLSearchParams();
    params.set('format', 'html');
    params.set('view', view);
    if (startMonth || endMonth) {
      const s = startMonth || endMonth;
      const e = endMonth || startMonth;
      params.set('startMonth', s);
      params.set('endMonth', e);
    } else {
      params.set('month', month);
    }
    return `/api/attendance/export?${params.toString()}`;
  };

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 space-y-4 md:flex md:flex-1 md:flex-col md:min-h-0 md:overflow-hidden">
      {/* Page Heading: My Attendance + Welcome to SAP GLAZING */}
      <div className="shrink-0 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold tracking-tight text-app-text">
          My Attendance
        </h1>
        <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-semibold tracking-wide text-blue-700">
          Welcome to SAP GLAZING
        </span>
      </div>

      {feedback && (
        <div
          role="status"
          className={`shrink-0 flex items-start justify-between gap-2 rounded-md border px-3 py-2.5 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Month-wise Summary Strip */}
      <section className="shrink-0 space-y-3">
        {/* Compact single row: [Month ...] [Start ...] [End ...]  [Weekly Report] [Monthly Report] */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <MonthPill
              id="user-month"
              label="Month"
              value={month}
              onChange={(val) => {
                if (val) {
                  setMonth(val);
                  setStartMonth('');
                  setEndMonth('');
                  setFeedback(null);
                }
              }}
            />

            <MonthPill
              id="user-start-month"
              label="Start"
              value={startMonth}
              onChange={(val) => {
                setStartMonth(val);
                setFeedback(null);
              }}
            />

            <MonthPill
              id="user-end-month"
              label="End"
              value={endMonth}
              onChange={(val) => {
                setEndMonth(val);
                setFeedback(null);
              }}
            />

            {isRangeActive && (
              <button
                type="button"
                onClick={() => {
                  setStartMonth('');
                  setEndMonth('');
                  setMonth(today.slice(0, 7));
                  setFeedback(null);
                }}
                className="text-xs font-medium text-app-accent hover:underline px-1"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a href={exportUrl('weekly')} className="btn-secondary h-[34px] px-3 py-0 text-xs">
              <Download className="h-3.5 w-3.5" />
              Weekly Report
            </a>
            <a href={exportUrl('monthly')} className="btn-secondary h-[34px] px-3 py-0 text-xs">
              <Download className="h-3.5 w-3.5" />
              Monthly Report
            </a>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-app-muted">Days Logged</p>
            <p className="mt-1 text-xl font-semibold text-app-text">{stats.daysLogged}</p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-app-accent">Weekly Hours</p>
            <p className="mt-1 text-xl font-semibold text-app-text">
              {stats.weeklyHours.toFixed(2)}h
            </p>
            <p className="text-[10px] text-app-muted truncate">{stats.weeklyLabel}</p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-emerald-700">Present</p>
            <p className="mt-1 text-xl font-semibold text-app-text">{stats.present}</p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-indigo-700">Half-Day</p>
            <p className="mt-1 text-xl font-semibold text-app-text">{stats.halfDay}</p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-blue-700">WFH</p>
            <p className="mt-1 text-xl font-semibold text-app-text">{stats.wfh}</p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] font-medium text-red-700">On Leave</p>
            <p className="mt-1 text-xl font-semibold text-app-text">{stats.onLeave}</p>
          </div>
        </div>
      </section>

      {/* My Report Table (no separate History tab — click Modified / History on any row) */}
      <section className="card flex flex-col overflow-hidden md:flex-1 md:min-h-0">
        <div className="shrink-0 flex items-center gap-2 border-b border-app-border px-5 py-3">
          <ClipboardList className="h-4 w-4 text-app-accent" />
          <h2 className="text-sm font-semibold text-app-text">
            My Report ({records.length})
          </h2>
        </div>

        {loading ? (
          <div className="px-5 py-10 text-center text-sm text-app-muted">
            Loading your report...
          </div>
        ) : records.length === 0 && !showTodayDraftRow ? (
          <div className="px-5 py-10 text-center text-sm text-app-muted">
            No attendance records found for {isRangeActive ? 'this range' : month}.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="divide-y divide-app-border md:hidden">
              <div className="flex items-center justify-between bg-app-bg px-4 py-2 text-xs text-app-muted">
                <button
                  type="button"
                  onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                  className="inline-flex items-center gap-1 font-medium text-app-text hover:text-app-accent"
                >
                  Date
                  {sortOrder === 'desc' ? (
                    <ArrowDown className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowUp className="h-3.5 w-3.5" />
                  )}
                </button>
                <span>{sortOrder === 'desc' ? 'Newest first' : 'Oldest first'}</span>
              </div>

              {showTodayDraftRow && sortOrder === 'desc' && (
                <div className="bg-blue-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-app-text">
                        {formatDisplayDate(today)}
                      </span>
                      <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                        Today
                      </span>
                    </div>
                    <span className="text-xs font-medium text-app-muted">
                      {formatHours(draftHours)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5">
                    <div>
                      <span className="label-text">Check In</span>
                      <Time12hPicker
                        id="mobile-draft-in"
                        value={draftCheckIn}
                        onChange={setDraftCheckIn}
                        disabled={savingDraft}
                      />
                    </div>
                    <div>
                      <span className="label-text">Check Out</span>
                      <Time12hPicker
                        id="mobile-draft-out"
                        value={draftCheckOut}
                        onChange={setDraftCheckOut}
                        disabled={savingDraft}
                      />
                    </div>
                    <div>
                      <span className="label-text">Status</span>
                      <select
                        value={draftStatus}
                        onChange={(e) => setDraftStatus(e.target.value as AttendanceStatus)}
                        disabled={savingDraft}
                        className="input-field py-2 text-xs"
                        aria-label="Today status"
                      >
                        {USER_ALLOWED_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <span className="label-text">Location</span>
                      <div className="inline-flex items-center gap-1.5 text-xs text-app-muted py-1">
                        <MapPin className="h-3.5 w-3.5 text-app-accent shrink-0" />
                        {locating ? 'Fetching location...' : 'Auto-captured on save'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSaveTodayDraft()}
                    disabled={savingDraft}
                    className="btn-primary w-full py-2 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {locating ? 'Fetching location...' : savingDraft ? 'Saving...' : 'Save Today'}
                  </button>
                </div>
              )}

              {sortedRecords.map((r) => (
                <div key={r.id} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-app-text">
                      {formatDisplayDate(r.date)}
                    </span>
                    <StatusBadge status={r.status} />
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-app-muted">
                    <span>
                      In: <strong className="font-mono text-app-text">{formatTime12h(r.checkIn)}</strong>
                    </span>
                    <span>
                      Out: <strong className="font-mono text-app-text">{formatTime12h(r.checkOut)}</strong>
                    </span>
                    <span>
                      Hours: <strong className="font-mono text-app-text">{formatHours(r.totalHours)}</strong>
                    </span>
                  </div>
                  {(getGoogleMapsUrl(r.latitude, r.longitude) ||
                    getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude)) && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                      {getGoogleMapsUrl(r.latitude, r.longitude) && (
                        <a
                          href={getGoogleMapsUrl(r.latitude, r.longitude)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-app-accent hover:underline"
                        >
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="text-app-muted font-normal">In:</span>
                          {formatCoords(r.latitude, r.longitude)}
                        </a>
                      )}
                      {getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude) && (
                        <a
                          href={getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-app-accent hover:underline"
                        >
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="text-app-muted font-normal">Out:</span>
                          {formatCoords(r.checkOutLatitude, r.checkOutLongitude)}
                        </a>
                      )}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    {r.modifiedCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => setHistoryRecord(r)}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                      >
                        <History className="h-3.5 w-3.5" />
                        Modified ({r.modifiedCount})
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setHistoryRecord(r)}
                        className="inline-flex items-center gap-1 rounded-md border border-app-border bg-white px-2.5 py-1 text-xs font-medium text-app-muted hover:text-app-text"
                      >
                        <History className="h-3.5 w-3.5" />
                        History
                      </button>
                    )}
                    {r.date === today && (
                      <button
                        type="button"
                        onClick={() => setEditRecord(r)}
                        className="btn-secondary px-2.5 py-1 text-xs"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                        Modify Time
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {showTodayDraftRow && sortOrder === 'asc' && (
                <div className="bg-blue-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-app-text">
                        {formatDisplayDate(today)}
                      </span>
                      <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                        Today
                      </span>
                    </div>
                    <span className="text-xs font-medium text-app-muted">
                      {formatHours(draftHours)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5">
                    <div>
                      <span className="label-text">Check In</span>
                      <Time12hPicker
                        id="mobile-draft-in-asc"
                        value={draftCheckIn}
                        onChange={setDraftCheckIn}
                        disabled={savingDraft}
                      />
                    </div>
                    <div>
                      <span className="label-text">Check Out</span>
                      <Time12hPicker
                        id="mobile-draft-out-asc"
                        value={draftCheckOut}
                        onChange={setDraftCheckOut}
                        disabled={savingDraft}
                      />
                    </div>
                    <div>
                      <span className="label-text">Status</span>
                      <select
                        value={draftStatus}
                        onChange={(e) => setDraftStatus(e.target.value as AttendanceStatus)}
                        disabled={savingDraft}
                        className="input-field py-2 text-xs"
                        aria-label="Today status"
                      >
                        {USER_ALLOWED_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <span className="label-text">Location</span>
                      <div className="inline-flex items-center gap-1.5 text-xs text-app-muted py-1">
                        <MapPin className="h-3.5 w-3.5 text-app-accent shrink-0" />
                        {locating ? 'Fetching location...' : 'Auto-captured on save'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSaveTodayDraft()}
                    disabled={savingDraft}
                    className="btn-primary w-full py-2 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {locating ? 'Fetching location...' : savingDraft ? 'Saving...' : 'Save Today'}
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between bg-app-bg px-4 py-3 text-sm font-semibold text-app-text">
                <span>Total Hours</span>
                <span className="font-mono text-app-accent">
                  {formatHours(weeklySummary.monthlyHours)}
                </span>
              </div>
            </div>

            {/* Desktop Table: Date | Check In | Check Out | Hours | Status | Modified / Action */}
            <div className="hidden md:block flex-1 min-h-0 overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 z-10 border-b border-app-border bg-app-bg text-xs font-medium text-app-muted">
                  <tr>
                    <th className="px-5 py-3">
                      <button
                        type="button"
                        onClick={() =>
                          setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))
                        }
                        className="inline-flex items-center gap-1 font-medium text-app-muted hover:text-app-text transition-colors"
                        title={
                          sortOrder === 'desc'
                            ? 'Showing newest first (click for oldest first)'
                            : 'Showing oldest first (click for newest first)'
                        }
                      >
                        Date
                        {sortOrder === 'desc' ? (
                          <ArrowDown className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowUp className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </th>
                    <th className="px-4 py-3">Check In</th>
                    <th className="px-4 py-3">Check Out</th>
                    <th className="px-4 py-3">Hours</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Location</th>
                    <th className="px-5 py-3 text-right">Modified / Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-app-border">
                  {showTodayDraftRow && sortOrder === 'desc' && (
                    <tr className="bg-blue-50/40">
                      <td className="whitespace-nowrap px-5 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-app-text">
                            {formatDisplayDate(today)}
                          </span>
                          <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                            Today
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 min-w-[155px]">
                        <Time12hPicker
                          id="table-draft-in"
                          value={draftCheckIn}
                          onChange={setDraftCheckIn}
                          disabled={savingDraft}
                        />
                      </td>
                      <td className="px-4 py-2.5 min-w-[155px]">
                        <Time12hPicker
                          id="table-draft-out"
                          value={draftCheckOut}
                          onChange={setDraftCheckOut}
                          disabled={savingDraft}
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs font-medium text-app-muted">
                        {formatHours(draftHours)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <select
                          value={draftStatus}
                          onChange={(e) => setDraftStatus(e.target.value as AttendanceStatus)}
                          disabled={savingDraft}
                          className="rounded-md border border-app-border bg-white px-2.5 py-2 text-xs font-medium text-app-text focus:border-app-accent focus:outline-none focus:ring-2 focus:ring-app-accent/20"
                          aria-label="Today status"
                        >
                          {USER_ALLOWED_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-app-muted">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-app-accent shrink-0" />
                          {locating ? 'Fetching...' : 'Auto on save'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleSaveTodayDraft()}
                          disabled={savingDraft}
                          className="btn-primary px-3.5 py-1.5 text-xs"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {locating ? 'Locating...' : savingDraft ? 'Saving...' : 'Save'}
                        </button>
                      </td>
                    </tr>
                  )}
                  {sortedRecords.map((r) => (
                    <tr key={r.id} className="hover:bg-app-bg/50">
                      <td className="whitespace-nowrap px-5 py-3 font-medium text-app-text">
                        {formatDisplayDate(r.date)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-app-text">
                        {formatTime12h(r.checkIn)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-app-text">
                        {formatTime12h(r.checkOut)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-app-text">
                        {formatHours(r.totalHours)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs">
                        {getGoogleMapsUrl(r.latitude, r.longitude) ||
                        getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude) ? (
                          <div className="space-y-1">
                            {getGoogleMapsUrl(r.latitude, r.longitude) && (
                              <a
                                href={getGoogleMapsUrl(r.latitude, r.longitude)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-1 font-medium text-app-accent hover:underline"
                                title="Check-In location (open in Google Maps)"
                              >
                                <MapPin className="h-3.5 w-3.5 shrink-0" />
                                <span className="text-app-muted font-normal">In:</span>
                                {formatCoords(r.latitude, r.longitude)}
                              </a>
                            )}
                            {getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude) && (
                              <a
                                href={getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-1 font-medium text-app-accent hover:underline"
                                title="Check-Out location (open in Google Maps)"
                              >
                                <MapPin className="h-3.5 w-3.5 shrink-0" />
                                <span className="text-app-muted font-normal">Out:</span>
                                {formatCoords(r.checkOutLatitude, r.checkOutLongitude)}
                              </a>
                            )}
                          </div>
                        ) : (
                          <span className="text-app-muted">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setHistoryRecord(r)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                              r.modifiedCount > 0
                                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'border-app-border bg-white text-app-muted hover:text-app-text'
                            }`}
                          >
                            <History className="h-3.5 w-3.5" />
                            {r.modifiedCount > 0
                              ? `Modified (${r.modifiedCount})`
                              : 'History'}
                          </button>
                          {r.date === today && (
                            <button
                              type="button"
                              onClick={() => setEditRecord(r)}
                              className="inline-flex items-center gap-1 rounded-md border border-app-border bg-white px-2.5 py-1 text-xs font-medium text-app-text hover:bg-gray-50"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              Edit
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {showTodayDraftRow && sortOrder === 'asc' && (
                    <tr className="bg-blue-50/40">
                      <td className="whitespace-nowrap px-5 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-app-text">
                            {formatDisplayDate(today)}
                          </span>
                          <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                            Today
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 min-w-[155px]">
                        <Time12hPicker
                          id="table-draft-in-asc"
                          value={draftCheckIn}
                          onChange={setDraftCheckIn}
                          disabled={savingDraft}
                        />
                      </td>
                      <td className="px-4 py-2.5 min-w-[155px]">
                        <Time12hPicker
                          id="table-draft-out-asc"
                          value={draftCheckOut}
                          onChange={setDraftCheckOut}
                          disabled={savingDraft}
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs font-medium text-app-muted">
                        {formatHours(draftHours)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <select
                          value={draftStatus}
                          onChange={(e) => setDraftStatus(e.target.value as AttendanceStatus)}
                          disabled={savingDraft}
                          className="rounded-md border border-app-border bg-white px-2.5 py-2 text-xs font-medium text-app-text focus:border-app-accent focus:outline-none focus:ring-2 focus:ring-app-accent/20"
                          aria-label="Today status"
                        >
                          {USER_ALLOWED_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-app-muted">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-app-accent shrink-0" />
                          {locating ? 'Fetching...' : 'Auto on save'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleSaveTodayDraft()}
                          disabled={savingDraft}
                          className="btn-primary px-3.5 py-1.5 text-xs"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {locating ? 'Locating...' : savingDraft ? 'Saving...' : 'Save'}
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="border-t border-app-border bg-app-bg">
                  <tr>
                    <td colSpan={3} className="px-5 py-3 text-xs font-semibold text-app-muted">
                      Total Hours ({isRangeActive ? 'Selected Range' : month})
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-sm font-semibold text-app-accent">
                      {formatHours(weeklySummary.monthlyHours)}
                    </td>
                    <td colSpan={3} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Modals */}
      <UserEditTimeModal
        open={editRecord !== null}
        record={editRecord}
        onClose={() => setEditRecord(null)}
        onSaved={(saved) => {
          setEditRecord(null);
          applySavedRecord(saved);
          setFeedback({
            type: 'success',
            message: `Modified attendance for ${formatDisplayDate(saved.date)}. Click Modified (${saved.modifiedCount}) on the row to view history.`,
          });
        }}
      />

      <HistoryModal
        open={historyRecord !== null}
        record={historyRecord}
        timezone={timezone}
        onClose={() => setHistoryRecord(null)}
      />

      <AutoCheckInOverlay
        open={autoCheckInOverlay.open}
        date={autoCheckInOverlay.date}
        checkInTime={autoCheckInOverlay.checkInTime}
        distanceMeters={autoCheckInOverlay.distanceMeters}
        onClose={() => setAutoCheckInOverlay((prev) => ({ ...prev, open: false }))}
      />
    </main>
  );
}
