import { NextResponse } from 'next/server';
import { getVapidConfig } from '@/lib/env';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const vapid = getVapidConfig();
  return NextResponse.json({
    configured: Boolean(vapid),
    publicKey: vapid?.publicKey ?? null,
  });
}
