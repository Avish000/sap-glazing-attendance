# SAP GLAZING (v1)

Simple, secure, mobile-friendly office attendance PWA built with Next.js 15 (App Router), TypeScript, Tailwind CSS, and MongoDB Atlas — deployed on Netlify with `@netlify/plugin-nextjs`.

## Features

- **Clean, calm light UI** (`#F7F8FA` background, `#FFFFFF` cards/tables, `#E5E7EB` borders, `#1F2937` text, `#2563EB` accent) with custom FacadeMart SVG logo & icons.
- **PWA (`v1`)** — installable on Android, iPhone, and Desktop with `manifest.webmanifest`, `192`/`512`/`apple-touch-icon` PNGs, safe service worker (`public/sw.js`), and in-app **Install App** button.
- **Name + Password Login** (case-insensitive Name match; `USR-XX` IDs kept strictly internal).
  - Passwords hashed with Node `crypto.scrypt` + random 16-byte salt (verified with `timingSafeEqual`).
  - Revocable MongoDB-backed sessions (default **30 days**, TTL auto-cleanup), signed `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookies.
- **4 Statuses Only:** `Present`, `Half-Day`, `WFH`, `On Leave` (`On Leave` styled red).
- **6-Day Work Week (Mon–Sat):** Sundays are automatic **Weekly Holidays** (no check-in, no leave, no auto-check-in, no 10:30 AM notification).
- **Default Check-In / Check-Out Page (`/checkin`)**
  - Not checked in: Date + **Check In** + **On Leave**.
  - **20m Office Geofence Auto Check-In** (`19.197033, 72.949823`) with server-side Haversine verification and a full-screen green tick **`Checked In!`** confirmation overlay.
  - Checked in: Date + Check-In Time + **Check Out** button.
  - Checked out: **Check-In Time** & **Check-Out Time** only.
  - Sunday: **Weekly Holiday** card.
- **Live Mandatory GPS & Dual Locks**
  - Fresh browser GPS (`maximumAge: 0`) required on every check-in, check-out, and edit.
  - Separate locked **`In:`** (check-in) and **`Out:`** (check-out) clickable Google Maps links; edits record their live GPS separately inside `Modified History`.
- **Dashboard (`/dashboard`)**
  - KPI cards (`Days Logged`, `Weekly Hours`, `Present`, `Half-Day`, `WFH`, `On Leave`), month & range pills, `My Report` table (`Date ↕ | Check In | Check Out | Hours | Status | Location | Modified / Action`), same-day-only editing, and direct **PDF** downloads (no `Modified` column in exports).
- **Admin Console (`/admin`)**
  - Daily summary + expandable `Not Marked` list, `Attendance Report`, `Monthly Summary`, collapsible `Weekly & Monthly Hours`, date-wise `Modified History` (with GPS pins), `Users` management, and **Excel (`.xlsx`) / PDF** exports.
- **10:30 AM IST Web Push Phone Notifications**
  - Bell **`Alerts`** toggle subscribes phones to real Web Push stored in MongoDB Atlas (`push_subscriptions`).
  - Free Netlify Scheduled Function (`netlify/functions/checkin-reminder.mjs`) triggers daily at **`0 5 * * *` UTC (10:30 AM IST)** (skips Sundays and users already marked), with **`Check In`** and **`On Leave`** notification actions.

## Security Highlights

- All secrets (`MONGODB_URI`, `AUTH_SECRET`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`) read strictly from environment variables.
- Strict `zod` validation with `.strict()` schemas, MongoDB operator-injection guard, CSRF origin checks, login rate limiting, spreadsheet cell sanitization, and security headers in `next.config.mjs`.

## Local Setup

```bash
npm install
cp .env.example .env.local
# Fill MONGODB_URI, AUTH_SECRET, VAPID keys, and CRON_SECRET in .env.local
npm run seed:admin
npm run dev
```

## Netlify Deployment

Pre-configured with `netlify.toml` (`@netlify/plugin-nextjs`, Node 22).

Required Environment Variables on Netlify:
- `MONGODB_URI` — MongoDB Atlas connection string (`0.0.0.0/0` allowed in Network Access)
- `MONGODB_DB_NAME` — `sap_attendance`
- `AUTH_SECRET` — random 32+ byte hex secret
- `APP_TIMEZONE` — `Asia/Kolkata`
- `SESSION_TTL_DAYS` — `30` (default)
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` — Web Push public key
- `VAPID_PRIVATE_KEY` — Web Push private key
- `VAPID_SUBJECT` — `mailto:admin@sapglazing.app`
- `CRON_SECRET` — random secret protecting `/api/cron/checkin-reminder`

Verify live health at `GET /api/health` and push config at `GET /api/notifications/public-key`.

## API Endpoints

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Database connectivity check |
| `POST` | `/api/auth/login` | Public | Sign in with Name + password |
| `POST` | `/api/auth/logout` | Auth | Revoke session and clear cookie |
| `GET` | `/api/auth/me` | Auth | Current authenticated user |
| `GET` | `/api/attendance` | Auth | List attendance records |
| `POST` | `/api/attendance` | Auth | `auto_check_in`, `check_in`, `check_out`, `on_leave`, `save`, or admin create |
| `PATCH` | `/api/attendance/[id]` | Auth | Edit today's record (users, GPS required) or any record (admins) |
| `DELETE` | `/api/attendance/[id]` | Admin | Delete attendance record |
| `GET` | `/api/attendance/export` | Auth | Download direct **PDF** or **Excel (`.xlsx`)** report (JSON admin-only) |
| `GET` | `/api/notifications/public-key` | Public | VAPID public key status |
| `POST` / `DELETE` | `/api/notifications/subscribe` | Auth | Save or remove phone Web Push subscription |
| `GET` / `POST` | `/api/cron/checkin-reminder` | Cron Secret | Send 10:30 AM IST phone push reminders (skips Sundays) |
| `GET` | `/api/admin/summary` | Admin | Today's summary & unmarked users |
| `GET` / `POST` | `/api/admin/users` | Admin | List or create users |
| `PATCH` / `DELETE` | `/api/admin/users/[userId]` | Admin | Update, deactivate/reactivate, reset password, or delete user |
