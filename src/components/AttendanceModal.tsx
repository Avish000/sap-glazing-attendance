'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { X, AlertCircle, RotateCcw } from 'lucide-react';
import { ATTENDANCE_STATUSES, type AttendanceStatus } from '@/lib/constants';
import { timeToMinutes } from '@/lib/datetime';
import type { AttendanceRecordDTO, SafeUser } from '@/lib/types';
import { Time12hPicker } from './Time12hPicker';

interface AttendanceModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  record: AttendanceRecordDTO | null;
  users: SafeUser[];
  defaultDate: string;
  onClose: () => void;
  onSaved: (record: AttendanceRecordDTO) => void;
}

export function AttendanceModal({
  open,
  mode,
  record,
  users,
  defaultDate,
  onClose,
  onSaved,
}: AttendanceModalProps) {
  const [userId, setUserId] = useState('');
  const [date, setDate] = useState(defaultDate);
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [status, setStatus] = useState<AttendanceStatus>('Present');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (mode === 'edit' && record) {
      setUserId(record.userId);
      setDate(record.date);
      setCheckIn(record.checkIn ?? '');
      setCheckOut(record.checkOut ?? '');
      setStatus(
        (ATTENDANCE_STATUSES as readonly string[]).includes(record.status)
          ? record.status
          : 'Present'
      );
    } else {
      setUserId(users[0]?.userId ?? '');
      setDate(defaultDate);
      setCheckIn('09:30');
      setCheckOut('');
      setStatus('Present');
    }
  }, [open, mode, record, users, defaultDate]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !saving) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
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
    try {
      const endpoint =
        mode === 'edit' && record
          ? `/api/attendance/${encodeURIComponent(record.id)}`
          : '/api/attendance';
      const method = mode === 'edit' ? 'PATCH' : 'POST';

      const payload =
        mode === 'edit'
          ? {
              checkIn: checkIn || null,
              checkOut: checkOut || null,
              status,
            }
          : {
              userId,
              date,
              checkIn: checkIn || null,
              checkOut: checkOut || null,
              status,
              location: 'Office',
              areaNote: '',
              notes: '',
            };

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not save attendance record.');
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
      aria-labelledby="attendance-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-lg border border-app-border bg-white shadow-sm max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-app-border px-5 py-4">
          <h3 id="attendance-modal-title" className="text-sm font-semibold text-app-text">
            {mode === 'edit' ? 'Modify Details' : 'Add Entry'}
          </h3>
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="modal-user" className="label-text">
                Name
              </label>
              {mode === 'edit' && record ? (
                <input
                  id="modal-user"
                  type="text"
                  value={record.name}
                  disabled
                  className="input-field"
                />
              ) : (
                <select
                  id="modal-user"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  className="input-field"
                  required
                >
                  {users.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label htmlFor="modal-date" className="label-text">
                Date
              </label>
              <input
                id="modal-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={mode === 'edit'}
                className="input-field"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="modal-checkin" className="text-xs font-medium text-app-text">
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
                id="modal-checkin"
                value={checkIn}
                onChange={setCheckIn}
                disabled={saving}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="modal-checkout" className="text-xs font-medium text-app-text">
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
                id="modal-checkout"
                value={checkOut}
                onChange={setCheckOut}
                disabled={saving}
              />
            </div>
          </div>

          <div>
            <label htmlFor="modal-status" className="label-text">
              Status
            </label>
            <select
              id="modal-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as AttendanceStatus)}
              className="input-field"
            >
              {ATTENDANCE_STATUSES.map((s) => (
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
              {saving ? 'Saving...' : mode === 'edit' ? 'Save Changes' : 'Create Entry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
