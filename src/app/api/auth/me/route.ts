import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  return NextResponse.json({ user: auth.user }, { status: 200 });
}
