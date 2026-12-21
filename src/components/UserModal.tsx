'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { X, AlertCircle } from 'lucide-react';
import { DEPARTMENT_SUGGESTIONS, type UserRole } from '@/lib/constants';
import type { SafeUser } from '@/lib/types';

interface UserModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  user: SafeUser | null;
  currentAdminId: string;
  onClose: () => void;
  onSaved: (user: SafeUser, mode: 'create' | 'edit') => void;
}

export function UserModal({
  open,
  mode,
  user,
  currentAdminId,
  onClose,
  onSaved,
}: UserModalProps) {
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('Operations');
  const [role, setRole] = useState<UserRole>('user');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    setPassword('');
    if (mode === 'edit' && user) {
      setName(user.name);
      setDepartment(user.department);
      setRole(user.role);
    } else {
      setName('');
      setDepartment('Operations');
      setRole('user');
    }
  }, [open, mode, user]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !saving) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const isEditingSelf = mode === 'edit' && user?.userId === currentAdminId;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');

    if (name.trim().length < 2) {
      setError('Name must be at least 2 characters.');
      return;
    }
    if (department.trim().length < 2) {
      setError('Role / Department must be at least 2 characters.');
      return;
    }
    if (mode === 'create' && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (mode === 'edit' && password.length > 0 && password.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }

    setSaving(true);
    try {
      const endpoint =
        mode === 'edit' && user
          ? `/api/admin/users/${encodeURIComponent(user.userId)}`
          : '/api/admin/users';
      const method = mode === 'edit' ? 'PATCH' : 'POST';

      const payload: Record<string, string> = {
        name: name.trim(),
        department: department.trim(),
        role,
      };
      if (mode === 'create' || password.length > 0) {
        payload.password = password;
      }

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not save user.');
        return;
      }

      onSaved(data.user as SafeUser, mode);
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-lg border border-app-border bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-app-border px-5 py-4">
          <h3 id="user-modal-title" className="text-sm font-semibold text-app-text">
            {mode === 'edit' && user ? `Edit User (${user.name})` : 'Create New User'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-md p-1 text-app-muted hover:bg-gray-100 hover:text-app-text"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'create' && (
            <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-700">
              The user can sign in directly with their <strong>Name</strong> and password.
            </div>
          )}

          <div>
            <label htmlFor="u-name" className="label-text">
              Full Name
            </label>
            <input
              id="u-name"
              type="text"
              maxLength={80}
              placeholder="e.g. Priya Sharma"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input-field"
              required
            />
          </div>

          <div>
            <label htmlFor="u-dept" className="label-text">
              Role / Department
            </label>
            <input
              id="u-dept"
              type="text"
              list="department-options"
              maxLength={60}
              placeholder="e.g. Engineering, Field Ops"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="input-field"
              required
            />
            <datalist id="department-options">
              {DEPARTMENT_SUGGESTIONS.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </div>

          <div>
            <label htmlFor="u-role" className="label-text">
              Access Role
            </label>
            <select
              id="u-role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              disabled={isEditingSelf}
              className="input-field"
            >
              <option value="user">User (Standard Attendance)</option>
              <option value="admin">Admin (Full Console Access)</option>
            </select>
            {isEditingSelf && (
              <p className="mt-1 text-xs text-app-muted">
                You cannot change your own administrator role.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="u-password" className="label-text">
              {mode === 'create' ? 'Password' : 'Reset Password (optional)'}
            </label>
            <input
              id="u-password"
              type="password"
              minLength={mode === 'create' ? 8 : undefined}
              maxLength={128}
              placeholder={
                mode === 'create'
                  ? 'Minimum 8 characters'
                  : 'Leave blank to keep existing password'
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input-field"
              required={mode === 'create'}
            />
            {mode === 'edit' && (
              <p className="mt-1 text-xs text-app-muted">
                {isEditingSelf
                  ? 'Other devices will be signed out; this browser stays signed in.'
                  : 'Setting a new password will sign the user out of existing sessions.'}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-app-border pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : mode === 'create' ? 'Create User' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
