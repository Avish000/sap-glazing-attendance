import ExcelJS from 'exceljs';
import {
  buildWeeklySummaryData,
  resolveReportDates,
  type ExportSection,
} from './attendance';
import {
  formatCoords,
  formatDisplayDate,
  formatTime12h,
  formatTimestamp12h,
  getGoogleMapsUrl,
  getWeekRangeForDate,
} from './datetime';
import { sanitizeSpreadsheetText } from './security';
import type { AttendanceRecordDTO } from './types';

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const BORDER_LIGHT: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
  left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
  bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
  right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
};

const BORDER_HEADER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
  bottom: { style: 'medium', color: { argb: 'FFD1D5DB' } },
  right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
};

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF3F4F6' },
};

const SUN_HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFEFF6FF' },
};

const SUN_CELL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' },
};

const TOTAL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFEFF6FF' },
};

const STATUS_COLORS: Record<string, { bg: string; fg: string }> = {
  Present: { bg: 'FFECFDF5', fg: 'FF047857' },
  'Half-Day': { bg: 'FFEEF2FF', fg: 'FF4338CA' },
  WFH: { bg: 'FFEFF6FF', fg: 'FF1D4ED8' },
  'On Leave': { bg: 'FFFEF2F2', fg: 'FFB91C1C' },
};

function formatEditFieldLabel(field: string): string {
  if (field === 'checkIn') return 'Check In';
  if (field === 'checkOut') return 'Check Out';
  if (field === 'status') return 'Status';
  return field;
}

function formatEditChangeValue(field: string, value: string | null): string {
  if (!value) return '—';
  if (field === 'checkIn' || field === 'checkOut') return formatTime12h(value);
  return value;
}

function formatEditTimeOnly(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone || 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
      .format(new Date(iso))
      .toUpperCase();
  } catch {
    return iso;
  }
}

function formatEditDateKey(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function setLocationCell(
  cell: ExcelJS.Cell,
  lat: number | null | undefined,
  lng: number | null | undefined
) {
  const url = getGoogleMapsUrl(lat, lng);
  if (url) {
    cell.value = {
      text: formatCoords(lat, lng),
      hyperlink: url,
    };
    cell.font = {
      name: 'Calibri',
      size: 9.5,
      color: { argb: 'FF2563EB' },
      underline: true,
    };
  } else {
    cell.value = '—';
    cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF9CA3AF' } };
  }
  cell.border = BORDER_LIGHT;
  cell.alignment = { vertical: 'middle', horizontal: 'center' };
}

function colIndexToLetter(index1Based: number): string {
  let num = index1Based;
  let result = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    num = Math.floor((num - 1) / 26);
  }
  return result;
}

function addTitleBlock(
  ws: ExcelJS.Worksheet,
  colCount: number,
  title: string,
  subtitle: string
) {
  const safeCols = Math.max(colCount, 2);
  ws.mergeCells(1, 1, 1, safeCols);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF1F2937' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(1).height = 22;

  ws.mergeCells(2, 1, 2, safeCols);
  const subCell = ws.getCell(2, 1);
  subCell.value = subtitle;
  subCell.font = { name: 'Calibri', size: 9.5, italic: false, color: { argb: 'FF6B7280' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(2).height = 16;
}

function applyPrintSetup(
  ws: ExcelJS.Worksheet,
  orientation: 'portrait' | 'landscape'
) {
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: {
      left: 0.25,
      right: 0.25,
      top: 0.35,
      bottom: 0.35,
      header: 0.15,
      footer: 0.15,
    },
  };
}

export async function buildAttendanceExcelBuffer(
  records: AttendanceRecordDTO[],
  options: {
    view: 'weekly' | 'monthly' | 'all';
    section?: ExportSection;
    period: string;
    scopeLabel: string;
    timezone: string;
    isAdmin: boolean;
  }
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SAP GLAZING';
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;

  const generatedAt = formatTimestamp12h(new Date().toISOString(), options.timezone);
  const subtitle = `${options.scopeLabel} · Mon–Sat (Sunday Off) · Generated: ${generatedAt}`;
  const section: ExportSection = options.section ?? 'attendance';

  const chronological = [...records].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  if (options.isAdmin && section === 'attendance') {
    // 1. Attendance Report Excel: full details including Status & clickable Check-In / Check-Out Locations
    const ws = wb.addWorksheet('Attendance Report', {
      views: [{ state: 'frozen', ySplit: 3 }],
    });
    const headers = [
      'User',
      'Department',
      'Date',
      'Week (Mon-Sat)',
      'Check In',
      'Check Out',
      'Hours',
      'Status',
      'Check-In Location',
      'Check-Out Location',
    ];
    addTitleBlock(
      ws,
      headers.length,
      `SAP GLAZING — Attendance Report (${options.period})`,
      subtitle
    );

    const headerRow = ws.getRow(3);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1F2937' } };
      cell.fill = HEADER_FILL;
      cell.border = BORDER_HEADER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: i <= 1 ? 'left' : i === 6 ? 'right' : 'center',
      };
    });
    headerRow.height = 22;

    if (chronological.length === 0) {
      ws.mergeCells(4, 1, 4, headers.length);
      const emptyCell = ws.getCell(4, 1);
      emptyCell.value = 'No attendance records found.';
      emptyCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF6B7280' } };
      emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
      ws.getRow(4).height = 24;
    } else {
      chronological.forEach((r, idx) => {
        const row = ws.getRow(4 + idx);
        const week = getWeekRangeForDate(r.date);

        const cUser = row.getCell(1);
        cUser.value = sanitizeSpreadsheetText(r.name);
        cUser.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1F2937' } };
        cUser.border = BORDER_LIGHT;
        cUser.alignment = { vertical: 'middle', horizontal: 'left' };

        const cDept = row.getCell(2);
        cDept.value = sanitizeSpreadsheetText(r.roleDepartment);
        cDept.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF4B5563' } };
        cDept.border = BORDER_LIGHT;
        cDept.alignment = { vertical: 'middle', horizontal: 'left' };

        const cDate = row.getCell(3);
        cDate.value = formatDisplayDate(r.date);
        cDate.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1F2937' } };
        cDate.border = BORDER_LIGHT;
        cDate.alignment = { vertical: 'middle', horizontal: 'center' };

        const cWeek = row.getCell(4);
        cWeek.value = week.label;
        cWeek.font = { name: 'Calibri', size: 9, color: { argb: 'FF4B5563' } };
        cWeek.border = BORDER_LIGHT;
        cWeek.alignment = { vertical: 'middle', horizontal: 'center' };

        const cIn = row.getCell(5);
        cIn.value = r.checkIn ? formatTime12h(r.checkIn) : '—';
        cIn.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1F2937' } };
        cIn.border = BORDER_LIGHT;
        cIn.alignment = { vertical: 'middle', horizontal: 'center' };

        const cOut = row.getCell(6);
        cOut.value = r.checkOut ? formatTime12h(r.checkOut) : '—';
        cOut.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1F2937' } };
        cOut.border = BORDER_LIGHT;
        cOut.alignment = { vertical: 'middle', horizontal: 'center' };

        const cHours = row.getCell(7);
        if (typeof r.totalHours === 'number' && Number.isFinite(r.totalHours)) {
          cHours.value = Number(r.totalHours.toFixed(2));
          cHours.numFmt = '0.00';
          cHours.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1F2937' } };
        } else {
          cHours.value = '—';
          cHours.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF9CA3AF' } };
        }
        cHours.border = BORDER_LIGHT;
        cHours.alignment = { vertical: 'middle', horizontal: 'right' };

        const cStatus = row.getCell(8);
        cStatus.value = r.status;
        const stColor = STATUS_COLORS[r.status] ?? { bg: 'FFF3F4F6', fg: 'FF374151' };
        cStatus.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: stColor.fg } };
        cStatus.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: stColor.bg },
        };
        cStatus.border = BORDER_LIGHT;
        cStatus.alignment = { vertical: 'middle', horizontal: 'center' };

        setLocationCell(row.getCell(9), r.latitude, r.longitude);
        setLocationCell(row.getCell(10), r.checkOutLatitude, r.checkOutLongitude);
        row.height = 19;
      });
    }

    ws.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: 3, column: headers.length },
    };

    [18, 15, 16, 18, 11, 11, 9, 12, 20, 20].forEach((w, i) => {
      ws.getColumn(i + 1).width = w;
    });
    applyPrintSetup(ws, 'landscape');
  } else if (options.isAdmin && (section === 'summary' || section === 'hours')) {
    // 2 & 3. Monthly Summary / Weekly & Monthly Hours:
    // Name (left, up-to-down) x Dates (top) with numeric hours + right Total Hours (NO bottom total row)
    const sheetName = section === 'summary' ? 'Monthly Summary' : 'Weekly & Monthly Hours';
    const ws = wb.addWorksheet(sheetName, {
      views: [{ state: 'frozen', xSplit: 1, ySplit: 3 }],
    });

    const dates = resolveReportDates(chronological, options.view, options.period);
    const isSingleMonth = options.view === 'monthly' && /^\d{4}-\d{2}$/.test(options.period);
    const totalColCount = 1 + dates.length + 1;

    addTitleBlock(
      ws,
      totalColCount,
      `SAP GLAZING — ${sheetName} (${options.period})`,
      subtitle
    );

    const userMap = new Map<
      string,
      { userId: string; name: string; byDate: Map<string, number>; totalHours: number }
    >();
    for (const r of chronological) {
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

    // Header Row
    const headerRow = ws.getRow(3);
    const nameHeader = headerRow.getCell(1);
    nameHeader.value = 'Name';
    nameHeader.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1F2937' } };
    nameHeader.fill = HEADER_FILL;
    nameHeader.border = BORDER_HEADER;
    nameHeader.alignment = { vertical: 'middle', horizontal: 'left' };

    const sunFlags: boolean[] = [];
    dates.forEach((dateStr, di) => {
      const [yy, mm, dd] = dateStr.split('-').map(Number);
      const dow = new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay();
      const isSun = dow === 0;
      sunFlags.push(isSun);
      const dayLabel = isSingleMonth
        ? `${String(dd).padStart(2, '0')}\n${DAY_LETTERS[dow]}`
        : `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}\n${DAY_LETTERS[dow]}`;

      const c = headerRow.getCell(2 + di);
      c.value = dayLabel;
      c.font = {
        name: 'Calibri',
        size: 8.5,
        bold: true,
        color: { argb: isSun ? 'FF2563EB' : 'FF1F2937' },
      };
      c.fill = isSun ? SUN_HEADER_FILL : HEADER_FILL;
      c.border = BORDER_HEADER;
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });

    const totalHeader = headerRow.getCell(totalColCount);
    totalHeader.value = 'Total\nHours';
    totalHeader.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF1F2937' } };
    totalHeader.fill = HEADER_FILL;
    totalHeader.border = BORDER_HEADER;
    totalHeader.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    headerRow.height = 28;

    if (usersSorted.length === 0) {
      ws.mergeCells(4, 1, 4, totalColCount);
      const emptyCell = ws.getCell(4, 1);
      emptyCell.value = 'No attendance records found.';
      emptyCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF6B7280' } };
      emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
      ws.getRow(4).height = 24;
    } else {
      const firstDayLetter = colIndexToLetter(2);
      const lastDayLetter = dates.length > 0 ? colIndexToLetter(1 + dates.length) : null;

      usersSorted.forEach((u, ui) => {
        const rowNum = 4 + ui;
        const row = ws.getRow(rowNum);

        const nc = row.getCell(1);
        nc.value = sanitizeSpreadsheetText(u.name);
        nc.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1F2937' } };
        nc.border = BORDER_LIGHT;
        nc.alignment = { vertical: 'middle', horizontal: 'left' };

        dates.forEach((dateStr, di) => {
          const h = u.byDate.get(dateStr);
          const cell = row.getCell(2 + di);
          if (typeof h === 'number' && Number.isFinite(h)) {
            cell.value = Number(h.toFixed(2));
            cell.numFmt = '0.00';
            cell.font = { name: 'Calibri', size: 8.5, color: { argb: 'FF1F2937' } };
          } else {
            cell.value = '—';
            cell.font = { name: 'Calibri', size: 8.5, color: { argb: 'FFCBD5E1' } };
          }
          if (sunFlags[di]) cell.fill = SUN_CELL_FILL;
          cell.border = BORDER_LIGHT;
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        });

        const tc = row.getCell(totalColCount);
        if (lastDayLetter) {
          tc.value = {
            formula: `SUM(${firstDayLetter}${rowNum}:${lastDayLetter}${rowNum})`,
            result: Number(u.totalHours.toFixed(2)),
          };
        } else {
          tc.value = 0;
        }
        tc.numFmt = '0.00"h"';
        tc.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF2563EB' } };
        tc.fill = TOTAL_FILL;
        tc.border = BORDER_LIGHT;
        tc.alignment = { vertical: 'middle', horizontal: 'right' };
        row.height = 19;
      });
    }

    // Compact column widths for clean A4 landscape printing
    ws.getColumn(1).width = 16;
    for (let di = 0; di < dates.length; di += 1) {
      ws.getColumn(2 + di).width = isSingleMonth ? 5.2 : 7;
    }
    ws.getColumn(totalColCount).width = 9.5;
    applyPrintSetup(ws, 'landscape');
  } else if (options.isAdmin && section === 'history') {
    // 4. Modified History Excel: complete detailed date-wise log of every modification
    const ws = wb.addWorksheet('Modified History', {
      views: [{ state: 'frozen', ySplit: 3 }],
    });

    interface ModRow {
      editDateKey: string;
      editAt: string;
      userName: string;
      department: string;
      recordDate: string;
      fieldLabel: string;
      fromVal: string;
      toVal: string;
      editedBy: string;
      latitude: number | null;
      longitude: number | null;
    }

    const modRows: ModRow[] = [];
    for (const r of chronological) {
      for (const h of r.history || []) {
        if (h.action !== 'modified') continue;
        const editDateKey = formatEditDateKey(h.at, options.timezone);
        for (const c of h.changes || []) {
          if (c.field === 'notes') continue;
          modRows.push({
            editDateKey,
            editAt: h.at,
            userName: r.name,
            department: r.roleDepartment,
            recordDate: r.date,
            fieldLabel: formatEditFieldLabel(c.field),
            fromVal: formatEditChangeValue(c.field, c.from),
            toVal: formatEditChangeValue(c.field, c.to),
            editedBy: h.byName || r.name,
            latitude: typeof h.latitude === 'number' ? h.latitude : null,
            longitude: typeof h.longitude === 'number' ? h.longitude : null,
          });
        }
      }
    }

    // Sort chronologically by edit timestamp, then user name
    modRows.sort((a, b) => {
      if (a.editAt !== b.editAt) return a.editAt < b.editAt ? -1 : 1;
      return a.userName.localeCompare(b.userName);
    });

    const headers = [
      'Edit Date',
      'Edit Time',
      'User',
      'Department',
      'Record Date',
      'Field Modified',
      'From',
      'To',
      'Edited By',
      'Edit Location',
    ];

    addTitleBlock(
      ws,
      headers.length,
      `SAP GLAZING — Modified History (${options.period})`,
      subtitle
    );

    const headerRow = ws.getRow(3);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1F2937' } };
      cell.fill = HEADER_FILL;
      cell.border = BORDER_HEADER;
      cell.alignment = {
        vertical: 'middle',
        horizontal: i === 2 || i === 3 || i === 8 ? 'left' : 'center',
      };
    });
    headerRow.height = 22;

    if (modRows.length === 0) {
      ws.mergeCells(4, 1, 4, headers.length);
      const emptyCell = ws.getCell(4, 1);
      emptyCell.value = 'No modifications recorded for this period.';
      emptyCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF6B7280' } };
      emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
      ws.getRow(4).height = 24;
    } else {
      modRows.forEach((m, idx) => {
        const row = ws.getRow(4 + idx);

        const cEditDate = row.getCell(1);
        cEditDate.value = formatDisplayDate(m.editDateKey);
        cEditDate.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1F2937' } };
        cEditDate.border = BORDER_LIGHT;
        cEditDate.alignment = { vertical: 'middle', horizontal: 'center' };

        const cEditTime = row.getCell(2);
        cEditTime.value = formatEditTimeOnly(m.editAt, options.timezone);
        cEditTime.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF4B5563' } };
        cEditTime.border = BORDER_LIGHT;
        cEditTime.alignment = { vertical: 'middle', horizontal: 'center' };

        const cUser = row.getCell(3);
        cUser.value = sanitizeSpreadsheetText(m.userName);
        cUser.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1F2937' } };
        cUser.border = BORDER_LIGHT;
        cUser.alignment = { vertical: 'middle', horizontal: 'left' };

        const cDept = row.getCell(4);
        cDept.value = sanitizeSpreadsheetText(m.department);
        cDept.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF4B5563' } };
        cDept.border = BORDER_LIGHT;
        cDept.alignment = { vertical: 'middle', horizontal: 'left' };

        const cRecDate = row.getCell(5);
        cRecDate.value = formatDisplayDate(m.recordDate);
        cRecDate.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1F2937' } };
        cRecDate.border = BORDER_LIGHT;
        cRecDate.alignment = { vertical: 'middle', horizontal: 'center' };

        const cField = row.getCell(6);
        cField.value = m.fieldLabel;
        cField.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFB45309' } };
        cField.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFFBEB' },
        };
        cField.border = BORDER_LIGHT;
        cField.alignment = { vertical: 'middle', horizontal: 'center' };

        const cFrom = row.getCell(7);
        cFrom.value = m.fromVal;
        cFrom.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF6B7280' } };
        cFrom.border = BORDER_LIGHT;
        cFrom.alignment = { vertical: 'middle', horizontal: 'center' };

        const cTo = row.getCell(8);
        cTo.value = m.toVal;
        cTo.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1F2937' } };
        cTo.border = BORDER_LIGHT;
        cTo.alignment = { vertical: 'middle', horizontal: 'center' };

        const cBy = row.getCell(9);
        cBy.value = sanitizeSpreadsheetText(m.editedBy);
        cBy.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1F2937' } };
        cBy.border = BORDER_LIGHT;
        cBy.alignment = { vertical: 'middle', horizontal: 'left' };

        setLocationCell(row.getCell(10), m.latitude, m.longitude);
        row.height = 19;
      });
    }

    ws.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: 3, column: headers.length },
    };

    [16, 11, 16, 14, 16, 14, 12, 12, 16, 20].forEach((w, i) => {
      ws.getColumn(i + 1).width = w;
    });
    applyPrintSetup(ws, 'landscape');
  } else if (options.view === 'weekly') {
    // Non-admin weekly hours workbook
    const ws = wb.addWorksheet('Weekly Hours', {
      views: [{ state: 'frozen', ySplit: 3 }],
    });
    const headers = ['Name', 'Department', 'Week (Mon-Sat)', 'Days Logged', 'Weekly Hours', 'Total Hours'];
    addTitleBlock(
      ws,
      headers.length,
      `SAP GLAZING — Weekly Hours Report (${options.period})`,
      subtitle
    );

    const headerRow = ws.getRow(3);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1F2937' } };
      cell.fill = HEADER_FILL;
      cell.border = BORDER_HEADER;
      cell.alignment = { vertical: 'middle', horizontal: i >= 3 ? 'right' : 'left' };
    });
    headerRow.height = 22;

    let rowNum = 4;
    for (const u of buildWeeklySummaryData(chronological)) {
      for (const w of u.weeks) {
        const row = ws.getRow(rowNum);
        const values: (string | number)[] = [
          sanitizeSpreadsheetText(u.name),
          sanitizeSpreadsheetText(u.roleDepartment),
          w.label,
          w.days,
          Number(w.hours.toFixed(2)),
          Number(u.totalHours.toFixed(2)),
        ];
        values.forEach((v, ci) => {
          const cell = row.getCell(ci + 1);
          cell.value = v;
          if (ci >= 4) cell.numFmt = '0.00';
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1F2937' } };
          cell.border = BORDER_LIGHT;
          cell.alignment = { vertical: 'middle', horizontal: ci >= 3 ? 'right' : 'left' };
        });
        row.height = 19;
        rowNum += 1;
      }
    }

    [18, 16, 22, 12, 14, 14].forEach((w, i) => {
      ws.getColumn(i + 1).width = w;
    });
    applyPrintSetup(ws, 'landscape');
  } else {
    // Non-admin monthly attendance workbook (no Modified column)
    const ws = wb.addWorksheet('Attendance Report', {
      views: [{ state: 'frozen', ySplit: 3 }],
    });
    const headers = [
      'Name',
      'Department',
      'Date',
      'Week (Mon-Sat)',
      'Check In',
      'Check Out',
      'Hours',
      'Status',
      'Check-In Maps',
      'Check-Out Maps',
    ];
    addTitleBlock(
      ws,
      headers.length,
      `SAP GLAZING — Monthly Report (${options.period})`,
      subtitle
    );

    const headerRow = ws.getRow(3);
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1F2937' } };
      cell.fill = HEADER_FILL;
      cell.border = BORDER_HEADER;
      cell.alignment = { vertical: 'middle', horizontal: i === 6 ? 'right' : 'left' };
    });
    headerRow.height = 22;

    chronological.forEach((r, idx) => {
      const row = ws.getRow(4 + idx);
      const week = getWeekRangeForDate(r.date);
      const inMap = getGoogleMapsUrl(r.latitude, r.longitude);
      const outMap = getGoogleMapsUrl(r.checkOutLatitude, r.checkOutLongitude);
      const vals: (string | number)[] = [
        sanitizeSpreadsheetText(r.name),
        sanitizeSpreadsheetText(r.roleDepartment),
        formatDisplayDate(r.date),
        week.label,
        r.checkIn ? formatTime12h(r.checkIn) : '—',
        r.checkOut ? formatTime12h(r.checkOut) : '—',
        typeof r.totalHours === 'number' ? Number(r.totalHours.toFixed(2)) : '—',
        r.status,
        inMap ?? '',
        outMap ?? '',
      ];
      vals.forEach((v, ci) => {
        const cell = row.getCell(ci + 1);
        cell.value = v;
        if (ci === 6 && typeof v === 'number') cell.numFmt = '0.00';
        cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1F2937' } };
        cell.border = BORDER_LIGHT;
        cell.alignment = { vertical: 'middle', horizontal: ci === 6 ? 'right' : 'left' };
      });
      row.height = 19;
    });

    [18, 15, 17, 20, 12, 12, 10, 12, 34, 34].forEach((w, i) => {
      ws.getColumn(i + 1).width = w;
    });
    applyPrintSetup(ws, 'landscape');
  }

  const raw = await wb.xlsx.writeBuffer();
  return Buffer.from(raw);
}
