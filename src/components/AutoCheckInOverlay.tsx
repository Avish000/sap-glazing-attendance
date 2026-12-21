'use client';

import { useEffect } from 'react';
import { Check } from 'lucide-react';
import { formatDisplayDate, formatTime12h } from '@/lib/datetime';

interface AutoCheckInOverlayProps {
  open: boolean;
  date: string;
  checkInTime: string | null;
  distanceMeters?: number | null;
  onClose: () => void;
}

export function AutoCheckInOverlay({
  open,
  date,
  checkInTime,
  distanceMeters,
  onClose,
}: AutoCheckInOverlayProps) {
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(onClose, 6000);
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' || e.key === 'Enter') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="auto-checkin-title"
      onClick={onClose}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-emerald-600 px-6 text-center text-white"
    >
      <div className="flex h-32 w-32 items-center justify-center rounded-full bg-white shadow-lg sm:h-40 sm:w-40">
        <Check className="h-20 w-20 text-emerald-600 sm:h-24 sm:w-24" strokeWidth={3} />
      </div>

      <h2
        id="auto-checkin-title"
        className="mt-8 text-3xl font-bold tracking-tight sm:text-5xl"
      >
        Checked In!
      </h2>

      <p className="mt-3 text-base font-medium text-emerald-50 sm:text-lg">
        {checkInTime ? `Auto Check-In at ${formatTime12h(checkInTime)}` : 'Auto Check-In Complete'}
      </p>

      <p className="mt-1 text-sm text-emerald-100">
        {formatDisplayDate(date)}
        {typeof distanceMeters === 'number' && Number.isFinite(distanceMeters)
          ? ` · ${distanceMeters}m from office`
          : ''}
      </p>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="mt-8 rounded-lg bg-white px-8 py-3 text-sm font-semibold text-emerald-700 shadow-sm hover:bg-emerald-50 focus:outline-none focus:ring-2 focus:ring-white/80"
      >
        OK
      </button>
    </div>
  );
}
