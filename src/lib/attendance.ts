import type { StoredAttendance } from './store';
import type {
  AttendanceChangeItem,
  AttendanceHistoryEntry,
  AttendanceRecordDTO,
  SafeUser,
} from './types';
import {
  calculateWeeklyAndMonthlyHours,
  formatCoords,
  formatDisplayDate,
  formatTime12h,
  formatTimestamp12h,
  getGoogleMapsUrl,
  getWeekRangeForDate,
} from './datetime';
import { sanitizeCsvCell } from './security';

const MAX_HISTORY_ENTRIES = 50;

export function diffAttendanceFields(
  before: Pick<StoredAttendance, 'checkIn' | 'checkOut' | 'status' | 'notes'>,
  after: Pick<StoredAttendance, 'checkIn' | 'checkOut' | 'status' | 'notes'>
): AttendanceChangeItem[] {
  const changes: AttendanceChangeItem[] = [];
  if ((before.checkIn ?? null) !== (after.checkIn ?? null)) {
    changes.push({
      field: 'checkIn',
      from: before.checkIn ?? null,
      to: after.checkIn ?? null,
    });
  }
  if ((before.checkOut ?? null) !== (after.checkOut ?? null)) {
    changes.push({
      field: 'checkOut',
      from: before.checkOut ?? null,
      to: after.checkOut ?? null,
    });
  }
  if (before.status !== after.status) {
    changes.push({ field: 'status', from: before.status, to: after.status });
  }
  return changes;
}

export function appendHistory(
  existing: AttendanceHistoryEntry[] | undefined,
  actor: Pick<SafeUser, 'userId' | 'name' | 'role'>,
  action: AttendanceHistoryEntry['action'],
  reason: string,
  changes: AttendanceChangeItem[],
  timestamp = new Date(),
  coords?: { latitude?: number | null; longitude?: number | null }
): AttendanceHistoryEntry[] {
  const hasCoords =
    typeof coords?.latitude === 'number' &&
    Number.isFinite(coords.latitude) &&
    typeof coords?.longitude === 'number' &&
    Number.isFinite(coords.longitude);

  const entry: AttendanceHistoryEntry = {
    at: timestamp.toISOString(),
    by: actor.userId,
    byName: actor.name,
    byRole: actor.role,
    action,
    reason: reason.trim().slice(0, 200),
    ...(hasCoords
      ? {
          latitude: Math.round(coords!.latitude! * 1e6) / 1e6,
          longitude: Math.round(coords!.longitude! * 1e6) / 1e6,
        }
      : {}),
    changes,
  };
  const next = [...(Array.isArray(existing) ? existing : []), entry];
  return next.slice(-MAX_HISTORY_ENTRIES);
}

export function toAttendanceDTO(doc: StoredAttendance): AttendanceRecordDTO {
  const history = Array.isArray(doc.history) ? doc.history : [];
  const modifiedCount = history.filter((h) => h.action === 'modified').length;

  return {
    id: doc.id,
    userId: doc.userId,
    name: doc.name,
    roleDepartment: doc.roleDepartment,
    date: doc.date,
    checkIn: doc.checkIn ?? null,
    checkOut: doc.checkOut ?? null,
    totalHours: typeof doc.totalHours === 'number' ? doc.totalHours : null,
    status: doc.status,
    location: doc.location,
    areaNote: doc.areaNote ?? '',
    latitude:
      typeof doc.latitude === 'number' && Number.isFinite(doc.latitude)
        ? doc.latitude
        : null,
    longitude:
      typeof doc.longitude === 'number' && Number.isFinite(doc.longitude)
        ? doc.longitude
        : null,
    checkOutLatitude:
      typeof doc.checkOutLatitude === 'number' && Number.isFinite(doc.checkOutLatitude)
        ? doc.checkOutLatitude
        : null,
    checkOutLongitude:
      typeof doc.checkOutLongitude === 'number' && Number.isFinite(doc.checkOutLongitude)
        ? doc.checkOutLongitude
        : null,
    notes: doc.notes ?? '',
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    updatedBy: doc.updatedBy,
    modifiedCount,
    history,
  };
}

export function buildAttendanceCsv(records: AttendanceRecordDTO[]): string {
  const chronological = [...records].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const headers = [
    'Name',
    'Department',
    'Date',
    'Week (Mon-Sun)',
    'Check In',
    'Check Out',
    'Hours',
    'Status',
    'Check-In Latitude',
    'Check-In Longitude',
    'Check-In Google Maps Link',
    'Check-Out Latitude',
    'Check-Out Longitude',
    'Check-Out Google Maps Link',
  ];

  const lines = [headers.map(sanitizeCsvCell).join(',')];

  for (const r of chronological) {
    const week = getWeekRangeForDate(r.date);
    const inMapUrl = getGoogleMapsUrl(r.latitude, r.longitude);
    const outMapUrl = getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude);
    lines.push(
      [
        r.name,
        r.roleDepartment,
        r.date,
        week.label,
        r.checkIn ? formatTime12h(r.checkIn) : '',
        r.checkOut ? formatTime12h(r.checkOut) : '',
        typeof r.totalHours === 'number' ? r.totalHours.toFixed(2) : '',
        r.status,
        typeof r.latitude === 'number' ? r.latitude.toFixed(6) : '',
        typeof r.longitude === 'number' ? r.longitude.toFixed(6) : '',
        inMapUrl ?? '',
        typeof r.checkOutLatitude === 'number' ? r.checkOutLatitude.toFixed(6) : '',
        typeof r.checkOutLongitude === 'number' ? r.checkOutLongitude.toFixed(6) : '',
        outMapUrl ?? '',
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }

  return `${lines.join('\r\n')}\r\n`;
}

export function buildWeeklySummaryData(records: AttendanceRecordDTO[]) {
  const byUser = new Map<
    string,
    { userId: string; name: string; roleDepartment: string; items: AttendanceRecordDTO[] }
  >();

  for (const r of records) {
    const existing = byUser.get(r.userId);
    if (existing) {
      existing.items.push(r);
    } else {
      byUser.set(r.userId, {
        userId: r.userId,
        name: r.name,
        roleDepartment: r.roleDepartment,
        items: [r],
      });
    }
  }

  return Array.from(byUser.values())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((u) => {
      const { weeks, monthlyHours } = calculateWeeklyAndMonthlyHours(u.items);
      return {
        userId: u.userId,
        name: u.name,
        roleDepartment: u.roleDepartment,
        totalHours: monthlyHours,
        weeks,
      };
    });
}

export function buildWeeklySummaryCsv(records: AttendanceRecordDTO[]): string {
  const headers = [
    'Name',
    'Department',
    'Week (Mon-Sun)',
    'Days Logged',
    'Weekly Hours',
    'Total Hours',
  ];

  const lines = [headers.map(sanitizeCsvCell).join(',')];

  for (const u of buildWeeklySummaryData(records)) {
    for (const w of u.weeks) {
      lines.push(
        [
          u.name,
          u.roleDepartment,
          w.label,
          w.days,
          w.hours.toFixed(2),
          u.totalHours.toFixed(2),
        ]
          .map(sanitizeCsvCell)
          .join(',')
      );
    }
  }

  return `${lines.join('\r\n')}\r\n`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function statusPillHtml(status: string): string {
  const styles: Record<string, string> = {
    Present: 'background:#ECFDF5;color:#047857;border:1px solid #A7F3D0;',
    'Half-Day': 'background:#EEF2FF;color:#4338CA;border:1px solid #C7D2FE;',
    WFH: 'background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE;',
    'On Leave': 'background:#FEF2F2;color:#B91C1C;border:1px solid #FECACA;',
  };
  const css = styles[status] ?? 'background:#F3F4F6;color:#374151;border:1px solid #E5E7EB;';
  return `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;white-space:nowrap;${css}">${escapeHtml(status)}</span>`;
}

export type ExportSection = 'attendance' | 'summary' | 'hours' | 'history';

function resolveReportDates(
  records: AttendanceRecordDTO[],
  view: 'weekly' | 'monthly' | 'all',
  period: string
): string[] {
  if (view === 'monthly' && /^\d{4}-\d{2}$/.test(period)) {
    const [yStr, mStr] = period.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dates: string[] = [];
    for (let d = 1; d <= lastDay; d += 1) {
      dates.push(`${period}-${String(d).padStart(2, '0')}`);
    }
    return dates;
  }
  return Array.from(new Set(records.map((r) => r.date))).sort();
}

function getModifiedDateKeysForRecord(
  r: AttendanceRecordDTO,
  timezone: string
): Set<string> {
  const keys = new Set<string>();
  for (const h of r.history || []) {
    if (h.action !== 'modified') continue;
    const hasRealChange = (h.changes || []).some((c) => c.field !== 'notes');
    if (!hasRealChange) continue;
    try {
      const dateKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone || 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(h.at));
      keys.add(dateKey);
    } catch {
      // Ignore malformed timestamp
    }
  }
  return keys;
}

export function buildSimpleAdminAttendanceCsv(records: AttendanceRecordDTO[]): string {
  const chronological = [...records].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const lines = [['User', 'Date', 'Check In', 'Check Out'].map(sanitizeCsvCell).join(',')];
  for (const r of chronological) {
    lines.push(
      [
        r.name,
        formatDisplayDate(r.date),
        r.checkIn ? formatTime12h(r.checkIn) : '',
        r.checkOut ? formatTime12h(r.checkOut) : '',
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function buildHoursMatrixCsv(
  records: AttendanceRecordDTO[],
  view: 'weekly' | 'monthly' | 'all',
  period: string
): string {
  const dates = resolveReportDates(records, view, period);
  const userMap = new Map<
    string,
    { userId: string; name: string; byDate: Map<string, number>; totalHours: number }
  >();
  for (const r of records) {
    let entry = userMap.get(r.userId);
    if (!entry) {
      entry = { userId: r.userId, name: r.name, byDate: new Map(), totalHours: 0 };
      userMap.set(r.userId, entry);
    }
    if (typeof r.totalHours === 'number' && Number.isFinite(r.totalHours)) {
      entry.byDate.set(r.date, r.totalHours);
      entry.totalHours += r.totalHours;
    }
  }
  const usersSorted = Array.from(userMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const headers = ['Name', ...dates, 'Total Hours'];
  const lines = [headers.map(sanitizeCsvCell).join(',')];

  const dayTotals = new Array<number>(dates.length).fill(0);
  let grandTotal = 0;

  for (const u of usersSorted) {
    grandTotal += u.totalHours;
    const rowVals = dates.map((d, idx) => {
      const h = u.byDate.get(d);
      if (typeof h === 'number') {
        dayTotals[idx] = (dayTotals[idx] ?? 0) + h;
        return h.toFixed(2);
      }
      return '';
    });
    lines.push([u.name, ...rowVals, u.totalHours.toFixed(2)].map(sanitizeCsvCell).join(','));
  }

  if (usersSorted.length > 0) {
    lines.push(
      ['Total Hours', ...dayTotals.map((v) => (v > 0 ? v.toFixed(2) : '')), grandTotal.toFixed(2)]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function buildModifiedHistoryMatrixCsv(
  records: AttendanceRecordDTO[],
  view: 'weekly' | 'monthly' | 'all',
  period: string,
  timezone: string
): string {
  const userMap = new Map<string, { userId: string; name: string }>();
  const editedSet = new Set<string>();
  const editDates: string[] = [];

  for (const r of records) {
    if (!userMap.has(r.userId)) {
      userMap.set(r.userId, { userId: r.userId, name: r.name });
    }
    const modDates = getModifiedDateKeysForRecord(r, timezone);
    for (const d of modDates) {
      editedSet.add(`${d}|${r.userId}`);
      editDates.push(d);
    }
  }

  const usersSorted = Array.from(userMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const dates = Array.from(
    new Set([...resolveReportDates(records, view, period), ...editDates])
  ).sort();

  const lines = [['Date', ...usersSorted.map((u) => u.name)].map(sanitizeCsvCell).join(',')];
  const editCounts = new Array<number>(usersSorted.length).fill(0);

  for (const d of dates) {
    const cells = usersSorted.map((u, idx) => {
      const yes = editedSet.has(`${d}|${u.userId}`);
      if (yes) editCounts[idx] = (editCounts[idx] ?? 0) + 1;
      return yes ? 'Yes' : 'No';
    });
    lines.push([formatDisplayDate(d), ...cells].map(sanitizeCsvCell).join(','));
  }

  if (usersSorted.length > 0) {
    lines.push(['Total Edited Days', ...editCounts].map(sanitizeCsvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function buildAttendanceHtmlReport(
  records: AttendanceRecordDTO[],
  options: {
    view: 'weekly' | 'monthly' | 'all';
    section?: ExportSection;
    period: string;
    scopeLabel: string;
    timezone: string;
    showUserColumn: boolean;
  }
): string {
  const generatedAt = formatTimestamp12h(new Date().toISOString(), options.timezone);
  const activeSection: ExportSection = options.section ?? 'attendance';
  const titleText = options.showUserColumn
    ? activeSection === 'history'
      ? `SAP GLAZING — Modified History (${options.period})`
      : activeSection === 'summary'
        ? `SAP GLAZING — Monthly Summary (${options.period})`
        : activeSection === 'hours'
          ? `SAP GLAZING — Weekly & Monthly Hours (${options.period})`
          : `SAP GLAZING — Attendance Report (${options.period})`
    : options.view === 'weekly'
      ? `SAP GLAZING — Weekly Hours Report (${options.period})`
      : options.view === 'all'
        ? 'SAP GLAZING — All Report'
        : `SAP GLAZING — Monthly Report (${options.period})`;

  const weeklyUsers = buildWeeklySummaryData(records);
  const statusCounts = {
    Present: records.filter((r) => r.status === 'Present').length,
    'Half-Day': records.filter((r) => r.status === 'Half-Day').length,
    WFH: records.filter((r) => r.status === 'WFH').length,
    'On Leave': records.filter((r) => r.status === 'On Leave').length,
  };
  const grandTotalHours = weeklyUsers.reduce((sum, u) => sum + u.totalHours, 0);

  const summaryHtml = options.showUserColumn
    ? ''
    : `
    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Days Logged</div><div class="kpi-val">${records.length}</div></div>
      <div class="kpi"><div class="kpi-label" style="color:#2563EB;">Total Hours</div><div class="kpi-val">${grandTotalHours.toFixed(2)}h</div></div>
      <div class="kpi"><div class="kpi-label" style="color:#047857;">Present</div><div class="kpi-val">${statusCounts.Present}</div></div>
      <div class="kpi"><div class="kpi-label" style="color:#4338CA;">Half-Day</div><div class="kpi-val">${statusCounts['Half-Day']}</div></div>
      <div class="kpi"><div class="kpi-label" style="color:#1D4ED8;">WFH</div><div class="kpi-val">${statusCounts.WFH}</div></div>
      <div class="kpi"><div class="kpi-label" style="color:#B91C1C;">On Leave</div><div class="kpi-val">${statusCounts['On Leave']}</div></div>
    </div>`;

  const weeklyRows = weeklyUsers
    .flatMap((u) =>
      u.weeks.map(
        (w, i) => `
          <tr>
            ${options.showUserColumn ? `<td><strong>${escapeHtml(u.name)}</strong><div class="muted">${escapeHtml(u.roleDepartment)}</div></td>` : ''}
            <td>Week ${i + 1} · ${escapeHtml(w.label)}</td>
            <td class="num">${w.days}</td>
            <td class="num mono"><strong>${w.hours.toFixed(2)}h</strong></td>
            <td class="num mono">${i === 0 ? `<strong>${u.totalHours.toFixed(2)}h</strong>` : ''}</td>
          </tr>`
      )
    )
    .join('');

  const weeklyTableHtml =
    options.view === 'weekly'
      ? `
    <section class="card">
      <div class="section-head">Weekly Hours Breakdown (Mon – Sun)</div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              ${options.showUserColumn ? '<th>Name</th>' : ''}
              <th>Week (Mon – Sun)</th>
              <th class="num">Days</th>
              <th class="num">Weekly Hours</th>
              <th class="num">Total Hours</th>
            </tr>
          </thead>
          <tbody>
            ${weeklyRows || `<tr><td colspan="${options.showUserColumn ? 5 : 4}" class="empty">No records found for this period.</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>`
      : '';

  // Always print/export attendance rows in chronological ascending order (oldest -> newest)
  const chronologicalRecords = [...records].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  // Admin downloads: 4 dedicated minimal report formats matching the 4 /admin tabs
  if (options.showUserColumn) {
    const wrapPage = (tableHtml: string, maxWidth = '1280px') => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(titleText)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: #F7F8FA; color: #1F2937; font-family: 'Segoe UI Variable Text', 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif; font-size: 13px; line-height: 1.5; font-variant-numeric: tabular-nums; }
  .wrap { max-width: ${maxWidth}; margin: 0 auto; }
  .top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 12px; margin-bottom: 16px; }
  h1 { margin: 0; font-size: 20px; font-weight: 600; color: #1F2937; }
  .sub { margin: 4px 0 0; font-size: 12px; color: #6B7280; }
  .print-btn { border: 1px solid #2563EB; background: #2563EB; color: #FFFFFF; border-radius: 6px; padding: 7px 14px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .print-btn:hover { background: #1D4ED8; }
  .card { background: #FFFFFF; border: 1px solid #E5E7EB; border-radius: 8px; overflow: hidden; }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th { text-align: left; background: #F9FAFB; color: #1F2937; font-size: 11.5px; font-weight: 600; padding: 9px 12px; border-bottom: 1px solid #E5E7EB; border-right: 1px solid #F3F4F6; white-space: nowrap; }
  td { padding: 8px 12px; border-bottom: 1px solid #E5E7EB; border-right: 1px solid #F3F4F6; }
  th:last-child, td:last-child { border-right: none; }
  tr:last-child td { border-bottom: none; }
  .num { text-align: right; white-space: nowrap; }
  .ctr { text-align: center; white-space: nowrap; }
  .nowrap { white-space: nowrap; }
  .mono { font-variant-numeric: tabular-nums; }
  .muted { color: #9CA3AF; }
  .dept { color: #6B7280; font-size: 10.5px; font-weight: 400; margin-top: 1px; }
  .empty { text-align: center; color: #6B7280; padding: 24px; }
  .mx-table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
  .mx-name-th { width: 108px; min-width: 96px; max-width: 120px; position: sticky; left: 0; z-index: 2; background: #F9FAFB; border-right: 1px solid #E5E7EB; text-align: left; padding: 6px 8px; }
  .mx-name { width: 108px; min-width: 96px; max-width: 120px; position: sticky; left: 0; z-index: 1; background: #FFFFFF; border-right: 1px solid #E5E7EB; padding: 6px 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mx-day { text-align: center; padding: 4px 2px; min-width: 24px; font-size: 9.5px; }
  .mx-cell { text-align: center; padding: 5px 2px; font-size: 9.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .mx-total-th { text-align: right; width: 68px; min-width: 64px; background: #F9FAFB; border-left: 1px solid #E5E7EB; padding: 6px 8px; white-space: nowrap; font-size: 10px; }
  .mx-total { text-align: right; width: 68px; min-width: 64px; border-left: 1px solid #E5E7EB; padding: 6px 8px; font-weight: 600; color: #2563EB; white-space: nowrap; font-variant-numeric: tabular-nums; font-size: 10px; }
  .yes-pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #FFFBEB; color: #B45309; border: 1px solid #FDE68A; }
  .no-pill { color: #9CA3AF; font-size: 11.5px; }
  .footer { font-size: 11px; color: #6B7280; text-align: center; margin-top: 10px; }
  @page { size: A4 landscape; margin: 8mm; }
  @media print {
    body { background: #FFFFFF; padding: 0; font-size: 10px; }
    h1 { font-size: 15px; }
    .top { margin-bottom: 10px; }
    .print-btn { display: none; }
    .mx-table { font-size: 8.5px; table-layout: fixed; }
    .mx-name, .mx-name-th { position: static; width: 84px; min-width: 84px; max-width: 84px; padding: 4px 5px; font-size: 8.5px; }
    .mx-day { min-width: 0; padding: 3px 1px; font-size: 7.5px; }
    .mx-cell { padding: 4px 1px; font-size: 7.5px; }
    .mx-total, .mx-total-th { width: 54px; min-width: 54px; padding: 4px 5px; font-size: 8px; }
    .dept { font-size: 7.5px; }
  }
</style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <div>
        <h1>${escapeHtml(titleText)}</h1>
        <p class="sub">${escapeHtml(options.scopeLabel)} · Generated: ${escapeHtml(generatedAt)}</p>
      </div>
      <button type="button" class="print-btn" onclick="window.print()">Print / Save PDF</button>
    </div>
    <section class="card">
      <div class="table-wrap">
        ${tableHtml}
      </div>
    </section>
    <div class="footer">SAP GLAZING · Attendance Report</div>
  </div>
</body>
</html>`;

    // 1. Attendance Report download: ONLY User | Date | Check In | Check Out
    if (activeSection === 'attendance') {
      const rows =
        chronologicalRecords.length === 0
          ? '<tr><td colspan="4" class="empty">No attendance records found.</td></tr>'
          : chronologicalRecords
              .map(
                (r) => `
          <tr>
            <td><strong>${escapeHtml(r.name)}</strong><div class="dept">${escapeHtml(r.roleDepartment)}</div></td>
            <td class="nowrap"><strong>${escapeHtml(formatDisplayDate(r.date))}</strong></td>
            <td class="nowrap mono">${escapeHtml(formatTime12h(r.checkIn))}</td>
            <td class="nowrap mono">${escapeHtml(formatTime12h(r.checkOut))}</td>
          </tr>`
              )
              .join('');

      return wrapPage(
        `<table>
          <thead>
            <tr>
              <th>User</th>
              <th>Date</th>
              <th>Check In</th>
              <th>Check Out</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>`,
        '960px'
      );
    }

    // 2. Modified History download: Date (left) x Names (top) with Yes / No in each cell
    if (activeSection === 'history') {
      const userMap = new Map<string, { userId: string; name: string }>();
      const editedSet = new Set<string>();
      const editDates: string[] = [];

      for (const r of chronologicalRecords) {
        if (!userMap.has(r.userId)) {
          userMap.set(r.userId, { userId: r.userId, name: r.name });
        }
        const modDates = getModifiedDateKeysForRecord(r, options.timezone);
        for (const d of modDates) {
          editedSet.add(`${d}|${r.userId}`);
          editDates.push(d);
        }
      }

      const usersSorted = Array.from(userMap.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      );
      const dates = Array.from(
        new Set([...resolveReportDates(chronologicalRecords, options.view, options.period), ...editDates])
      ).sort();

      const headers = usersSorted
        .map((u) => `<th class="ctr">${escapeHtml(u.name)}</th>`)
        .join('');

      const editCounts = new Array<number>(usersSorted.length).fill(0);
      const rows =
        dates.length === 0 || usersSorted.length === 0
          ? `<tr><td colspan="${usersSorted.length + 1}" class="empty">No records found.</td></tr>`
          : dates
              .map((dateStr) => {
                const [yy, mm, dd] = dateStr.split('-').map(Number);
                const isSun =
                  new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay() === 0;
                const rowBg = isSun ? 'background:#F8FAFC;' : '';
                const dateStyle = isSun
                  ? 'background:#EFF6FF;color:#2563EB;font-weight:600;'
                  : 'font-weight:600;color:#1F2937;';

                const cells = usersSorted
                  .map((u, idx) => {
                    const yes = editedSet.has(`${dateStr}|${u.userId}`);
                    if (yes) editCounts[idx] = (editCounts[idx] ?? 0) + 1;
                    return `<td class="ctr" style="${rowBg}">${yes ? '<span class="yes-pill">Yes</span>' : '<span class="no-pill">No</span>'}</td>`;
                  })
                  .join('');

                return `
          <tr>
            <td class="nowrap" style="${dateStyle}border-right:1px solid #E5E7EB;">${escapeHtml(formatDisplayDate(dateStr))}</td>
            ${cells}
          </tr>`;
              })
              .join('');

      const footer =
        usersSorted.length > 0
          ? `<tfoot>
              <tr style="background:#EFF6FF;border-top:1.5px solid #BFDBFE;">
                <td class="nowrap" style="color:#1E3A8A;font-weight:700;border-right:1px solid #BFDBFE;">Total Edited Days</td>
                ${editCounts.map((c) => `<td class="ctr mono" style="color:#1D4ED8;font-weight:700;">${c}</td>`).join('')}
              </tr>
            </tfoot>`
          : '';

      return wrapPage(
        `<table>
          <thead>
            <tr>
              <th style="border-right:1px solid #E5E7EB;">Date</th>
              ${headers}
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          ${footer}
        </table>`
      );
    }

    // 3 & 4. Summary & Weekly/Monthly Hours download: Name (left, up-to-down) x Dates (top) with hours + Total Hours
    const dates = resolveReportDates(chronologicalRecords, options.view, options.period);
    const isSingleMonth = options.view === 'monthly' && /^\d{4}-\d{2}$/.test(options.period);
    const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

    const userMap = new Map<
      string,
      {
        userId: string;
        name: string;
        roleDepartment: string;
        byDate: Map<string, AttendanceRecordDTO>;
        totalHours: number;
      }
    >();
    for (const r of chronologicalRecords) {
      let entry = userMap.get(r.userId);
      if (!entry) {
        entry = {
          userId: r.userId,
          name: r.name,
          roleDepartment: r.roleDepartment,
          byDate: new Map(),
          totalHours: 0,
        };
        userMap.set(r.userId, entry);
      }
      entry.byDate.set(r.date, r);
      if (typeof r.totalHours === 'number' && Number.isFinite(r.totalHours)) {
        entry.totalHours += r.totalHours;
      }
    }

    const usersSorted = Array.from(userMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const dayTotals = new Map<string, number>();
    let totalAllHours = 0;
    for (const d of dates) dayTotals.set(d, 0);
    for (const u of usersSorted) {
      totalAllHours += u.totalHours;
      for (const d of dates) {
        const rec = u.byDate.get(d);
        if (rec && typeof rec.totalHours === 'number' && Number.isFinite(rec.totalHours)) {
          dayTotals.set(d, (dayTotals.get(d) ?? 0) + rec.totalHours);
        }
      }
    }

    const dateHeaders = dates
      .map((dateStr) => {
        const [yy, mm, dd] = dateStr.split('-').map(Number);
        const dow = new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay();
        const isSun = dow === 0;
        const label = isSingleMonth
          ? String(dd).padStart(2, '0')
          : `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}`;
        const sunStyle = isSun ? 'background:#EFF6FF;color:#2563EB;' : '';
        return `<th class="mx-day" style="${sunStyle}" title="${escapeHtml(formatDisplayDate(dateStr))}">${escapeHtml(label)}<div style="font-size:9px;font-weight:500;opacity:0.8;">${DAY_LETTERS[dow]}</div></th>`;
      })
      .join('');

    const rows =
      usersSorted.length === 0
        ? `<tr><td colspan="${dates.length + 2}" class="empty">No attendance records found.</td></tr>`
        : usersSorted
            .map((u) => {
              const cells = dates
                .map((dateStr) => {
                  const [yy, mm, dd] = dateStr.split('-').map(Number);
                  const isSun =
                    new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay() === 0;
                  const bg = isSun ? 'background:#F8FAFC;' : '';
                  const rec = u.byDate.get(dateStr);
                  if (rec && typeof rec.totalHours === 'number' && Number.isFinite(rec.totalHours)) {
                    return `<td class="mx-cell" style="${bg}color:#1F2937;font-weight:500;">${rec.totalHours.toFixed(2)}</td>`;
                  }
                  return `<td class="mx-cell" style="${bg}color:#CBD5E1;">—</td>`;
                })
                .join('');
              return `
          <tr>
            <td class="mx-name"><strong>${escapeHtml(u.name)}</strong><div class="dept">${escapeHtml(u.roleDepartment)}</div></td>
            ${cells}
            <td class="mx-total">${u.totalHours.toFixed(2)}h</td>
          </tr>`;
            })
            .join('');

    const footerCells = dates
      .map((dateStr) => {
        const val = dayTotals.get(dateStr) ?? 0;
        return `<td class="mx-cell" style="font-weight:600;color:${val > 0 ? '#1F2937' : '#CBD5E1'};">${val > 0 ? val.toFixed(2) : '—'}</td>`;
      })
      .join('');

    const footer =
      usersSorted.length > 0
        ? `<tfoot>
            <tr style="background:#EFF6FF;border-top:1.5px solid #BFDBFE;">
              <td class="mx-name" style="background:#EFF6FF;color:#1E3A8A;font-weight:700;">Total Hours</td>
              ${footerCells}
              <td class="mx-total" style="background:#DBEAFE;color:#1D4ED8;font-weight:700;">${totalAllHours.toFixed(2)}h</td>
            </tr>
          </tfoot>`
        : '';

    return wrapPage(
      `<table class="mx-table">
        <thead>
          <tr>
            <th class="mx-name-th">Name</th>
            ${dateHeaders}
            <th class="mx-total-th">Total Hours</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
        ${footer}
      </table>`,
      '1400px'
    );
  }

  const buildLocCell = (r: AttendanceRecordDTO): string => {
    const inMapUrl = getGoogleMapsUrl(r.latitude, r.longitude);
    const outMapUrl = getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude);
    const locParts: string[] = [];
    if (inMapUrl) {
      locParts.push(
        `<div><span class="muted">In:</span> <a href="${escapeHtml(inMapUrl)}" target="_blank" rel="noopener noreferrer" style="color:#2563EB;text-decoration:none;font-weight:500;">${escapeHtml(formatCoords(r.latitude, r.longitude))}</a></div>`
      );
    }
    if (outMapUrl) {
      locParts.push(
        `<div><span class="muted">Out:</span> <a href="${escapeHtml(outMapUrl)}" target="_blank" rel="noopener noreferrer" style="color:#2563EB;text-decoration:none;font-weight:500;">${escapeHtml(formatCoords(r.checkOutLatitude, r.checkOutLongitude))}</a></div>`
      );
    }
    return locParts.length > 0 ? locParts.join('') : '<span class="muted">—</span>';
  };

  let dailyRows = '';
  if (options.showUserColumn) {
    // Admin report: first "Date" column merged with rowspan so each date appears once in its own box
    const byDate = new Map<string, AttendanceRecordDTO[]>();
    for (const r of chronologicalRecords) {
      const group = byDate.get(r.date);
      if (group) group.push(r);
      else byDate.set(r.date, [r]);
    }

    dailyRows = Array.from(byDate.entries())
      .map(([dateKey, items]) =>
        items
          .map((r, idx) => {
            const hrsText =
              typeof r.totalHours === 'number' && Number.isFinite(r.totalHours)
                ? `${r.totalHours.toFixed(2)}h`
                : '—';
            const isLastInGroup = idx === items.length - 1;
            const rowBorder = isLastInGroup
              ? 'border-bottom:1.5px solid #D1D5DB;'
              : '';
            const dateCell =
              idx === 0
                ? `<td rowspan="${items.length}" class="nowrap" style="vertical-align:middle;background:#F9FAFB;border-right:1px solid #E5E7EB;border-bottom:1.5px solid #D1D5DB;font-weight:600;color:#1F2937;">${escapeHtml(formatDisplayDate(dateKey))}</td>`
                : '';
            return `
        <tr>
          ${dateCell}
          <td style="${rowBorder}"><strong>${escapeHtml(r.name)}</strong><div class="muted">${escapeHtml(r.roleDepartment)}</div></td>
          <td class="nowrap mono" style="${rowBorder}">${escapeHtml(formatTime12h(r.checkIn))}</td>
          <td class="nowrap mono" style="${rowBorder}">${escapeHtml(formatTime12h(r.checkOut))}</td>
          <td class="nowrap mono" style="${rowBorder}">${escapeHtml(hrsText)}</td>
          <td class="nowrap" style="${rowBorder}">${statusPillHtml(r.status)}</td>
          <td class="nowrap mono" style="${rowBorder}">${buildLocCell(r)}</td>
        </tr>`;
          })
          .join('')
      )
      .join('');
  } else {
    dailyRows = chronologicalRecords
      .map((r) => {
        const hrsText =
          typeof r.totalHours === 'number' && Number.isFinite(r.totalHours)
            ? `${r.totalHours.toFixed(2)}h`
            : '—';
        return `
        <tr>
          <td class="nowrap"><strong>${escapeHtml(formatDisplayDate(r.date))}</strong></td>
          <td class="nowrap mono">${escapeHtml(formatTime12h(r.checkIn))}</td>
          <td class="nowrap mono">${escapeHtml(formatTime12h(r.checkOut))}</td>
          <td class="nowrap mono">${escapeHtml(hrsText)}</td>
          <td class="nowrap">${statusPillHtml(r.status)}</td>
          <td class="nowrap mono">${buildLocCell(r)}</td>
        </tr>`;
      })
      .join('');
  }

  // Monthly matrix view: Name (left) | Dates of month (middle) | Working Hours (right) + bottom summation
  const monthlyMatrixHtml = (() => {
    if (options.view !== 'monthly') return '';

    let dates: string[] = [];
    if (/^\d{4}-\d{2}$/.test(options.period)) {
      const [yStr, mStr] = options.period.split('-');
      const year = Number(yStr);
      const month = Number(mStr);
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      for (let d = 1; d <= lastDay; d += 1) {
        dates.push(`${options.period}-${String(d).padStart(2, '0')}`);
      }
    } else {
      dates = Array.from(new Set(chronologicalRecords.map((r) => r.date))).sort();
    }

    const userMap = new Map<
      string,
      {
        userId: string;
        name: string;
        roleDepartment: string;
        byDate: Map<string, AttendanceRecordDTO>;
        totalHours: number;
      }
    >();
    for (const r of chronologicalRecords) {
      let entry = userMap.get(r.userId);
      if (!entry) {
        entry = {
          userId: r.userId,
          name: r.name,
          roleDepartment: r.roleDepartment,
          byDate: new Map(),
          totalHours: 0,
        };
        userMap.set(r.userId, entry);
      }
      entry.byDate.set(r.date, r);
      if (typeof r.totalHours === 'number' && Number.isFinite(r.totalHours)) {
        entry.totalHours += r.totalHours;
      }
    }

    const usersSorted = Array.from(userMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const dayTotals = new Map<string, number>();
    for (const d of dates) dayTotals.set(d, 0);
    for (const u of usersSorted) {
      for (const d of dates) {
        const rec = u.byDate.get(d);
        if (rec && typeof rec.totalHours === 'number' && Number.isFinite(rec.totalHours)) {
          dayTotals.set(d, (dayTotals.get(d) ?? 0) + rec.totalHours);
        }
      }
    }

    const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const isSingleMonth = /^\d{4}-\d{2}$/.test(options.period);

    const dateHeaders = dates
      .map((dateStr) => {
        const [yy, mm, dd] = dateStr.split('-').map(Number);
        const dow = new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay();
        const isSun = dow === 0;
        const label = isSingleMonth
          ? String(dd).padStart(2, '0')
          : `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}`;
        const sunStyle = isSun ? 'background:#EFF6FF;color:#2563EB;' : '';
        return `<th class="mx-day" style="${sunStyle}" title="${escapeHtml(formatDisplayDate(dateStr))}">${escapeHtml(label)}<div style="font-size:9px;font-weight:500;opacity:0.8;">${DAY_LETTERS[dow]}</div></th>`;
      })
      .join('');

    const bodyRows = usersSorted
      .map((u) => {
        const cells = dates
          .map((dateStr) => {
            const [yy, mm, dd] = dateStr.split('-').map(Number);
            const isSun =
              new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay() === 0;
            const rec = u.byDate.get(dateStr);
            const bg = isSun ? 'background:#F8FAFC;' : '';
            if (!rec) {
              return `<td class="mx-cell" style="${bg}color:#CBD5E1;">—</td>`;
            }
            if (typeof rec.totalHours === 'number' && Number.isFinite(rec.totalHours)) {
              return `<td class="mx-cell" style="${bg}color:#1F2937;font-weight:500;">${rec.totalHours.toFixed(2)}</td>`;
            }
            return `<td class="mx-cell" style="${bg}color:#CBD5E1;">—</td>`;
          })
          .join('');
        return `
          <tr>
            <td class="mx-name"><strong>${escapeHtml(u.name)}</strong><div class="muted">${escapeHtml(u.roleDepartment)}</div></td>
            ${cells}
            <td class="mx-total">${u.totalHours.toFixed(2)}h</td>
          </tr>`;
      })
      .join('');

    const footerCells = dates
      .map((dateStr) => {
        const val = dayTotals.get(dateStr) ?? 0;
        return `<td class="mx-cell" style="font-weight:600;color:${val > 0 ? '#1F2937' : '#CBD5E1'};">${val > 0 ? val.toFixed(1) : '—'}</td>`;
      })
      .join('');

    return `
    <section class="card">
      <div class="section-head">Monthly Summary (Name · Dates · Working Hours)</div>
      <div class="table-wrap">
        <table class="mx-table">
          <thead>
            <tr>
              <th class="mx-name-th">Name</th>
              ${dateHeaders}
              <th class="mx-total-th">Working Hours</th>
            </tr>
          </thead>
          <tbody>
            ${bodyRows || `<tr><td colspan="${dates.length + 2}" class="empty">No attendance records found for this month.</td></tr>`}
          </tbody>
          ${
            usersSorted.length > 0
              ? `<tfoot>
            <tr style="background:#EFF6FF;border-top:1.5px solid #BFDBFE;">
              <td class="mx-name" style="background:#EFF6FF;color:#1E3A8A;font-weight:600;">Total Hours</td>
              ${footerCells}
              <td class="mx-total" style="background:#DBEAFE;color:#1D4ED8;font-weight:700;">${grandTotalHours.toFixed(2)}h</td>
            </tr>
          </tfoot>`
              : ''
          }
        </table>
      </div>
    </section>`;
  })();

  const dailyTableHtml =
    options.view === 'weekly'
      ? ''
      : `
    <section class="card">
      <div class="section-head">Attendance Report Table</div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              ${options.showUserColumn ? '<th>Name</th>' : ''}
              <th>Check In</th>
              <th>Check Out</th>
              <th>Hours</th>
              <th>Status</th>
              <th>Location</th>
            </tr>
          </thead>
          <tbody>
            ${dailyRows || `<tr><td colspan="${options.showUserColumn ? 7 : 6}" class="empty">No attendance records found.</td></tr>`}
          </tbody>
          ${
            chronologicalRecords.length > 0
              ? `<tfoot>
            <tr style="background:#F9FAFB;font-weight:600;">
              <td colspan="${options.showUserColumn ? 4 : 3}" style="color:#6B7280;font-size:12px;">Total Hours</td>
              <td class="nowrap mono" style="color:#2563EB;">${grandTotalHours.toFixed(2)}h</td>
              <td colspan="2"></td>
            </tr>
          </tfoot>`
              : ''
          }
        </table>
      </div>
    </section>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(titleText)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: #F7F8FA; color: #1F2937; font-family: 'Segoe UI Variable Text', 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif; font-size: 13.5px; line-height: 1.5; font-variant-numeric: tabular-nums; }
  .wrap { max-width: ${options.view === 'monthly' ? '1360px' : '1080px'}; margin: 0 auto; }
  .top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 12px; margin-bottom: 18px; }
  h1 { margin: 0; font-size: 20px; font-weight: 600; color: #1F2937; }
  .sub { margin: 4px 0 0; font-size: 12px; color: #6B7280; }
  .print-btn { border: 1px solid #2563EB; background: #2563EB; color: #FFFFFF; border-radius: 6px; padding: 7px 14px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .print-btn:hover { background: #1D4ED8; }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 16px; }
  .kpi { background: #FFFFFF; border: 1px solid #E5E7EB; border-radius: 8px; padding: 12px 14px; }
  .kpi-label { font-size: 11px; font-weight: 600; color: #6B7280; }
  .kpi-val { margin-top: 4px; font-size: 20px; font-weight: 600; color: #1F2937; }
  .card { background: #FFFFFF; border: 1px solid #E5E7EB; border-radius: 8px; overflow: hidden; margin-bottom: 16px; }
  .section-head { padding: 12px 16px; background: #F7F8FA; border-bottom: 1px solid #E5E7EB; font-size: 12px; font-weight: 600; color: #1F2937; }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th { text-align: left; background: #F9FAFB; color: #6B7280; font-size: 11px; font-weight: 600; padding: 10px 12px; border-bottom: 1px solid #E5E7EB; border-right: 1px solid #F3F4F6; }
  td { padding: 10px 12px; border-bottom: 1px solid #E5E7EB; border-right: 1px solid #F3F4F6; vertical-align: top; }
  th:last-child, td:last-child { border-right: none; }
  tr:last-child td { border-bottom: none; }
  .num { text-align: right; white-space: nowrap; }
  .nowrap { white-space: nowrap; }
  .mono { font-variant-numeric: tabular-nums; font-size: 12.5px; }
  .muted { color: #6B7280; font-size: 11px; margin-top: 2px; }
  .small { font-size: 11.5px; min-width: 140px; }
  .mod-badge { display: inline-block; background: #FFFBEB; color: #92400E; border: 1px solid #FDE68A; border-radius: 999px; padding: 1px 7px; font-size: 10.5px; font-weight: 600; }
  .empty { text-align: center; color: #6B7280; padding: 24px; }
  .mx-table { width: 100%; border-collapse: collapse; font-size: 11px; }
  .mx-name-th { min-width: 130px; position: sticky; left: 0; z-index: 2; background: #F9FAFB; border-right: 1px solid #E5E7EB; }
  .mx-name { min-width: 130px; position: sticky; left: 0; z-index: 1; background: #FFFFFF; border-right: 1px solid #E5E7EB; padding: 7px 10px; white-space: nowrap; }
  .mx-day { text-align: center; padding: 5px 3px; min-width: 28px; font-size: 10.5px; }
  .mx-cell { text-align: center; padding: 6px 3px; font-size: 10.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .mx-total-th { text-align: right; min-width: 88px; background: #F9FAFB; border-left: 1px solid #E5E7EB; padding: 6px 10px; white-space: nowrap; }
  .mx-total { text-align: right; min-width: 88px; border-left: 1px solid #E5E7EB; padding: 7px 10px; font-weight: 600; color: #2563EB; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .footer { font-size: 11px; color: #6B7280; text-align: center; margin-top: 8px; }
  @page { size: landscape; margin: 10mm; }
  @media print {
    body { background: #FFFFFF; padding: 0; }
    .print-btn { display: none; }
    .card { break-inside: avoid; }
    .mx-name, .mx-name-th { position: static; }
  }
</style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <div>
        <h1>${escapeHtml(titleText)}</h1>
        <p class="sub">${escapeHtml(options.scopeLabel)} · Generated: ${escapeHtml(generatedAt)}</p>
      </div>
      <button type="button" class="print-btn" onclick="window.print()">Print / Save PDF</button>
    </div>
    ${summaryHtml}
    ${monthlyMatrixHtml}
    ${weeklyTableHtml}
    ${dailyTableHtml}
    <div class="footer">SAP GLAZING · Attendance Report</div>
  </div>
</body>
</html>`;
}
