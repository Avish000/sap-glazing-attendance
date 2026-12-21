'use client';

import { useEffect } from 'react';
import { ArrowRight, History, MapPin, X } from 'lucide-react';
import { formatCoords, formatTime12h, getGoogleMapsUrl } from '@/lib/datetime';
import type { AttendanceChangeItem, AttendanceRecordDTO } from '@/lib/types';

interface HistoryModalProps {
  open: boolean;
  record: AttendanceRecordDTO | null;
  timezone?: string;
  onClose: () => void;
}

const FIELD_LABELS: Record<AttendanceChangeItem['field'], string> = {
  checkIn: 'Check In',
  checkOut: 'Check Out',
  status: 'Status',
  notes: 'Note',
};

function formatChangeValue(field: AttendanceChangeItem['field'], val: string | null): string {
  if (val === null || val === '') return 'Empty';
  if (field === 'checkIn' || field === 'checkOut') {
    return formatTime12h(val);
  }
  return val;
}

function formatEditDate(isoStr: string, tz = 'Asia/Kolkata'): string {
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return isoStr;
  }
}

export function HistoryModal({ open, record, timezone = 'Asia/Kolkata', onClose }: HistoryModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !record) return null;

  // Flatten only actual modifications with the date and captured GPS for each edit
  const rows: Array<{
    change: AttendanceChangeItem;
    editedAt: string;
    latitude: number | null;
    longitude: number | null;
  }> = [];
  for (const item of record.history || []) {
    if (item.action !== 'modified') continue;
    for (const c of item.changes || []) {
      if (c.field === 'notes') continue;
      rows.push({
        change: c,
        editedAt: item.at,
        latitude: item.latitude ?? null,
        longitude: item.longitude ?? null,
      });
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-lg border border-app-border bg-white shadow-sm max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between gap-4 border-b border-app-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <History className="h-4 w-4 text-app-accent shrink-0" />
            <h3 id="history-modal-title" className="text-sm font-semibold text-app-text">
              Modified History
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-app-muted hover:bg-gray-100 hover:text-app-text"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5">
          {rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-app-muted">
              No modifications yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-app-border">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-app-border bg-app-bg text-xs font-medium text-app-muted">
                  <tr>
                    <th className="w-12 px-3 py-2.5">No</th>
                    <th className="px-3 py-2.5">Modified</th>
                    <th className="whitespace-nowrap px-3 py-2.5">Location</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-app-border">
                  {rows.map(({ change: c, editedAt, latitude, longitude }, idx) => {
                    const mapsUrl = getGoogleMapsUrl(latitude, longitude);
                    return (
                      <tr key={`${c.field}-${editedAt}-${idx}`}>
                        <td className="px-3 py-2.5 font-mono text-xs text-app-muted">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-app-text">
                              {FIELD_LABELS[c.field]}:
                            </span>
                            <span className="font-mono text-app-muted line-through">
                              {formatChangeValue(c.field, c.from)}
                            </span>
                            <ArrowRight className="h-3 w-3 text-app-muted shrink-0" />
                            <span className="font-mono font-semibold text-app-text">
                              {formatChangeValue(c.field, c.to)}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                          {mapsUrl ? (
                            <a
                              href={mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-app-accent hover:underline"
                              title="Open in Google Maps"
                            >
                              <MapPin className="h-3.5 w-3.5 shrink-0" />
                              {formatCoords(latitude, longitude)}
                            </a>
                          ) : (
                            <span className="text-app-muted">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right text-xs text-app-muted">
                          {formatEditDate(editedAt, timezone)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-app-border px-5 py-3 bg-app-bg/60 rounded-b-lg">
          <button type="button" onClick={onClose} className="btn-secondary px-3 py-1.5 text-xs">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
