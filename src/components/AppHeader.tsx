'use client';

import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { APP_VERSION } from '@/lib/constants';
import type { SafeUser } from '@/lib/types';
import { NotificationToggle } from './NotificationToggle';
import { PwaInstallButton } from './PwaInstaller';

export function AppHeader({ user }: { user: SafeUser }) {
  const router = useRouter();
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const initial = (user.name?.trim()?.charAt(0) || '?').toUpperCase();

  useEffect(() => {
    if (!menuOpen) return;
    function onClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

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

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Open profile menu for ${user.name}`}
              title={user.name}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-blue-200 bg-app-accent-soft text-sm font-semibold text-app-accent hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-app-accent/30 transition-colors"
            >
              {initial}
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-52 overflow-hidden rounded-lg border border-app-border bg-white shadow-md z-40"
              >
                <div className="flex items-center gap-2.5 border-b border-app-border px-3.5 py-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-blue-200 bg-app-accent-soft text-xs font-semibold text-app-accent">
                    {initial}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-app-text">
                      {user.name}
                    </p>
                    {user.role === 'admin' && (
                      <span className="mt-0.5 inline-flex items-center gap-0.5 rounded border border-blue-200 bg-blue-50 px-1.5 py-0 text-[10px] font-medium text-blue-700">
                        <ShieldCheck className="h-2.5 w-2.5" />
                        Admin
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  disabled={signingOut}
                  className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  {signingOut ? 'Signing out...' : 'Sign out'}
                </button>
              </div>
            )}
          </div>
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
