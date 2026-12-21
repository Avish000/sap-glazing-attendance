import type { NextRequest } from 'next/server';

const MAX_DEPTH = 6;

/**
 * Recursively inspects parsed JSON payloads or objects for keys that could
 * represent MongoDB operator injection (`$`), dot-notation traversal (`.`),
 * prototype pollution (`__proto__`, `constructor`, `prototype`), or null bytes.
 */
export function hasUnsafeMongoKeys(value: unknown, depth = 0): boolean {
  if (depth > MAX_DEPTH) return true;
  if (value === null || value === undefined) return false;

  if (typeof value === 'string') {
    return value.includes('\0');
  }

  if (Array.isArray(value)) {
    return value.some((item) => hasUnsafeMongoKeys(item, depth + 1));
  }

  if (typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (
        key.startsWith('$') ||
        key.includes('.') ||
        key.includes('\0') ||
        key === '__proto__' ||
        key === 'constructor' ||
        key === 'prototype'
      ) {
        return true;
      }
      if (hasUnsafeMongoKeys(nested, depth + 1)) {
        return true;
      }
    }
  }

  return false;
}

export function escapeRegex(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Sanitizes CSV cell values against spreadsheet formula injection
 * (Excel / LibreOffice / Google Sheets) and applies RFC 4180 quoting.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  let str = String(value).replace(/\0/g, '');
  // Normalize line breaks inside cells to single spaces for cleaner sheet viewing
  str = str.replace(/\r\n|\r|\n/g, ' ');

  // Prevent formula injection even if preceded by leading whitespace
  if (/^[\s]*[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  if (str.includes('"') || str.includes(',') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

export function getClientIp(req: NextRequest): string {
  const netlifyIp = req.headers.get('x-nf-client-connection-ip');
  if (netlifyIp) return netlifyIp.trim();

  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  const realIp = req.headers.get('x-real-ip');
  if (realIp) return realIp.trim();

  return 'unknown';
}

/**
 * CSRF mitigation for cookie-authenticated state-changing endpoints.
 * Ensures the request Origin (if present) matches the Host header.
 */
export function checkSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) {
    // Allow non-browser API clients (e.g., curl) that omit Origin; browsers always send Origin on cross-site POST/PATCH/DELETE.
    const secFetchSite = req.headers.get('sec-fetch-site');
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      return false;
    }
    return true;
  }

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = (
      req.headers.get('x-forwarded-host') ||
      req.headers.get('host') ||
      req.nextUrl.host
    )
      .split(',')[0]
      ?.trim()
      .toLowerCase();

    if (!requestHost) return false;
    return originHost === requestHost;
  } catch {
    return false;
  }
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_LOGIN_ATTEMPTS = 10;

const globalRateStore = globalThis as typeof globalThis & {
  __sapAttendanceRateLimit?: Map<string, RateLimitBucket>;
};

function getRateStore(): Map<string, RateLimitBucket> {
  if (!globalRateStore.__sapAttendanceRateLimit) {
    globalRateStore.__sapAttendanceRateLimit = new Map();
  }
  return globalRateStore.__sapAttendanceRateLimit;
}

export function checkLoginRateLimit(key: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const store = getRateStore();
  const now = Date.now();

  // Opportunistic cleanup when map grows large
  if (store.size > 500) {
    for (const [k, bucket] of store.entries()) {
      if (bucket.resetAt <= now) {
        store.delete(k);
      }
    }
  }

  const bucket = store.get(key);
  if (!bucket || bucket.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (bucket.count >= MAX_LOGIN_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  bucket.count += 1;
  store.set(key, bucket);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function clearLoginRateLimit(key: string): void {
  getRateStore().delete(key);
}

export async function readSafeJson(
  req: NextRequest
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  try {
    const text = await req.text();
    if (text.length > 64 * 1024) {
      return { ok: false, error: 'Request payload is too large.' };
    }
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Invalid JSON request body.' };
    }
    if (hasUnsafeMongoKeys(parsed)) {
      return { ok: false, error: 'Request contains disallowed characters or keys.' };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, error: 'Malformed JSON body.' };
  }
}

export function hasUnsafeQueryParams(searchParams: URLSearchParams): boolean {
  for (const [key, value] of searchParams.entries()) {
    if (
      key.startsWith('$') ||
      key.includes('.') ||
      key.includes('[') ||
      key.includes(']') ||
      key.includes('\0') ||
      value.includes('\0')
    ) {
      return true;
    }
  }
  return false;
}
