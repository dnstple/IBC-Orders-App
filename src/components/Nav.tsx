'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { useRealtimeOrders } from '@/hooks/useRealtimeOrders';
import { isPickupOrder } from '@/lib/operational';
import { isSameDayCourier } from '@/lib/courier';
import { SUPPLIES_EVENT } from '@/lib/supplies';
import type { OrderRow } from '@/types/db';

type Board = 'pickups' | 'deliveries';

const TABS: Array<{ href: string; label: string; board?: Board; adminOnly?: boolean }> = [
  { href: '/pickups', label: 'Pickups', board: 'pickups' },
  { href: '/deliveries', label: 'Deliveries', board: 'deliveries' },
  { href: '/supplies', label: 'Supplies' },
  { href: '/visit-emails', label: 'Visit emails', adminOnly: true },
  { href: '/settings', label: 'Settings' },
];

const TERMINAL = ['fulfilled', 'cancelled', 'refunded'];

type Counts = Record<Board, { open: number; unread: number }>;

/**
 * Open and new-order counts per board, live — so someone on Pickups can
 * see at a glance that Deliveries has orders waiting. Same split as the
 * boards: same-day courier orders count as Pickups.
 */
function useBoardCounts(): Counts | null {
  const [counts, setCounts] = useState<Counts | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabaseBrowser()
      .from('orders')
      .select('internal_status, test, pickup_requested, fulfillment_method, delivery_option')
      .not('internal_status', 'in', `(${TERMINAL.join(',')})`)
      .limit(1000);
    if (error) return; // badges are a convenience — keep the last good counts
    const next: Counts = { pickups: { open: 0, unread: 0 }, deliveries: { open: 0, unread: 0 } };
    for (const o of (data ?? []) as OrderRow[]) {
      if (o.test) continue;
      const board: Board = isPickupOrder(o) || isSameDayCourier(o) ? 'pickups' : 'deliveries';
      next[board].open += 1;
      if (o.internal_status === 'new') next[board].unread += 1;
    }
    setCounts(next);
  }, []);

  useEffect(() => { void load(); }, [load]);
  useRealtimeOrders(() => void load(), 'orders-nav-counts');
  return counts;
}

/** Supply requests nobody has sorted yet. */
function useOpenSupplies(pathname: string): number {
  const [open, setOpen] = useState(0);
  useEffect(() => {
    const load = async () => {
      const { count, error } = await supabaseBrowser().from('supply_requests').select('id', { count: 'exact', head: true }).eq('status', 'open');
      if (!error) setOpen(count ?? 0);
    };
    void load();
    window.addEventListener(SUPPLIES_EVENT, load);
    return () => window.removeEventListener(SUPPLIES_EVENT, load);
  }, [pathname]);
  return open;
}

export function Nav({ role }: { role?: 'staff' | 'manager' | 'admin' }) {
  const pathname = usePathname();
  const counts = useBoardCounts();
  const supplies = useOpenSupplies(pathname);

  // No tab bar inside an order — the Back button handles navigation there,
  // and this sidesteps legacy iPads mispainting the fixed bar on scroll.
  if (pathname.startsWith('/orders/')) return null;
  const tabs = TABS.filter((t) => !t.adminOnly || role === 'admin');

  return (
    <nav
      aria-label="Main"
      className="ib-tabbar z-10 w-full max-w-full border-t border-cocoa-100 bg-white pb-[env(safe-area-inset-bottom)] sm:rounded-xl sm:border sm:pb-0"
    >
      <div className={`mx-auto grid w-full max-w-5xl ${tabs.length === 5 ? 'grid-cols-5' : 'grid-cols-4'}`}>
        {tabs.map((t) => {
          const active = pathname.startsWith(t.href);
          const c = t.board && counts ? counts[t.board]
            : t.href === '/supplies' && supplies > 0 ? { open: supplies, unread: 0 } : null;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? 'page' : undefined}
              aria-label={c ? `${t.label}: ${c.open} open${c.unread ? `, ${c.unread} new` : ''}` : t.label}
              className={`relative flex min-h-11 items-center justify-center gap-1.5 px-1 py-3 text-center text-xs sm:px-2 sm:text-sm font-medium transition sm:py-2.5 ${
                active ? 'text-cocoa-700 sm:rounded-lg sm:bg-cocoa-50' : 'text-stone-500 hover:text-cocoa-600'
              } ${active ? 'max-sm:border-t-2 max-sm:border-cocoa-600 max-sm:bg-cocoa-50/60' : ''}`}
            >
              <span className="truncate">{t.label}</span>
              {c && c.unread > 0 && (
                <span className="shrink-0 animate-pulse rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold leading-tight text-white max-sm:absolute max-sm:right-0.5 max-sm:top-0.5 max-sm:px-1.5">
                  {c.unread}<span className="max-sm:hidden"> new</span>
                </span>
              )}
              {c && c.unread === 0 && c.open > 0 && (
                <span className="shrink-0 rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-semibold leading-tight text-stone-700 max-sm:absolute max-sm:right-0.5 max-sm:top-0.5 max-sm:px-1.5">
                  {c.open}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
