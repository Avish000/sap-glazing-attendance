import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from './constants';
import { getAuthSecret, getSessionTtlDays } from './env';
import {
  deleteSessionRecord,
  deleteSessionsForUser,
  findActiveUserById,
  findSessionRecord,
  insertSessionRecord,
  type StoredUser,
} from './store';
import type { SafeUser } from './types';

export function toSafeUser(doc: StoredUser): SafeUser {
  return {
    userId: doc.userId,
    name: doc.name,
    role: doc.role,
    department: doc.department,
    isActive: doc.isActive,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function signToken(rawToken: string): string {
  return createHmac('sha256', getAuthSecret()).update(rawToken).digest('hex');
}

function packCookieValue(rawToken: string): string {
  return `${rawToken}.${signToken(rawToken)}`;
}

function unpackAndVerifyCookie(cookieValue: string): string | null {
  if (!cookieValue || typeof cookieValue !== 'string') return null;
  const parts = cookieValue.split('.');
  if (parts.length !== 2) return null;

  const rawToken = parts[0];
  const signature = parts[1];
  if (
    !rawToken ||
    !signature ||
    !/^[0-9a-f]{64}$/i.test(rawToken) ||
    !/^[0-9a-f]{64}$/i.test(signature)
  ) {
    return null;
  }

  const expectedSig = signToken(rawToken);
  const actualBuf = Buffer.from(signature, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (actualBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(actualBuf, expectedBuf)) return null;

  return rawToken;
}

export async function createSession(userId: string): Promise<{
  cookieValue: string;
  expiresAt: Date;
}> {
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const ttlMs = getSessionTtlDays() * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(now.getTime() + ttlMs);

  await insertSessionRecord({
    tokenHash,
    userId,
    createdAt: now,
    expiresAt,
  });

  return {
    cookieValue: packCookieValue(rawToken),
    expiresAt,
  };
}

function shouldUseSecureCookie(): boolean {
  // Always enforce Secure cookies in real deployments (Netlify / MongoDB Atlas).
  if (
    process.env.NETLIFY !== 'true' &&
    process.env.ALLOW_LOCAL_STORE === 'true' &&
    !process.env.MONGODB_URI?.trim()
  ) {
    return false;
  }
  return process.env.NODE_ENV === 'production';
}

export function attachSessionCookie(
  response: NextResponse,
  cookieValue: string,
  expiresAt: Date
): void {
  response.cookies.set(SESSION_COOKIE_NAME, cookieValue, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(),
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(),
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
}

export async function revokeCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const value = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!value) return;

  const rawToken = unpackAndVerifyCookie(value);
  if (!rawToken) return;

  await deleteSessionRecord(hashToken(rawToken));
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  await deleteSessionsForUser(userId);
}

export async function getCurrentUser(): Promise<SafeUser | null> {
  try {
    const cookieStore = await cookies();
    const value = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!value) return null;

    const rawToken = unpackAndVerifyCookie(value);
    if (!rawToken) return null;

    const tokenHash = hashToken(rawToken);
    const session = await findSessionRecord(tokenHash);
    if (!session) return null;

    if (session.expiresAt.getTime() <= Date.now()) {
      await deleteSessionRecord(tokenHash);
      return null;
    }

    const user = await findActiveUserById(session.userId);
    if (!user) {
      await deleteSessionRecord(tokenHash);
      return null;
    }

    return toSafeUser(user);
  } catch {
    return null;
  }
}

export async function requireApiAuth(): Promise<
  | { ok: true; user: SafeUser }
  | { ok: false; response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      ),
    };
  }
  return { ok: true, user };
}

export async function requireApiAdmin(): Promise<
  | { ok: true; user: SafeUser }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth;
  if (auth.user.role !== 'admin') {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Administrator access required.' },
        { status: 403 }
      ),
    };
  }
  return auth;
}
