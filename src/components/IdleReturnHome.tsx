'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';

/** How long a screen sits untouched before it goes back to Pickups. */
const IDLE_MS = 10 * 60000;
const HOME = '/pickups';

/**
 * The shop iPad/computer drifts back to the Pickups board when nobody has
 * touched it for a while, so the next person always starts from the live
 * list. Never interrupts work in progress: an open packing/label screen or
 * a field someone is typing in keeps the page where it is.
 */
export function IdleReturnHome() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (pathname === HOME) return;
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));

    const check = () => {
      if (Date.now() - last < IDLE_MS) return;
      const busy =
        document.querySelector('[aria-modal="true"]') ||
        document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');
      if (busy) return;
      router.push(HOME);
    };
    const timer = setInterval(check, 30000);
    // A tablet waking from sleep should go home straight away if it's been long enough.
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      events.forEach((e) => window.removeEventListener(e, touch));
    };
  }, [pathname, router]);

  return null;
}
