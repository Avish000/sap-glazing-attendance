'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, AlertCircle } from 'lucide-react';
import { APP_VERSION } from '@/lib/constants';
import { PwaInstallButton } from './PwaInstaller';

export function LoginForm({ isConfigured = true }: { isConfigured?: boolean }) {
  const router = useRouter();
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');

    const trimmed = userId.trim();
    if (trimmed.length < 2) {
      setError('Enter your name.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: trimmed, password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Unable to sign in. Please check your credentials.');
        setLoading(false);
        return;
      }

      const role = data?.user?.role;
      router.push(role === 'admin' ? '/admin' : '/checkin');
      router.refresh();
    } catch {
      setError('Network error. Please try again.');
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-app-bg px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/sap-logo.png"
            alt="SAP GLAZING"
            width={64}
            height={64}
            className="mb-3 h-16 w-16 rounded-xl object-cover border border-app-border"
          />
          <h1 className="text-xl font-semibold tracking-wide text-app-text">
            SAP GLAZING
          </h1>
          <p className="mt-1 text-sm text-app-muted">
            Sign in with your name to record or manage attendance.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="card p-6 space-y-4" noValidate>
          {!isConfigured && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Database not connected yet. Add <code>MONGODB_URI</code> and{' '}
                <code>AUTH_SECRET</code> to <code>.env.local</code>, then run{' '}
                <code>npm run seed:admin</code> and restart the app.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="userId" className="label-text">
              Name
            </label>
            <input
              id="userId"
              name="userId"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              placeholder="Enter your name"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              className="input-field"
              disabled={loading}
              required
            />
          </div>

          <div>
            <label htmlFor="password" className="label-text">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input-field pr-10"
                disabled={loading}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-app-muted hover:text-app-text"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <div className="mt-4 flex justify-center">
          <PwaInstallButton />
        </div>

        <p className="mt-4 text-center text-xs text-app-muted">
          Forgot your password? Contact your administrator to reset it.
        </p>
        <p className="mt-2 text-center text-[11px] font-medium text-app-muted/80">
          SAP GLAZING · {APP_VERSION}
        </p>
      </div>
    </div>
  );
}
