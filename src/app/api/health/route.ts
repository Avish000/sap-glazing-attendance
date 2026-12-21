import { NextResponse } from 'next/server';
import { getAppTimezone } from '@/lib/env';
import { pingDatabase } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    const { mode } = await pingDatabase();
    return NextResponse.json(
      {
        status: 'ok',
        database: 'connected',
        mode,
        timezone: getAppTimezone(),
        timestamp: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      {
        status: 'error',
        database: 'disconnected',
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
