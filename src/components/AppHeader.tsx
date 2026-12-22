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

  const desktopLinkCls = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
      active
        ? 'bg-[#FF9419]/15 text-[#FF9419] ring-1 ring-inset ring-[#FF9419]/35'
        : 'text-gray-300 hover:bg-white/10 hover:text-white'
    }`;

  const mobileLinkCls = (active: boolean) =>
    `flex-1 text-center rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
      active
        ? 'bg-[#FF9419]/15 text-[#FF9419] ring-1 ring-inset ring-[#FF9419]/35'
        : 'text-gray-300 hover:text-white'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-[#FF9419]/35 bg-[#111827] shadow-sm">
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
              className="h-9 w-9 shrink-0 rounded-md bg-white object-contain p-0.5 ring-1 ring-white/20"
            />
            <span className="inline-flex items-center gap-1.5 text-base font-semibold tracking-wide text-white">
              SAP GLAZING
              <span className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5 text-[10px] font-medium leading-none text-gray-300">
                {APP_VERSION}
              </span>
            </span>
          </Link>

          <nav className="hidden sm:flex items-center gap-1">
            {user.role === 'admin' ? (
              <>
                <Link href="/admin" className={desktopLinkCls(pathname.startsWith('/admin'))}>
                  Admin Console
                </Link>
                <Link href="/checkin" className={desktopLinkCls(pathname.startsWith('/checkin'))}>
                  Check In / Out
                </Link>
                <Link
                  href="/dashboard"
                  className={desktopLinkCls(pathname.startsWith('/dashboard'))}
                >
                  Dashboard
                </Link>
              </>
            ) : (
              <>
                <Link href="/checkin" className={desktopLinkCls(pathname.startsWith('/checkin'))}>
                  Check In / Out
                </Link>
                <Link
                  href="/dashboard"
                  className={desktopLinkCls(pathname.startsWith('/dashboard'))}
                >
                  Dashboard
                </Link>
              </>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <NotificationToggle />
          <PwaInstallButton className="inline-flex items-center gap-1.5 rounded-md border border-[#FF9419]/45 bg-[#FF9419]/15 px-3 py-1.5 text-xs sm:text-sm font-medium text-[#FF9419] hover:bg-[#FF9419]/25 transition-colors" />

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Open profile menu for ${user.name}`}
              title={user.name}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#FF9419]/50 bg-[#FF9419]/15 text-sm font-semibold text-[#FF9419] hover:bg-[#FF9419]/25 focus:outline-none focus:ring-2 focus:ring-[#FF9419]/40 transition-colors"
            >
              {initial}
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-52 overflow-hidden rounded-lg border border-app-border bg-white shadow-md z-40"
              >
                <div className="flex items-center gap-2.5 border-b border-app-border px-3.5 py-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-orange-200 bg-orange-50 text-xs font-semibold text-[#C26500]">
                    {initial}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-app-text">
                      {user.name}
                    </p>
                    {user.role === 'admin' && (
                      <span className="mt-0.5 inline-flex items-center gap-0.5 rounded border border-orange-200 bg-orange-50 px-1.5 py-0 text-[10px] font-medium text-[#C26500]">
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

      <nav className="flex sm:hidden items-center gap-1 border-t border-white/10 px-4 py-2 bg-[#0B0F19]">
        {user.role === 'admin' && (
          <Link href="/admin" className={mobileLinkCls(pathname.startsWith('/admin'))}>
            Admin
          </Link>
        )}
        <Link href="/checkin" className={mobileLinkCls(pathname.startsWith('/checkin'))}>
          Check In / Out
        </Link>
        <Link href="/dashboard" className={mobileLinkCls(pathname.startsWith('/dashboard'))}>
          Dashboard
        </Link>
      </nav>
    </header>
  );
}
