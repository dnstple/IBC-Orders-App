'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { OrderRow } from '@/types/db';
import { isPickupOrder } from '@/lib/operational';
import { isSameDayCourier } from '@/lib/courier';
import { formatLondonTime } from '@/lib/dates';
import { finishedAt, finishedToday, startOfLondonDay } from '@/lib/fulfilled-today';

/**
 * Today's fulfilled orders, to reopen one and reprint its label or slip.
 * Closed by default and asks for nothing until it's opened, then reads only
 * today's rows. The app already keeps finished orders for 24 hours (see
 * cron/reconcile), so this stores nothing extra. Older ones are in Shopify.
 */
export function FulfilledToday({ board, refreshKey }: {
  board: 'pickups' | 'deliveries';
  /** Changes whenever the board reloads, so an open list stays current. */
  refreshKey: number;
}) {
  const [open, setOpen] = useState(false);
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabaseBrowser()
      .from('orders')
      .select('id, order_number, customer_name, closed_at, shopify_updated_at, pickup_requested, fulfillment_method, delivery_option')
      .eq('internal_status', 'fulfilled')
      .eq('test', false)
      .gte('shopify_updated_at', startOfLondonDay())
      .limit(100);
    setFailed(Boolean(error));
    if (!error) setOrders(finishedToday((data ?? []) as unknown as OrderRow[]));
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, refreshKey, load]);

  const mine = (orders ?? []).filter((o) => (isPickupOrder(o) || isSameDayCourier(o)) === (board === 'pickups'));

  return (
    <section className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center justify-between rounded-lg border border-cocoa-100 bg-white px-4 py-2 text-sm font-semibold text-cocoa-700 hover:border-cocoa-500"
      >
        <span>✓ Fulfilled today{open && orders ? ` · ${mine.length}` : ''}</span>
        <span aria-hidden>{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div className="mt-2 text-sm">
          {failed ? (
            <p role="alert" className="px-4 py-3 text-red-700">
              Couldn&apos;t load them. <button onClick={() => void load()} className="font-semibold underline">Try again</button>
            </p>
          ) : orders === null ? (
            <p className="px-4 py-3 text-stone-500">Loading…</p>
          ) : mine.length === 0 ? (
            <p className="px-4 py-3 text-stone-500">Nothing fulfilled yet today.</p>
          ) : (
            <ul className="divide-y divide-cocoa-100 rounded-lg border border-cocoa-100 bg-white">
              {mine.map((o) => (
                <li key={o.id}>
                  <Link href={`/orders/${o.id}`} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-cocoa-50">
                    <span className="font-semibold text-cocoa-900">{o.order_number}</span>
                    <span className="min-w-0 flex-1 truncate text-stone-600">{o.customer_name ?? 'Guest customer'}</span>
                    <span className="text-stone-500">{formatLondonTime(finishedAt(o)!)}</span>
                    <span aria-hidden className="text-stone-400">→</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 px-4 text-xs text-stone-500">Open an order to print its label or slip again. Earlier days are in Shopify.</p>
        </div>
      )}
    </section>
  );
}
