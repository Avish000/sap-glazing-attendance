import { NextRequest, NextResponse } from 'next/server';
import {
  attachSessionCookie,
  createSession,
  requireApiAdmin,
  revokeAllUserSessions,
  toSafeUser,
} from '@/lib/auth';
import { hashPassword } from '@/lib/password';
import { checkSameOrigin, readSafeJson } from '@/lib/security';
import { deleteUserRecord, findUserById, updateUserRecord } from '@/lib/store';
import { updateUserSchema, userIdParamSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  }

  const auth = await requireApiAdmin();
  if (!auth.ok) return auth.response;

  const { userId } = await context.params;
  const parsedUserId = userIdParamSchema.safeParse(userId);
  if (!parsedUserId.success) {
    return NextResponse.json({ error: 'Invalid User ID.' }, { status: 400 });
  }

  const bodyResult = await readSafeJson(req);
  if (!bodyResult.ok) {
    return NextResponse.json({ error: bodyResult.error }, { status: 400 });
  }

  const parsed = updateUserSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid user update.' },
      { status: 400 }
    );
  }

  const targetId = parsedUserId.data;
  const data = parsed.data;

  if (targetId === auth.user.userId) {
    if (data.isActive === false) {
      return NextResponse.json(
        { error: 'You cannot deactivate your own account.' },
        { status: 400 }
      );
    }
    if (data.role === 'user') {
      return NextResponse.json(
        { error: 'You cannot remove your own administrator role.' },
        { status: 400 }
      );
    }
  }

  try {
    const existing = await findUserById(targetId);
    if (!existing) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }

    const updates: Partial<{
      name: string;
      department: string;
      role: 'user' | 'admin';
      isActive: boolean;
      passwordHash: string;
      updatedAt: Date;
    }> = { updatedAt: new Date() };

    if (data.name !== undefined) updates.name = data.name;
    if (data.department !== undefined) updates.department = data.department;
    if (data.role !== undefined) updates.role = data.role;
    if (data.isActive !== undefined) updates.isActive = data.isActive;
    if (data.password !== undefined) {
      updates.passwordHash = await hashPassword(data.password);
    }

    const updated = await updateUserRecord(targetId, updates);
    if (!updated) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }

    if (data.isActive === false || data.password !== undefined) {
      await revokeAllUserSessions(targetId);
    }

    const res = NextResponse.json({ user: toSafeUser(updated) });

    // If the admin changed their own password, revoke old sessions but issue
    // a fresh cookie so they aren't locked out of the currently open console.
    if (targetId === auth.user.userId && data.password !== undefined) {
      const { cookieValue, expiresAt } = await createSession(targetId);
      attachSessionCookie(res, cookieValue, expiresAt);
    }

    return res;
  } catch (err) {
    console.error('PATCH /api/admin/users/[userId] error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to update user.' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  }

  const auth = await requireApiAdmin();
  if (!auth.ok) return auth.response;

  const { userId } = await context.params;
  const parsedUserId = userIdParamSchema.safeParse(userId);
  if (!parsedUserId.success) {
    return NextResponse.json({ error: 'Invalid User ID.' }, { status: 400 });
  }

  const targetId = parsedUserId.data;
  if (targetId === auth.user.userId) {
    return NextResponse.json(
      { error: 'You cannot delete your own account.' },
      { status: 400 }
    );
  }

  try {
    const deleted = await deleteUserRecord(targetId);
    if (!deleted) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }
    await revokeAllUserSessions(targetId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/admin/users/[userId] error:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Failed to delete user.' }, { status: 500 });
  }
}
