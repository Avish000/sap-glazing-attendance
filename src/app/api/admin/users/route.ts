import { NextRequest, NextResponse } from 'next/server';
import { requireApiAdmin, toSafeUser } from '@/lib/auth';
import { hashPassword } from '@/lib/password';
import { checkSameOrigin, readSafeJson } from '@/lib/security';
import { createUserRecord, listAllUsers } from '@/lib/store';
import { createUserSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const auth = await requireApiAdmin();
  if (!auth.ok) return auth.response;

  try {
    const docs = await listAllUsers();
    return NextResponse.json({ users: docs.map(toSafeUser) });
  } catch (err) {
    console.error('GET /api/admin/users error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to load users.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  }

  const auth = await requireApiAdmin();
  if (!auth.ok) return auth.response;

  const bodyResult = await readSafeJson(req);
  if (!bodyResult.ok) {
    return NextResponse.json({ error: bodyResult.error }, { status: 400 });
  }

  const parsed = createUserSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid user details.' },
      { status: 400 }
    );
  }

  try {
    const passwordHash = await hashPassword(parsed.data.password);
    const created = await createUserRecord({
      name: parsed.data.name,
      role: parsed.data.role,
      department: parsed.data.department,
      passwordHash,
    });
    return NextResponse.json({ user: toSafeUser(created) }, { status: 201 });
  } catch (err) {
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: number }).code === 11000
    ) {
      return NextResponse.json(
        { error: 'Generated User ID collided. Please try again.' },
        { status: 409 }
      );
    }
    console.error('POST /api/admin/users error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to create user.' }, { status: 500 });
  }
}
