'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, X, RotateCcw } from 'lucide-react';
import { USER_ALLOWED_STATUSES, type AttendanceStatus } from '@/lib/constants';
import { formatDisplayDate, timeToMinutes } from '@/lib/datetime';
import type { AttendanceRecordDTO } from '@/lib/types';
import { Time12hPicker } from './Time12hPicker';

interface UserEditTimeModalProps {
  open: boolean;
  record: AttendanceRecordDTO | null;
  onClose: () => void;
  onSaved: (record: AttendanceRecordDTO) => void;
}

export function UserEditTimeModal({
  open,
  record,
  onClose,
  onSaved,
}: UserEditTimeModalProps) {
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [status, setStatus] = useState<AttendanceStatus>('Present');
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !record) return;
    setError('');
    setCheckIn(record.checkIn ?? '');
    setCheckOut(record.checkOut ?? '');
    setStatus(
      (USER_ALLOWED_STATUSES as readonly string[]).includes(record.status)
        ? record.status
        : 'Present'
    );
  }, [open, record]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !saving) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open || !record) return null;

  function captureCurrentLocation(): Promise<
    { latitude: number; longitude: number } | { error: string }
  > {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('geolocation' in navigator)) {
        resolve({
          error: 'Location is not supported by this browser.',
        });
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
                ? 'Location permission denied. Allow location access in your browser to modify attendance.'
                : 'Unable to fetch live location. On phones, GPS works over HTTPS (or localhost on PC).',
          });
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    });
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!record) return;
    setError('');

    if (checkIn && checkOut) {
      const start = timeToMinutes(checkIn);
      const end = timeToMinutes(checkOut);
      if (start !== null && end !== null && end < start) {
        setError('Check-out time cannot be earlier than check-in time.');
        return;
      }
    }

    setSaving(true);
    setLocating(true);
    const geo = await captureCurrentLocation();
    setLocating(false);

    if ('error' in geo) {
      setSaving(false);
      setError(`${geo.error} Changes were not saved until location is allowed.`);
      return;
    }

    try {
      const res = await fetch(`/api/attendance/${encodeURIComponent(record.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          checkIn: checkIn || null,
          checkOut: checkOut || null,
          status,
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
        setError(data.error || 'Could not save changes.');
        return;
      }
      onSaved(data.record as AttendanceRecordDTO);
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-time-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-lg border border-app-border bg-white shadow-sm max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between border-b border-app-border px-5 py-4">
          <div>
            <h3 id="edit-time-title" className="text-sm font-semibold text-app-text">
              Modify Details
            </h3>
            <p className="text-xs text-app-muted">{formatDisplayDate(record.date)}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-md p-1 text-app-muted hover:bg-gray-100 hover:text-app-text"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
            All changes are saved in entry history and visible to both you and the admin.
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="edit-checkin" className="text-xs font-medium text-app-text">
                  Check In
                </label>
                {checkIn && (
                  <button
                    type="button"
                    onClick={() => setCheckIn('')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-app-accent hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Clear
                  </button>
                )}
              </div>
              <Time12hPicker
                id="edit-checkin"
                value={checkIn}
                onChange={setCheckIn}
                disabled={saving}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="edit-checkout" className="text-xs font-medium text-app-text">
                  Check Out
                </label>
                {checkOut && (
                  <button
                    type="button"
                    onClick={() => setCheckOut('')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-app-accent hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Clear
                  </button>
                )}
              </div>
              <Time12hPicker
                id="edit-checkout"
                value={checkOut}
                onChange={setCheckOut}
                disabled={saving}
              />
            </div>
          </div>

          <div>
            <label htmlFor="edit-status" className="label-text">
              Status
            </label>
            <select
              id="edit-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as AttendanceStatus)}
              className="input-field"
            >
              {USER_ALLOWED_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-app-border pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {locating ? 'Locating...' : saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
