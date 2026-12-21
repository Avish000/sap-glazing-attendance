import { NextRequest, NextResponse } from 'next/server';
import { attachSessionCookie, createSession, toSafeUser } from '@/lib/auth';
import { hashPassword, verifyPassword } from '@/lib/password';
import {
  checkLoginRateLimit,
  checkSameOrigin,
  clearLoginRateLimit,
  getClientIp,
  readSafeJson,
} from '@/lib/security';
import { findUserForLogin } from '@/lib/store';
import { loginSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Dummy hash used to equalize timing when a user ID does not exist.
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword('not-a-real-user-password-placeholder');
  }
  return dummyHashPromise;
}

export async function POST(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  }

  const bodyResult = await readSafeJson(req);
  if (!bodyResult.ok) {
    return NextResponse.json({ error: bodyResult.error }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid User ID or password format.' },
      { status: 400 }
    );
  }

  const { userId: identifier, password } = parsed.data;
  const ip = getClientIp(req);
  const ipLimit = checkLoginRateLimit(`ip:${ip}`);
  const userLimit = checkLoginRateLimit(`usr:${ip}:${identifier.toLowerCase()}`);

  if (!ipLimit.allowed || !userLimit.allowed) {
    const retryAfter = Math.max(ipLimit.retryAfterSeconds, userLimit.retryAfterSeconds);
    return NextResponse.json(
      { error: `Too many login attempts. Try again in ${retryAfter} seconds.` },
      {
        status: 429,
        headers: { 'Retry-After': String(retryAfter) },
      }
    );
  }

  try {
    const lookup = await findUserForLogin(identifier);

    if (lookup.status === 'ambiguous') {
      return NextResponse.json(
        { error: 'Multiple users share this name. Please sign in with your User ID (e.g., USR-02).' },
        { status: 400 }
      );
    }

    const user = lookup.status === 'found' ? lookup.user : null;

    if (!user || !user.isActive) {
      await verifyPassword(password, await getDummyHash());
      return NextResponse.json(
        { error: 'Invalid User ID / Name or password.' },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: 'Invalid User ID / Name or password.' },
        { status: 401 }
      );
    }

    clearLoginRateLimit(`usr:${ip}:${identifier.toLowerCase()}`);

    const { cookieValue, expiresAt } = await createSession(user.userId);
    const res = NextResponse.json({ user: toSafeUser(user) }, { status: 200 });
    attachSessionCookie(res, cookieValue, expiresAt);
    return res;
  } catch (err) {
    console.error('Login error:', err instanceof Error ? err.message : 'Unknown error');
    return NextResponse.json(
      { error: 'Unable to sign in right now. Please try again later.' },
      { status: 500 }
    );
  }
}
