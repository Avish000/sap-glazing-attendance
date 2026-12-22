'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';

const ENABLED_KEY = 'sap_notify_enabled';
const LAST_SENT_KEY = 'sap_notify_last_date';
const REMINDER_MINUTES_IST = 10 * 60 + 30; // 10:30 AM IST

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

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

async function showLocalFallbackNotification(today: string): Promise<void> {
  const title = 'SAP GLAZING';
  const options: NotificationOptions & {
    actions?: Array<{ action: string; title: string }>;
  } = {
    body: '10:30 AM ho gaya! Please check in karo ya On Leave mark karo.',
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
    // Fallback below
  }

  try {
    new Notification(title, {
      body: options.body,
      icon: options.icon,
      tag: options.tag,
    });
  } catch {
    // Ignore if blocked
  }
}

async function subscribeToWebPush(): Promise<boolean> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return false;
  }

  const keyRes = await fetch('/api/notifications/public-key', { cache: 'no-store' });
  if (!keyRes.ok) return false;
  const keyData = await keyRes.json().catch(() => ({}));
  if (!keyData?.configured || !keyData?.publicKey) {
    return false;
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const appServerKey = urlBase64ToUint8Array(keyData.publicKey);
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey.buffer.slice(
        appServerKey.byteOffset,
        appServerKey.byteOffset + appServerKey.byteLength
      ) as ArrayBuffer,
    });
  }

  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return false;
  }

  const saveRes = await fetch('/api/notifications/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      },
    }),
  });
  return saveRes.ok;
}

async function unsubscribeFromWebPush(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    await sub.unsubscribe();
    await fetch('/api/notifications/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    });
  } catch {
    // Non-fatal
  }
}

export function NotificationToggle() {
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  const checkFallbackReminder = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    if (localStorage.getItem(ENABLED_KEY) !== 'true') return;

    const { date, minutes } = getIstDateAndMinutes();
    const [yy, mm, dd] = date.split('-').map(Number);
    const isSunday =
      new Date(Date.UTC(yy ?? 2026, (mm ?? 1) - 1, dd ?? 1)).getUTCDay() === 0;
    if (isSunday) return;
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
      await showLocalFallbackNotification(date);
    } catch {
      // Retry on next interval
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    setSupported(true);

    const saved = localStorage.getItem(ENABLED_KEY) === 'true';
    const granted = Notification.permission === 'granted';
    const active = saved && granted;
    setEnabled(active);

    if (active) {
      // Keep push subscription synced to MongoDB for the currently signed-in user
      void subscribeToWebPush();
    }
  }, []);

  useEffect(() => {
    if (!supported || !enabled) return;

    void checkFallbackReminder();
    const interval = setInterval(() => {
      void checkFallbackReminder();
    }, 30_000);
    const onVisible = () => {
      void checkFallbackReminder();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [supported, enabled, checkFallbackReminder]);

  if (!supported) return null;

  async function handleToggle() {
    if (busy) return;

    if (enabled) {
      setBusy(true);
      try {
        await unsubscribeFromWebPush();
        localStorage.setItem(ENABLED_KEY, 'false');
        setEnabled(false);
      } finally {
        setBusy(false);
      }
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
        await subscribeToWebPush();
        void checkFallbackReminder();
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
          ? 'border-[#FF9419]/45 bg-[#FF9419]/15 text-[#FF9419] hover:bg-[#FF9419]/25'
          : 'border-white/15 bg-white/5 text-gray-200 hover:bg-white/10 hover:text-white'
      }`}
      title={
        enabled
          ? '10:30 AM phone notification ON (click to turn off)'
          : 'Turn on 10:30 AM phone notification (Check In / On Leave)'
      }
      aria-label={
        enabled
          ? 'Disable daily 10:30 AM phone notification'
          : 'Enable daily 10:30 AM phone notification'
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
