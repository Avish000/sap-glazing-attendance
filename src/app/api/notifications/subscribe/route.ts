import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/lib/auth';
import { checkSameOrigin, readSafeJson } from '@/lib/security';
import { removePushSubscription, savePushSubscription } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const subscribeSchema = z
  .object({
    endpoint: z.string().url().max(2048),
    keys: z
      .object({
        p256dh: z.string().min(10).max(512),
        auth: z.string().min(8).max(256),
      })
      .strict(),
  })
  .strict();

const unsubscribeSchema = z
  .object({
    endpoint: z.string().url().max(2048),
  })
  .strict();

export async function POST(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  }

  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const bodyResult = await readSafeJson(req);
  if (!bodyResult.ok) {
    return NextResponse.json({ error: bodyResult.error }, { status: 400 });
  }

  const parsed = subscribeSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid push subscription data.' },
      { status: 400 }
    );
  }

  if (!parsed.data.endpoint.startsWith('https://')) {
    return NextResponse.json(
      { error: 'Push endpoint must use HTTPS.' },
      { status: 400 }
    );
  }

  try {
    await savePushSubscription({
      endpoint: parsed.data.endpoint,
      keys: parsed.data.keys,
      userId: auth.user.userId,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(
      'POST /api/notifications/subscribe error:',
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: 'Could not save notification subscription.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  }

  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const bodyResult = await readSafeJson(req);
  if (!bodyResult.ok) {
    return NextResponse.json({ error: bodyResult.error }, { status: 400 });
  }

  const parsed = unsubscribeSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid endpoint.' }, { status: 400 });
  }

  try {
    await removePushSubscription(parsed.data.endpoint, auth.user.userId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(
      'DELETE /api/notifications/subscribe error:',
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: 'Could not remove notification subscription.' },
      { status: 500 }
    );
  }
}
