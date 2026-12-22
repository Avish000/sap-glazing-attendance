'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';

const ENABLED_KEY = 'sap_notify_enabled';
const LAST_SENT_KEY = 'sap_notify_last_date';
const REMINDER_MINUTES_IST = 10 * 60 + 30; // 10:30 AM IST

function getIstDateAndMinutes(): { date: string; minutes: number } {
  const now = new Date();
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const hh = Number(timeParts.find((p) => p.type === 'hour')?.value ?? '0');
  const mm = Number(timeParts.find((p) => p.type === 'minute')?.value ?? '0');
  return { date, minutes: hh * 60 + mm };
}

async function showDailyReminderNotification(today: string): Promise<void> {
  const title = 'SAP GLAZING — Attendance Reminder';
  const options: NotificationOptions & {
    actions?: Array<{ action: string; title: string }>;
  } = {
    body: "It's 10:30 AM. Please check in or mark On Leave for today.",
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: `sap-daily-reminder-${today}`,
    requireInteraction: true,
    actions: [
      { action: 'check_in', title: 'Check In' },
      { action: 'on_leave', title: 'On Leave' },
    ],
    data: { url: '/checkin' },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return;
      }
    }
  } catch {
    // Fall back to standard Notification API below
  }

  try {
    new Notification(title, {
      body: options.body,
      icon: options.icon,
      tag: options.tag,
    });
  } catch {
    // Ignore if platform blocks direct Notification constructor
  }
}

export function NotificationToggle() {
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  const checkAndSendReminder = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    if (localStorage.getItem(ENABLED_KEY) !== 'true') return;

    const { date, minutes } = getIstDateAndMinutes();
    if (minutes < REMINDER_MINUTES_IST) return;
    if (localStorage.getItem(LAST_SENT_KEY) === date) return;

    try {
      const res = await fetch(`/api/attendance?date=${encodeURIComponent(date)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      const records = Array.isArray(data.records) ? data.records : [];
      if (records.length > 0) {
        localStorage.setItem(LAST_SENT_KEY, date);
        return;
      }

      localStorage.setItem(LAST_SENT_KEY, date);
      await showDailyReminderNotification(date);
    } catch {
      // Retry on next interval if offline
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    setSupported(true);

    const saved = localStorage.getItem(ENABLED_KEY) === 'true';
    const granted = Notification.permission === 'granted';
    setEnabled(saved && granted);
  }, []);

  useEffect(() => {
    if (!supported || !enabled) return;

    void checkAndSendReminder();
    const interval = setInterval(() => {
      void checkAndSendReminder();
    }, 30_000);
    const onVisible = () => {
      void checkAndSendReminder();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [supported, enabled, checkAndSendReminder]);

  if (!supported) return null;

  async function handleToggle() {
    if (busy) return;

    if (enabled) {
      localStorage.setItem(ENABLED_KEY, 'false');
      setEnabled(false);
      return;
    }

    setBusy(true);
    try {
      let permission = Notification.permission;
      if (permission === 'default') {
        permission = await Notification.requestPermission();
      }
      if (permission === 'granted') {
        localStorage.setItem(ENABLED_KEY, 'true');
        setEnabled(true);
        void checkAndSendReminder();
      } else {
        localStorage.setItem(ENABLED_KEY, 'false');
        setEnabled(false);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleToggle()}
      disabled={busy}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
        enabled
          ? 'border-blue-200 bg-blue-50 text-app-accent hover:bg-blue-100'
          : 'border-app-border bg-white text-app-muted hover:bg-gray-50 hover:text-app-text'
      }`}
      title={
        enabled
          ? '10:30 AM reminder ON (click to turn off)'
          : 'Enable 10:30 AM check-in / leave reminder'
      }
      aria-label={
        enabled
          ? 'Disable daily 10:30 AM notification'
          : 'Enable daily 10:30 AM notification'
      }
    >
      {enabled ? (
        <Bell className="h-4 w-4 shrink-0" />
      ) : (
        <BellOff className="h-4 w-4 shrink-0" />
      )}
      <span className="hidden md:inline">{enabled ? 'Alerts On' : 'Alerts'}</span>
    </button>
  );
}
