import ExcelJS from 'exceljs';
import {
  buildWeeklySummaryData,
  getModifiedDateKeysForRecord,
  resolveReportDates,
  type ExportSection,
} from './attendance';
import {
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

const YES_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFFBEB' },
};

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
    // 1. Attendance Report: ONLY User | Date | Check In | Check Out
    const ws = wb.addWorksheet('Attendance Report', {
      views: [{ state: 'frozen', ySplit: 3 }],
    });
    const headers = ['User', 'Date', 'Check In', 'Check Out'];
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
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1F2937' } };
      cell.fill = HEADER_FILL;
      cell.border = BORDER_HEADER;
      cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center' };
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
        const vals = [
          sanitizeSpreadsheetText(r.name),
          formatDisplayDate(r.date),
          r.checkIn ? formatTime12h(r.checkIn) : '—',
          r.checkOut ? formatTime12h(r.checkOut) : '—',
        ];
        vals.forEach((v, ci) => {
          const cell = row.getCell(ci + 1);
          cell.value = v;
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1F2937' } };
          cell.border = BORDER_LIGHT;
          cell.alignment = { vertical: 'middle', horizontal: ci === 0 ? 'left' : 'center' };
        });
        row.height = 19;
      });
    }

    ws.getColumn(1).width = 24;
    ws.getColumn(2).width = 18;
    ws.getColumn(3).width = 14;
    ws.getColumn(4).width = 14;
    applyPrintSetup(ws, 'portrait');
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
    // 4. Modified History: Date (left) x Names (top) with Yes / No + Total Edited Days row
    const ws = wb.addWorksheet('Modified History', {
      views: [{ state: 'frozen', xSplit: 1, ySplit: 3 }],
    });

    const userMap = new Map<string, { userId: string; name: string }>();
    const editedSet = new Set<string>();
    const editDates: string[] = [];

    for (const r of chronological) {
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
      new Set([...resolveReportDates(chronological, options.view, options.period), ...editDates])
    ).sort();
    const totalColCount = 1 + usersSorted.length;

    addTitleBlock(
      ws,
      totalColCount,
      `SAP GLAZING — Modified History (${options.period})`,
      subtitle
    );

    const headerRow = ws.getRow(3);
    const dateHeader = headerRow.getCell(1);
    dateHeader.value = 'Date';
    dateHeader.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1F2937' } };
    dateHeader.fill = HEADER_FILL;
    dateHeader.border = BORDER_HEADER;
    dateHeader.alignment = { vertical: 'middle', horizontal: 'left' };

    usersSorted.forEach((u, ui) => {
      const c = headerRow.getCell(2 + ui);
      c.value = sanitizeSpreadsheetText(u.name);
      c.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1F2937' } };
      c.fill = HEADER_FILL;
      c.border = BORDER_HEADER;
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });
    headerRow.height = 24;

    if (dates.length === 0 || usersSorted.length === 0) {
      ws.mergeCells(4, 1, 4, Math.max(totalColCount, 2));
      const emptyCell = ws.getCell(4, 1);
      emptyCell.value = 'No records found.';
      emptyCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF6B7280' } };
      emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
      ws.getRow(4).height = 24;
    } else {
      const editCounts = new Array<number>(usersSorted.length).fill(0);

      dates.forEach((dateStr, ri) => {
        const [yy, mm, dd] = dateStr.split('-').map(Number);
        const isSun =
          new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay() === 0;
        const row = ws.getRow(4 + ri);

        const dc = row.getCell(1);
        dc.value = formatDisplayDate(dateStr);
        dc.font = {
          name: 'Calibri',
          size: 9.5,
          bold: true,
          color: { argb: isSun ? 'FF2563EB' : 'FF1F2937' },
        };
        if (isSun) dc.fill = SUN_HEADER_FILL;
        dc.border = BORDER_LIGHT;
        dc.alignment = { vertical: 'middle', horizontal: 'left' };

        usersSorted.forEach((u, ui) => {
          const yes = editedSet.has(`${dateStr}|${u.userId}`);
          if (yes) editCounts[ui] = (editCounts[ui] ?? 0) + 1;
          const cell = row.getCell(2 + ui);
          cell.value = yes ? 'Yes' : 'No';
          cell.font = {
            name: 'Calibri',
            size: 9.5,
            bold: yes,
            color: { argb: yes ? 'FFB45309' : 'FF9CA3AF' },
          };
          if (yes) {
            cell.fill = YES_FILL;
          } else if (isSun) {
            cell.fill = SUN_CELL_FILL;
          }
          cell.border = BORDER_LIGHT;
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        });
        row.height = 18;
      });

      const lastDataRow = 4 + dates.length - 1;
      const footerRow = ws.getRow(4 + dates.length);
      const labelCell = footerRow.getCell(1);
      labelCell.value = 'Total Edited Days';
      labelCell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1E3A8A' } };
      labelCell.fill = TOTAL_FILL;
      labelCell.border = BORDER_HEADER;
      labelCell.alignment = { vertical: 'middle', horizontal: 'left' };

      usersSorted.forEach((_, ui) => {
        const letter = colIndexToLetter(2 + ui);
        const cell = footerRow.getCell(2 + ui);
        cell.value = {
          formula: `COUNTIF(${letter}4:${letter}${lastDataRow},"Yes")`,
          result: editCounts[ui] ?? 0,
        };
        cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1D4ED8' } };
        cell.fill = TOTAL_FILL;
        cell.border = BORDER_HEADER;
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });
      footerRow.height = 20;
    }

    ws.getColumn(1).width = 18;
    for (let ui = 0; ui < usersSorted.length; ui += 1) {
      ws.getColumn(2 + ui).width = Math.max(10, Math.min(18, (usersSorted[ui]?.name.length ?? 6) + 4));
    }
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
