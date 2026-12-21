'use client';

import { useEffect, useState } from 'react';
import { TIME_PATTERN } from '@/lib/constants';

interface Time12hPickerProps {
  id: string;
  value: string; // 24-hour "HH:mm" or ""
  onChange: (value: string) => void;
  disabled?: boolean;
}

function parse24To12(val: string): { text: string; period: 'AM' | 'PM' } {
  if (!val || !TIME_PATTERN.test(val)) {
    return { text: '', period: 'AM' };
  }
  const [hStr, mStr] = val.split(':');
  const h24 = Number(hStr);
  const period: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return {
    text: `${String(h12).padStart(2, '0')}:${mStr ?? '00'}`,
    period,
  };
}

function format12To24(text: string, period: 'AM' | 'PM'): string | null {
  const cleaned = text.trim();
  if (!cleaned) return '';

  const match = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;

  const h12 = Number(match[1]);
  const mins = Number(match[2]);
  if (h12 < 1 || h12 > 12 || mins < 0 || mins > 59) {
    return null;
  }

  let h24 = h12;
  if (period === 'AM') {
    h24 = h12 === 12 ? 0 : h12;
  } else {
    h24 = h12 === 12 ? 12 : h12 + 12;
  }
  return `${String(h24).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function Time12hPicker({ id, value, onChange, disabled = false }: Time12hPickerProps) {
  const initial = parse24To12(value);
  const [text, setText] = useState(initial.text);
  const [period, setPeriod] = useState<'AM' | 'PM'>(initial.period);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    const parsed = parse24To12(value);
    setText(parsed.text);
    setPeriod(parsed.period);
    setInvalid(false);
  }, [value]);

  function handleTextChange(raw: string) {
    let next = raw.replace(/[^\d:]/g, '');
    if (!next.includes(':') && next.length >= 3) {
      next = `${next.slice(0, 2)}:${next.slice(2, 4)}`;
    }
    if (next.length > 5) {
      next = next.slice(0, 5);
    }

    setText(next);

    if (!next.trim()) {
      setInvalid(false);
      onChange('');
      return;
    }

    const converted = format12To24(next, period);
    if (converted !== null) {
      setInvalid(false);
      onChange(converted);
    } else if (next.length === 5) {
      setInvalid(true);
    } else {
      setInvalid(false);
    }
  }

  function handleBlur() {
    if (!text.trim()) {
      setInvalid(false);
      return;
    }
    const match = text.trim().match(/^(\d{1,2}):(\d{1,2})$/);
    if (match) {
      const normalized = `${match[1]!.padStart(2, '0')}:${match[2]!.padStart(2, '0')}`;
      const converted = format12To24(normalized, period);
      if (converted !== null) {
        setText(normalized);
        setInvalid(false);
        onChange(converted);
        return;
      }
    }
    setInvalid(format12To24(text, period) === null);
  }

  function handlePeriodChange(nextPeriod: 'AM' | 'PM') {
    setPeriod(nextPeriod);
    if (!text.trim()) return;
    const converted = format12To24(text, nextPeriod);
    if (converted !== null) {
      setInvalid(false);
      onChange(converted);
    }
  }

  return (
    <div className="space-y-1">
      <div
        className={`flex items-center rounded-md border bg-white transition-colors ${
          invalid
            ? 'border-red-400 focus-within:border-red-500 focus-within:ring-2 focus-within:ring-red-200'
            : 'border-app-border focus-within:border-app-accent focus-within:ring-2 focus-within:ring-app-accent/20'
        } ${disabled ? 'bg-gray-50 text-app-muted' : ''}`}
      >
        <input
          id={id}
          type="text"
          inputMode="numeric"
          placeholder="09:30"
          maxLength={5}
          value={text}
          disabled={disabled}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={handleBlur}
          className="w-full min-w-0 bg-transparent px-3 py-2 font-mono text-sm text-app-text placeholder:text-app-muted focus:outline-none disabled:text-app-muted"
          aria-label="Time in HH:MM format (1 to 12)"
          aria-invalid={invalid}
        />

        <div className="h-5 w-px bg-app-border shrink-0" aria-hidden="true" />

        <select
          value={period}
          disabled={disabled}
          onChange={(e) => handlePeriodChange(e.target.value as 'AM' | 'PM')}
          className="bg-transparent px-2.5 py-2 text-xs font-semibold text-app-text focus:outline-none cursor-pointer shrink-0 disabled:cursor-not-allowed disabled:text-app-muted"
          aria-label="AM or PM"
        >
          <option value="AM">AM</option>
          <option value="PM">PM</option>
        </select>
      </div>
      {invalid && (
        <p className="text-[11px] text-red-600">Use 01:00 to 12:59 (e.g. 09:30).</p>
      )}
    </div>
  );
}
