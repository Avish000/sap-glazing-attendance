'use client';

import { Calendar } from 'lucide-react';

export function formatMonthShort(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return '';
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, 1));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function MonthPill({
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
      className="relative inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-md border border-app-border bg-white px-2.5 text-xs cursor-pointer hover:bg-gray-50 focus-within:border-app-accent focus-within:ring-2 focus-within:ring-app-accent/20"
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
