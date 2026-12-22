'use client';

import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { useState } from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { APP_VERSION } from '@/lib/constants';
import type { SafeUser } from '@/lib/types';
import { NotificationToggle } from './NotificationToggle';
import { PwaInstallButton } from './PwaInstaller';

export function AppHeader({ user }: { user: SafeUser }) {
  const router = useRouter();
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-app-border bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-5 min-w-0">
          <Link
            href={user.role === 'admin' ? '/admin' : '/checkin'}
            className="flex items-center gap-2.5 shrink-0"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/sap-logo.png"
              alt="SAP GLAZING"
              width={36}
              height={36}
              className="h-9 w-9 shrink-0 rounded-md object-cover border border-app-border"
            />
            <span className="inline-flex items-center gap-1.5 text-base font-semibold tracking-wide text-app-text">
              SAP GLAZING
              <span className="rounded border border-app-border bg-app-bg px-1.5 py-0.5 text-[10px] font-medium leading-none text-app-muted">
                {APP_VERSION}
              </span>
            </span>
          </Link>

          <nav className="hidden sm:flex items-center gap-1">
            {user.role === 'admin' ? (
              <>
                <Link
                  href="/admin"
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    pathname.startsWith('/admin')
                      ? 'bg-app-accent-soft text-app-accent'
                      : 'text-app-muted hover:bg-gray-100 hover:text-app-text'
                  }`}
                >
                  Admin Console
                </Link>
                <Link
                  href="/checkin"
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    pathname.startsWith('/checkin')
                      ? 'bg-app-accent-soft text-app-accent'
                      : 'text-app-muted hover:bg-gray-100 hover:text-app-text'
                  }`}
                >
                  Check In / Out
                </Link>
                <Link
                  href="/dashboard"
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    pathname.startsWith('/dashboard')
                      ? 'bg-app-accent-soft text-app-accent'
                      : 'text-app-muted hover:bg-gray-100 hover:text-app-text'
                  }`}
                >
                  Dashboard
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/checkin"
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    pathname.startsWith('/checkin')
                      ? 'bg-app-accent-soft text-app-accent'
                      : 'text-app-muted hover:bg-gray-100 hover:text-app-text'
                  }`}
                >
                  Check In / Out
                </Link>
                <Link
                  href="/dashboard"
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    pathname.startsWith('/dashboard')
                      ? 'bg-app-accent-soft text-app-accent'
                      : 'text-app-muted hover:bg-gray-100 hover:text-app-text'
                  }`}
                >
                  Dashboard
                </Link>
              </>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <NotificationToggle />
          <PwaInstallButton />
          <div className="hidden md:flex flex-col items-end leading-tight">
            <span className="text-sm font-medium text-app-text truncate max-w-[180px]">
              {user.name}
            </span>
            {user.role === 'admin' && (
              <span className="mt-0.5 inline-flex items-center gap-0.5 rounded border border-blue-200 bg-blue-50 px-1.5 py-0 text-[10px] font-medium text-blue-700">
                <ShieldCheck className="h-2.5 w-2.5" />
                Admin
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            className="btn-secondary px-3 py-1.5 text-xs sm:text-sm"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">{signingOut ? 'Signing out...' : 'Sign out'}</span>
          </button>
        </div>
      </div>

      <nav className="flex sm:hidden items-center gap-1 border-t border-app-border px-4 py-2 bg-app-bg/60">
        {user.role === 'admin' && (
          <Link
            href="/admin"
            className={`flex-1 text-center rounded-md px-2 py-1.5 text-xs font-medium ${
              pathname.startsWith('/admin')
                ? 'bg-white border border-app-border text-app-accent'
                : 'text-app-muted'
            }`}
          >
            Admin
          </Link>
        )}
        <Link
          href="/checkin"
          className={`flex-1 text-center rounded-md px-2 py-1.5 text-xs font-medium ${
            pathname.startsWith('/checkin')
              ? 'bg-white border border-app-border text-app-accent'
              : 'text-app-muted'
          }`}
        >
          Check In / Out
        </Link>
        <Link
          href="/dashboard"
          className={`flex-1 text-center rounded-md px-2 py-1.5 text-xs font-medium ${
            pathname.startsWith('/dashboard')
              ? 'bg-white border border-app-border text-app-accent'
              : 'text-app-muted'
          }`}
        >
          Dashboard
        </Link>
      </nav>
    </header>
  );
}
