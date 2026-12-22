'use client';

import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { APP_VERSION } from '@/lib/constants';

const SESSION_KEY = 'sap_glazing_splash_seen';

type Phase = 'hidden' | 'showing' | 'exiting';

export function SplashScreen() {
  const [phase, setPhase] = useState<Phase>('hidden');
  const [justInstalled, setJustInstalled] = useState(false);
  const exitTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const clearTimers = () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };

    const playSplash = (installed: boolean) => {
      clearTimers();
      setJustInstalled(installed);
      setPhase('showing');

      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const holdMs = reduced ? 450 : installed ? 1650 : 1350;
      const fadeMs = reduced ? 200 : 420;

      exitTimerRef.current = window.setTimeout(() => {
        setPhase('exiting');
        hideTimerRef.current = window.setTimeout(() => {
          setPhase('hidden');
          setJustInstalled(false);
        }, fadeMs);
      }, holdMs);
    };

    // Show once per session on fresh app / PWA launch
    let alreadySeen = false;
    try {
      alreadySeen = window.sessionStorage.getItem(SESSION_KEY) === '1';
      if (!alreadySeen) {
        window.sessionStorage.setItem(SESSION_KEY, '1');
      }
    } catch {
      // Ignore storage errors (private mode)
    }

    if (!alreadySeen) {
      playSplash(false);
    }

    // Replay with subtle "Installed" pill right when the user installs the PWA
    const handleInstalled = () => {
      playSplash(true);
    };
    window.addEventListener('appinstalled', handleInstalled);

    return () => {
      clearTimers();
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (phase === 'hidden') return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="SAP GLAZING"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 transition-all ${
        phase === 'exiting'
          ? 'opacity-0 scale-[1.03] pointer-events-none'
          : 'opacity-100 scale-100'
      }`}
      style={{
        background:
          'radial-gradient(circle at 50% 42%, #FFFFFF 0%, #F4F7FC 58%, #EAF0FA 100%)',
        transitionDuration: '420ms',
      }}
    >
      <div className="flex flex-col items-center gap-5 select-none">
        {/* Animated Logo Emblem */}
        <div className="relative flex items-center justify-center">
          <span
            aria-hidden="true"
            className="splash-ring absolute h-28 w-28 rounded-[28px] border border-blue-400/50"
          />
          <span
            aria-hidden="true"
            className="splash-ring-delayed absolute h-28 w-28 rounded-[28px] border border-blue-300/40"
          />
          <div className="splash-logo relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-3xl border border-app-border/80 bg-white shadow-[0_14px_40px_-14px_rgba(37,99,235,0.28)] p-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/sap-logo.png"
              alt="SAP GLAZING logo"
              className="h-full w-full object-contain"
              draggable={false}
            />
          </div>
        </div>

        {/* Animated App Name */}
        <div className="flex flex-col items-center text-center">
          <h1 className="splash-title text-2xl sm:text-[28px] font-bold text-app-text">
            SAP GLAZING
          </h1>
          <div className="splash-bar-track mt-2.5 h-[3px] w-36 overflow-hidden rounded-full bg-blue-100">
            <div className="splash-bar h-full rounded-full bg-gradient-to-r from-blue-500 via-blue-600 to-sky-400" />
          </div>

          {justInstalled ? (
            <span className="splash-badge mt-3.5 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              <Check className="h-3.5 w-3.5" />
              App Installed · Opening
            </span>
          ) : (
            <span className="splash-badge mt-2.5 text-[11px] font-medium tracking-[0.2em] uppercase text-app-muted">
              Attendance · {APP_VERSION}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
