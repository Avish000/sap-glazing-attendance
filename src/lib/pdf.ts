import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  buildWeeklySummaryData,
  getModifiedDateKeysForRecord,
  resolveReportDates,
  type ExportSection,
} from './attendance';
import {
  formatCoords,
  formatDisplayDate,
  formatTime12h,
  formatTimestamp12h,
} from './datetime';
import type { AttendanceRecordDTO } from './types';

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const STATUS_RGB: Record<string, [number, number, number]> = {
  Present: [4, 120, 87],
  'Half-Day': [67, 56, 202],
  WFH: [29, 78, 216],
  'On Leave': [185, 28, 28],
};

function addPdfHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
  marginX: number
): number {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(31, 41, 55);
  doc.text(title, marginX, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(107, 114, 128);
  doc.text(subtitle, marginX, 15.8);

  return 20;
}

function addPageFooters(doc: jsPDF, text: string) {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 128);
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.text(text, pageWidth / 2, pageHeight - 4, { align: 'center' });
    doc.text(`Page ${p} / ${totalPages}`, pageWidth - 6, pageHeight - 4, {
      align: 'right',
    });
  }
}

export function buildAttendancePdfBuffer(
  records: AttendanceRecordDTO[],
  options: {
    view: 'weekly' | 'monthly' | 'all';
    section?: ExportSection;
    period: string;
    scopeLabel: string;
    timezone: string;
    isAdmin: boolean;
  }
): Buffer {
  const section: ExportSection = options.section ?? 'attendance';
  const generatedAt = formatTimestamp12h(new Date().toISOString(), options.timezone);
  const subtitle = `${options.scopeLabel} | Mon-Sat (Sunday Off) | Generated: ${generatedAt}`;

  const chronological = [...records].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  if (options.isAdmin && section === 'attendance') {
    // 1. Admin Attendance Report PDF: clean User | Date | Check In | Check Out
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const startY = addPdfHeader(
      doc,
      `SAP GLAZING - Attendance Report (${options.period})`,
      subtitle,
      10
    );

    const body =
      chronological.length === 0
        ? [['No attendance records found.', '', '', '']]
        : chronological.map((r) => [
            `${r.name}\n${r.roleDepartment}`,
            formatDisplayDate(r.date),
            r.checkIn ? formatTime12h(r.checkIn) : '-',
            r.checkOut ? formatTime12h(r.checkOut) : '-',
          ]);

    autoTable(doc, {
      startY,
      margin: { left: 10, right: 10, bottom: 10 },
      head: [['User', 'Date', 'Check In', 'Check Out']],
      body,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8.5,
        cellPadding: { top: 2.5, right: 3, bottom: 2.5, left: 3 },
        textColor: [31, 41, 55],
        lineColor: [229, 231, 235],
        lineWidth: 0.2,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [243, 244, 246],
        textColor: [31, 41, 55],
        fontStyle: 'bold',
        fontSize: 8.8,
      },
      columnStyles: {
        0: { halign: 'left', cellWidth: 68 },
        1: { halign: 'center', cellWidth: 46 },
        2: { halign: 'center', cellWidth: 38 },
        3: { halign: 'center', cellWidth: 38 },
      },
    });

    addPageFooters(doc, 'SAP GLAZING - Attendance Report (Mon-Sat | Sunday Off)');
    return Buffer.from(doc.output('arraybuffer'));
  }

  if (options.isAdmin && (section === 'summary' || section === 'hours')) {
    // 2 & 3. Admin Monthly Summary / Weekly & Monthly Hours Matrix PDF (A4 landscape, compact Name & Total Hours)
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const titleLabel = section === 'summary' ? 'Monthly Summary' : 'Weekly & Monthly Hours';
    const marginX = 6;
    const startY = addPdfHeader(
      doc,
      `SAP GLAZING - ${titleLabel} (${options.period})`,
      subtitle,
      marginX
    );

    const dates = resolveReportDates(chronological, options.view, options.period);
    const isSingleMonth = options.view === 'monthly' && /^\d{4}-\d{2}$/.test(options.period);

    const userMap = new Map<
      string,
      { userId: string; name: string; roleDepartment: string; byDate: Map<string, number>; totalHours: number }
    >();
    for (const r of chronological) {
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
      if (typeof r.totalHours === 'number' && Number.isFinite(r.totalHours)) {
        entry.byDate.set(r.date, r.totalHours);
        entry.totalHours += r.totalHours;
      }
    }
    const usersSorted = Array.from(userMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const sunFlags: boolean[] = [];
    const dayHeaders = dates.map((dateStr) => {
      const [yy, mm, dd] = dateStr.split('-').map(Number);
      const dow = new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay();
      sunFlags.push(dow === 0);
      const top = isSingleMonth
        ? String(dd).padStart(2, '0')
        : `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}`;
      return `${top}\n${DAY_LETTERS[dow] ?? ''}`;
    });

    const head = [['Name', ...dayHeaders, 'Total\nHours']];
    const body =
      usersSorted.length === 0
        ? [['No attendance records found.', ...dates.map(() => ''), '']]
        : usersSorted.map((u) => [
            `${u.name}\n${u.roleDepartment}`,
            ...dates.map((d) => {
              const h = u.byDate.get(d);
              return typeof h === 'number' && Number.isFinite(h) ? h.toFixed(2) : '-';
            }),
            `${u.totalHours.toFixed(2)}h`,
          ]);

    const usableWidth = 297 - marginX * 2; // 285mm
    const nameWidth = 26;
    const totalWidth = 16;
    const dayWidth =
      dates.length > 0 ? Math.max(6.5, (usableWidth - nameWidth - totalWidth) / dates.length) : 10;
    const colStyles: Record<number, Record<string, unknown>> = {
      0: { halign: 'left', cellWidth: nameWidth, fontStyle: 'bold' },
    };
    dates.forEach((_, di) => {
      colStyles[1 + di] = { halign: 'center', cellWidth: dayWidth };
    });
    const totalColIdx = 1 + dates.length;
    colStyles[totalColIdx] = {
      halign: 'right',
      cellWidth: totalWidth,
      fontStyle: 'bold',
      textColor: [37, 99, 235],
    };

    autoTable(doc, {
      startY,
      margin: { left: marginX, right: marginX, bottom: 9 },
      head,
      body,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: dates.length > 20 ? 6.1 : 7.5,
        cellPadding: { top: 1.8, right: 0.6, bottom: 1.8, left: 0.6 },
        textColor: [31, 41, 55],
        lineColor: [229, 231, 235],
        lineWidth: 0.15,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [243, 244, 246],
        textColor: [31, 41, 55],
        fontStyle: 'bold',
        fontSize: dates.length > 20 ? 5.9 : 7.2,
        halign: 'center',
      },
      columnStyles: colStyles as Record<number, never>,
      didParseCell: (data) => {
        const ci = data.column.index;
        if (data.section === 'head' && ci === 0) {
          data.cell.styles.halign = 'left';
        }
        if (data.section === 'head' && ci === totalColIdx) {
          data.cell.styles.halign = 'right';
        }
        if (ci >= 1 && ci <= dates.length && sunFlags[ci - 1]) {
          if (data.section === 'head') {
            data.cell.styles.fillColor = [239, 246, 255];
            data.cell.styles.textColor = [37, 99, 235];
          } else {
            data.cell.styles.fillColor = [248, 250, 252];
          }
        }
        if (data.section === 'body' && ci >= 1 && ci <= dates.length && data.cell.raw === '-') {
          data.cell.styles.textColor = [203, 213, 225];
        }
        if (data.section === 'body' && ci === 0) {
          data.cell.styles.cellPadding = { top: 1.8, right: 1.2, bottom: 1.8, left: 1.6 };
        }
        if (data.section === 'body' && ci === totalColIdx) {
          data.cell.styles.cellPadding = { top: 1.8, right: 1.4, bottom: 1.8, left: 0.8 };
        }
      },
    });

    addPageFooters(doc, 'SAP GLAZING - Attendance Report (Mon-Sat | Sunday Off)');
    return Buffer.from(doc.output('arraybuffer'));
  }

  if (options.isAdmin && section === 'history') {
    // 4. Admin Modified History PDF: Date (left) x Names (top) with Yes / No + Total Edited Days
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const marginX = 8;
    const startY = addPdfHeader(
      doc,
      `SAP GLAZING - Modified History (${options.period})`,
      subtitle,
      marginX
    );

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

    const head = [['Date', ...usersSorted.map((u) => u.name)]];
    const editCounts = new Array<number>(usersSorted.length).fill(0);
    const sunRows: boolean[] = [];

    const body =
      dates.length === 0 || usersSorted.length === 0
        ? [['No records found.', ...usersSorted.map(() => '')]]
        : dates.map((dateStr) => {
            const [yy, mm, dd] = dateStr.split('-').map(Number);
            sunRows.push(
              new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay() === 0
            );
            const cells = usersSorted.map((u, idx) => {
              const yes = editedSet.has(`${dateStr}|${u.userId}`);
              if (yes) editCounts[idx] = (editCounts[idx] ?? 0) + 1;
              return yes ? 'Yes' : 'No';
            });
            return [formatDisplayDate(dateStr), ...cells];
          });

    const foot =
      usersSorted.length > 0
        ? [['Total Edited Days', ...editCounts.map(String)]]
        : undefined;

    autoTable(doc, {
      startY,
      margin: { left: marginX, right: marginX, bottom: 10 },
      head,
      body,
      foot,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: usersSorted.length > 10 ? 6.8 : 7.8,
        cellPadding: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 },
        textColor: [31, 41, 55],
        lineColor: [229, 231, 235],
        lineWidth: 0.15,
        halign: 'center',
        valign: 'middle',
      },
      headStyles: {
        fillColor: [243, 244, 246],
        textColor: [31, 41, 55],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: [239, 246, 255],
        textColor: [29, 78, 216],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { halign: 'left', fontStyle: 'bold', cellWidth: 32 },
      },
      didParseCell: (data) => {
        if (data.section === 'body') {
          const isSun = sunRows[data.row.index] ?? false;
          if (data.column.index === 0 && isSun) {
            data.cell.styles.fillColor = [239, 246, 255];
            data.cell.styles.textColor = [37, 99, 235];
          } else if (data.column.index > 0) {
            if (data.cell.raw === 'Yes') {
              data.cell.styles.fillColor = [255, 251, 235];
              data.cell.styles.textColor = [180, 83, 9];
              data.cell.styles.fontStyle = 'bold';
            } else {
              data.cell.styles.textColor = [156, 163, 175];
              if (isSun) data.cell.styles.fillColor = [248, 250, 252];
            }
          }
        }
        if (data.section === 'foot' && data.column.index === 0) {
          data.cell.styles.halign = 'left';
          data.cell.styles.textColor = [30, 58, 138];
        }
      },
    });

    addPageFooters(doc, 'SAP GLAZING - Modified History (Mon-Sat | Sunday Off)');
    return Buffer.from(doc.output('arraybuffer'));
  }

  // Non-admin User PDF (Weekly or Monthly Report — NO Modified column)
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const marginX = 10;
  const userTitle =
    options.view === 'weekly'
      ? `SAP GLAZING - Weekly Hours Report (${options.period})`
      : options.view === 'all'
        ? 'SAP GLAZING - All Report'
        : `SAP GLAZING - Monthly Report (${options.period})`;
  let curY = addPdfHeader(doc, userTitle, subtitle, marginX);

  const weeklyUsers = buildWeeklySummaryData(chronological);
  const grandTotalHours = weeklyUsers.reduce((sum, u) => sum + u.totalHours, 0);
  const kpis: Array<[string, string, [number, number, number]]> = [
    ['Days Logged', String(chronological.length), [31, 41, 55]],
    ['Total Hours', `${grandTotalHours.toFixed(2)}h`, [37, 99, 235]],
    ['Present', String(chronological.filter((r) => r.status === 'Present').length), [4, 120, 87]],
    ['Half-Day', String(chronological.filter((r) => r.status === 'Half-Day').length), [67, 56, 202]],
    ['WFH', String(chronological.filter((r) => r.status === 'WFH').length), [29, 78, 216]],
    ['On Leave', String(chronological.filter((r) => r.status === 'On Leave').length), [185, 28, 28]],
  ];

  autoTable(doc, {
    startY: curY,
    margin: { left: marginX, right: marginX },
    head: [kpis.map(([label]) => label)],
    body: [kpis.map(([, value]) => value)],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      halign: 'center',
      lineColor: [229, 231, 235],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [249, 250, 251],
      textColor: [107, 114, 128],
      fontSize: 7.5,
      fontStyle: 'bold',
      cellPadding: 1.8,
    },
    bodyStyles: {
      fontSize: 11,
      fontStyle: 'bold',
      cellPadding: 2.5,
    },
    didParseCell: (data) => {
      const k = kpis[data.column.index];
      if (k) data.cell.styles.textColor = k[2];
    },
  });

  curY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? curY) + 5;

  if (options.view === 'weekly') {
    const wRows = weeklyUsers.flatMap((u) =>
      u.weeks.map((w, i) => [
        `Week ${i + 1} | ${w.label}`,
        String(w.days),
        `${w.hours.toFixed(2)}h`,
        i === 0 ? `${u.totalHours.toFixed(2)}h` : '',
      ])
    );
    autoTable(doc, {
      startY: curY,
      margin: { left: marginX, right: marginX },
      head: [['Week (Mon - Sat)', 'Days', 'Weekly Hours', 'Total Hours']],
      body: wRows.length > 0 ? wRows : [['No records found for this period.', '', '', '']],
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8.5,
        cellPadding: 2.2,
        textColor: [31, 41, 55],
        lineColor: [229, 231, 235],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [243, 244, 246],
        textColor: [31, 41, 55],
        fontStyle: 'bold',
      },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right', fontStyle: 'bold' },
        3: { halign: 'right', fontStyle: 'bold', textColor: [37, 99, 235] },
      },
    });
    curY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? curY) + 5;
  }

  const rows =
    chronological.length === 0
      ? [['No attendance records found.', '', '', '', '', '']]
      : chronological.map((r) => {
          const locParts: string[] = [];
          if (typeof r.latitude === 'number' && typeof r.longitude === 'number') {
            locParts.push(`In: ${formatCoords(r.latitude, r.longitude)}`);
          }
          if (typeof r.checkOutLatitude === 'number' && typeof r.checkOutLongitude === 'number') {
            locParts.push(`Out: ${formatCoords(r.checkOutLatitude, r.checkOutLongitude)}`);
          }
          return [
            formatDisplayDate(r.date),
            r.checkIn ? formatTime12h(r.checkIn) : '-',
            r.checkOut ? formatTime12h(r.checkOut) : '-',
            typeof r.totalHours === 'number' ? `${r.totalHours.toFixed(2)}h` : '-',
            r.status,
            locParts.length > 0 ? locParts.join('\n') : '-',
          ];
        });

  autoTable(doc, {
    startY: curY,
    margin: { left: marginX, right: marginX, bottom: 10 },
    head: [['Date', 'Check In', 'Check Out', 'Hours', 'Status', 'Location']],
    body: rows,
    foot:
      chronological.length > 0
        ? [['Total Hours', '', '', `${grandTotalHours.toFixed(2)}h`, '', '']]
        : undefined,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      cellPadding: 2.2,
      textColor: [31, 41, 55],
      lineColor: [229, 231, 235],
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [243, 244, 246],
      textColor: [31, 41, 55],
      fontStyle: 'bold',
    },
    footStyles: {
      fillColor: [239, 246, 255],
      textColor: [37, 99, 235],
      fontStyle: 'bold',
    },
    columnStyles: {
      3: { halign: 'right', fontStyle: 'bold' },
      4: { halign: 'center', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 4) {
        const rgb = STATUS_RGB[String(data.cell.raw)];
        if (rgb) data.cell.styles.textColor = rgb;
      }
    },
  });

  addPageFooters(doc, 'SAP GLAZING - Attendance Report (Mon-Sat | Sunday Off)');
  return Buffer.from(doc.output('arraybuffer'));
}
