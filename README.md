# SAP Attendance

Simple, secure, mobile-friendly office attendance app built with Next.js (App Router), TypeScript, Tailwind CSS, and MongoDB Atlas — ready to deploy on Netlify with `@netlify/plugin-nextjs`.

## Features

- **Calm, utilitarian light UI** (`#F7F8FA` background, `#FFFFFF` cards/tables, `#E5E7EB` borders, `#1F2937` text, `#2563EB` accent).
- **User ID + Password Authentication** (auto-generated IDs like `USR-01`, `USR-02`, ...).
  - Passwords hashed with Node `crypto.scrypt` + random 16-byte salt (verified with `timingSafeEqual`).
  - Revocable MongoDB-backed sessions stored as SHA-256 hashes with TTL expiration, delivered via signed `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookies.
- **User Role (`/dashboard`)**
  - Mark daily attendance (`Check In`, `Check Out`, or save status/note without check-in).
  - Select status (`Present`, `Late`, `Half-Day`, `WFH`, `On Leave`), location (`Office`, `Field/Site`, `Remote`), optional area note, and short note/reason.
  - Auto-calculated `totalHours`, monthly summary stats, monthly filter, and one-click CSV/JSON export of own history.
- **Admin Role (`/admin`)**
  - Today's summary across active users (including click-to-expand list of users not marked today).
  - Create, edit, reset password, activate/deactivate, and delete User IDs (with confirmation modals).
  - Add, edit, and delete any attendance record (with confirmation modal).
  - Filter attendance logs by month, specific date, status, location, and search query.
  - One-click CSV and JSON exports respecting active filters.
  - Built-in database health indicator powered by `GET /api/health`.

## Security Highlights

- `MONGODB_URI` and `AUTH_SECRET` are read strictly from server environment variables.
- Strict `zod` validation with `.strict()` schemas on every API route.
- Recursive guard blocking MongoDB operator injection (`$`, `.`, null bytes, `__proto__`, `constructor`, `prototype`) in JSON bodies and query parameters.
- Explicit field allowlisting in all MongoDB queries and updates.
- Origin/Host CSRF checks on state-changing requests (`POST`, `PATCH`, `DELETE`).
- Login rate limiting (per IP + User ID) and generic authentication error messages.
- CSV export formula-injection protection (prefixes cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'`).
- Security response headers configured in `next.config.mjs` (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`, `Cache-Control: no-store` on `/api/*`).

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create `.env.local` from `.env.example`:
   ```bash
   cp .env.example .env.local
   ```

3. Fill in `MONGODB_URI` and generate a strong `AUTH_SECRET`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

4. Bootstrap the first Admin User ID (`USR-01`):
   Set `INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_DEPARTMENT`, and `INITIAL_ADMIN_PASSWORD` (8+ characters) in `.env.local`, then run:
   ```bash
   npm run seed:admin
   ```
   Remove `INITIAL_ADMIN_PASSWORD` from `.env.local` afterward.

5. Start the development server:
   ```bash
   npm run dev
   ```

## Deploying to Netlify

This project includes `netlify.toml` pre-configured with `@netlify/plugin-nextjs`.

1. Push the repository to GitHub/GitLab/Bitbucket and import it into Netlify.
2. In **Site Configuration → Environment variables**, set:
   - `MONGODB_URI` — your MongoDB Atlas connection string (allowlist Netlify egress or `0.0.0.0/0` in Atlas Network Access as appropriate for your security policy).
   - `MONGODB_DB_NAME` — optional (defaults to `sap_attendance`).
   - `AUTH_SECRET` — random 32+ byte hex secret.
   - `APP_TIMEZONE` — optional IANA timezone (e.g., `Asia/Kolkata`, `America/New_York`, defaults to `UTC`).
   - `LATE_AFTER_TIME` — optional 24h cutoff (defaults to `09:30`).
   - `SESSION_TTL_DAYS` — optional (defaults to `7`).
3. Deploy the site.
4. Run `npm run seed:admin` once from your local machine pointing at the Atlas URI to create `USR-01` (the initial admin).
5. Verify the deployment at `/api/health` (`{ "status": "ok", "database": "connected" }`).

## API Endpoints

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | MongoDB connectivity check |
| `POST` | `/api/auth/login` | Public | Sign in with `userId` + `password` |
| `POST` | `/api/auth/logout` | Auth | Revoke session and clear cookie |
| `GET` | `/api/auth/me` | Auth | Current authenticated user profile |
| `GET` | `/api/attendance` | Auth | List attendance (self for users, filtered all for admins) |
| `POST` | `/api/attendance` | Auth | Check-in/out/save today (users) or create entry (admins) |
| `PATCH` | `/api/attendance/[id]` | Auth | Edit own today note/status (users) or any entry (admins) |
| `DELETE` | `/api/attendance/[id]` | Admin | Delete attendance record |
| `GET` | `/api/attendance/export` | Auth | Download sanitized `csv` or `json` report |
| `GET` | `/api/admin/summary` | Admin | Today's summary and unmarked users |
| `GET` | `/api/admin/users` | Admin | List all users |
| `POST` | `/api/admin/users` | Admin | Create user with auto-generated `USR-XX` ID |
| `PATCH` | `/api/admin/users/[userId]` | Admin | Update user, toggle active status, or reset password |
| `DELETE` | `/api/admin/users/[userId]` | Admin | Delete user (preserves historical logs) |
