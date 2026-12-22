export function isMongoConfigured(): boolean {
  return Boolean(process.env.MONGODB_URI && process.env.MONGODB_URI.trim().length > 0);
}

/**
 * Local JSON file storage is used only when MONGODB_URI is not set AND
 * either running in development or explicitly opted in via ALLOW_LOCAL_STORE=true
 * (never enabled automatically on Netlify production deployments).
 */
export function isLocalStoreActive(): boolean {
  if (isMongoConfigured()) return false;
  if (process.env.NETLIFY === 'true') return false;
  return (
    process.env.NODE_ENV !== 'production' ||
    process.env.ALLOW_LOCAL_STORE === 'true'
  );
}

export function isDatabaseConfigured(): boolean {
  const hasSecret = Boolean(
    process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim().length >= 16
  );
  return hasSecret && (isMongoConfigured() || isLocalStoreActive());
}

export function getMongoUri(): string {
  const uri = process.env.MONGODB_URI;
  if (!uri || uri.trim().length === 0) {
    throw new Error('MONGODB_URI environment variable is not configured.');
  }
  return uri.trim();
}

export function getDbName(): string {
  const name = process.env.MONGODB_DB_NAME?.trim();
  return name && name.length > 0 ? name : 'sap_attendance';
}

export function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.trim().length < 16) {
    throw new Error(
      'AUTH_SECRET environment variable must be configured (minimum 16 characters; 32+ recommended).'
    );
  }
  return secret.trim();
}

export function getAppTimezone(): string {
  const tz = process.env.APP_TIMEZONE?.trim() || 'UTC';
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export function getLateAfterTime(): string {
  const val = process.env.LATE_AFTER_TIME?.trim() || '09:30';
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(val) ? val : '09:30';
}

export function getSessionTtlDays(): number {
  const parsed = Number(process.env.SESSION_TTL_DAYS);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 30) {
    return Math.floor(parsed);
  }
  return 30;
}

export function getVapidConfig(): {
  publicKey: string;
  privateKey: string;
  subject: string;
} | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@sapglazing.app';
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

export function getCronSecret(): string {
  return process.env.CRON_SECRET?.trim() || '';
}
