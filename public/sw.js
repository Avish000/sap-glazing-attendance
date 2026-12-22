const CACHE_NAME = 'sap-glazing-pwa-v2';
const STATIC_ASSETS = [
  '/sap-logo.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API calls or authenticated dynamic responses
  if (url.pathname.startsWith('/api/')) return;

  // For navigations, always try the live network first; show a minimal offline fallback only if offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SAP GLAZING</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F7F8FA;color:#1F2937;font-family:Segoe UI,Roboto,sans-serif;padding:24px;text-align:center}.card{max-width:360px;background:#fff;border:1px solid #E5E7EB;border-radius:12px;padding:28px}.btn{margin-top:16px;padding:10px 18px;background:#2563EB;color:#fff;border:none;border-radius:6px;font-weight:600;cursor:pointer}</style></head><body><div class="card"><h2 style="margin:0 0 8px;font-size:18px">No Internet Connection</h2><p style="margin:0;font-size:13px;color:#6B7280">Please connect to the internet to check in, check out, or view attendance.</p><button class="btn" onclick="location.reload()">Try Again</button></div></body></html>',
            {
              status: 503,
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            }
          )
      )
    );
    return;
  }

  // Cache-first for static brand icons & Next static chunks
  const isStaticAsset =
    STATIC_ASSETS.includes(url.pathname) || url.pathname.startsWith('/_next/static/');
  if (!isStaticAsset) return;

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
    )
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    event.action === 'on_leave'
      ? '/checkin?action=on_leave'
      : '/checkin';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
      for (const client of clientsArr) {
        if ('focus' in client && client.url.startsWith(self.location.origin)) {
          if ('navigate' in client) {
            client.navigate(targetUrl);
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'SAP GLAZING',
    body: '10:30 AM ho gaya! Please check in karo ya On Leave mark karo.',
    url: '/checkin',
    tag: 'sap-daily-reminder',
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: payload.tag || 'sap-daily-reminder',
      vibrate: [200, 100, 200],
      requireInteraction: true,
      actions: [
        { action: 'check_in', title: 'Check In' },
        { action: 'on_leave', title: 'On Leave' },
      ],
      data: { url: payload.url || '/checkin' },
    })
  );
});
