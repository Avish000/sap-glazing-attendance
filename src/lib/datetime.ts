import {
  DATE_PATTERN,
  MONTH_PATTERN,
  OFFICE_GEOFENCE_RADIUS_METERS,
  OFFICE_LATITUDE,
  OFFICE_LONGITUDE,
  TIME_PATTERN,
} from './constants';
import { getAppTimezone, getLateAfterTime } from './env';

export function getNowDateParts(timezone = getAppTimezone()): {
  date: string;
  time: string;
  month: string;
} {
  const now = new Date();
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const date = dateFmt.format(now);
  const rawTime = timeFmt.format(now);
  // Some runtimes emit "24:xx" at midnight; normalize to "00:xx"
  const time = rawTime.startsWith('24:') ? `00:${rawTime.slice(3)}` : rawTime;
  const month = date.slice(0, 7);

  return { date, time, month };
}

export function getTodayDateString(): string {
  return getNowDateParts().date;
}

export function getCurrentTimeString(): string {
  return getNowDateParts().time;
}

export function getCurrentMonthString(): string {
  return getNowDateParts().month;
}

export function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_PATTERN.test(dateStr)) return false;
  const parts = dateStr.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function isValidMonthString(monthStr: string): boolean {
  if (!MONTH_PATTERN.test(monthStr)) return false;
  const month = Number(monthStr.split('-')[1]);
  return month >= 1 && month <= 12;
}

export function timeToMinutes(timeStr: string): number | null {
  if (!TIME_PATTERN.test(timeStr)) return null;
  const parts = timeStr.split(':');
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  return hours * 60 + minutes;
}

export function calculateTotalHours(
  checkIn: string | null,
  checkOut: string | null
): number | null {
  if (!checkIn || !checkOut) return null;
  const start = timeToMinutes(checkIn);
  const end = timeToMinutes(checkOut);
  if (start === null || end === null || end < start) return null;
  return Math.round(((end - start) / 60) * 100) / 100;
}

export function isLateCheckIn(checkIn: string): boolean {
  const start = timeToMinutes(checkIn);
  const cutoff = timeToMinutes(getLateAfterTime());
  if (start === null || cutoff === null) return false;
  return start > cutoff;
}

export function getMonthDatePrefix(monthStr: string): {
  start: string;
  end: string;
} {
  const parts = monthStr.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    start: `${monthStr}-01`,
    end: `${monthStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function formatDisplayDate(dateStr: string): string {
  if (!isValidCalendarDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, d ?? 1));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatHours(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) return '—';
  return `${hours.toFixed(2)}h`;
}

/**
 * Computes Monday–Sunday week range for a YYYY-MM-DD calendar date in UTC
 * (timezone-independent calendar arithmetic).
 */
export function getWeekRangeForDate(dateStr: string): {
  weekStart: string;
  weekEnd: string;
  label: string;
} {
  if (!isValidCalendarDate(dateStr)) {
    return { weekStart: dateStr, weekEnd: dateStr, label: dateStr };
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, d ?? 1));
  const dayOfWeek = dt.getUTCDay(); // 0=Sun, 1=Mon...
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

  const mon = new Date(dt);
  mon.setUTCDate(dt.getUTCDate() + diffToMonday);
  const sun = new Date(mon);
  sun.setUTCDate(mon.getUTCDate() + 6);

  const toIsoDate = (date: Date) =>
    `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(
      date.getUTCDate()
    ).padStart(2, '0')}`;

  const fmtShort = (date: Date) =>
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'UTC',
      day: '2-digit',
      month: 'short',
    }).format(date);

  return {
    weekStart: toIsoDate(mon),
    weekEnd: toIsoDate(sun),
    label: `${fmtShort(mon)} – ${fmtShort(sun)}`,
  };
}

export interface WeekHoursSummary {
  weekStart: string;
  weekEnd: string;
  label: string;
  days: number;
  hours: number;
}

export function calculateWeeklyAndMonthlyHours(
  records: Array<{ date: string; checkIn: string | null; checkOut: string | null; totalHours?: number | null }>
): { weeks: WeekHoursSummary[]; monthlyHours: number } {
  const map = new Map<string, WeekHoursSummary>();
  let monthlyHours = 0;

  for (const r of records) {
    const { weekStart, weekEnd, label } = getWeekRangeForDate(r.date);
    const entryHours =
      typeof r.totalHours === 'number' && Number.isFinite(r.totalHours)
        ? r.totalHours
        : calculateTotalHours(r.checkIn, r.checkOut) ?? 0;

    monthlyHours += entryHours;

    const existing = map.get(weekStart);
    if (existing) {
      existing.days += 1;
      existing.hours = Math.round((existing.hours + entryHours) * 100) / 100;
    } else {
      map.set(weekStart, {
        weekStart,
        weekEnd,
        label,
        days: 1,
        hours: Math.round(entryHours * 100) / 100,
      });
    }
  }

  const weeks = Array.from(map.values()).sort((a, b) =>
    a.weekStart < b.weekStart ? -1 : 1
  );

  return {
    weeks,
    monthlyHours: Math.round(monthlyHours * 100) / 100,
  };
}

export function formatTime12h(timeStr: string | null): string {
  if (!timeStr || !TIME_PATTERN.test(timeStr)) return '—';
  const parts = timeStr.split(':');
  const h24 = Number(parts[0]);
  const mins = parts[1] ?? '00';
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${mins} ${period}`;
}

export function formatTimezoneLabel(tz: string): string {
  if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') {
    return 'IST (India · UTC+5:30)';
  }
  return tz;
}

export function getGoogleMapsUrl(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): string | null {
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  return `https://www.google.com/maps?q=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
}

export function formatCoords(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): string {
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return '—';
  }
  return `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
}

export function isSundayDate(dateStr: string): boolean {
  if (!isValidCalendarDate(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1)).getUTCDay() === 0;
}

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000; // Earth mean radius in meters
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function isWithinOfficeRadius(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
  radiusMeters = OFFICE_GEOFENCE_RADIUS_METERS
): { inside: boolean; distanceMeters: number } {
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return { inside: false, distanceMeters: Infinity };
  }
  const distanceMeters = calculateDistanceMeters(
    latitude,
    longitude,
    OFFICE_LATITUDE,
    OFFICE_LONGITUDE
  );
  return {
    inside: distanceMeters <= radiusMeters,
    distanceMeters: Math.round(distanceMeters),
  };
}

export function formatTimestamp12h(isoStr: string, tz = 'Asia/Kolkata'): string {
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return isoStr;
  }
}
