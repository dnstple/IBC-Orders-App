'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { OrderRow, LineItemRow } from '@/types/db';
import { isPickupOrder, sortLeaveTime, sortDelivery, operationalDateKey } from '@/lib/operational';
import { isSameDayCourier, isDeliveryChargeLine } from '@/lib/courier';
import { dayGroupLabel, formatLondonDate, formatLondonFull, londonDateKey } from '@/lib/dates';
import { OrderCard } from '@/components/OrderCard';
import { FulfilledToday } from '@/components/FulfilledToday';
import { tileFlagsByOrder, withoutHamperHeaders, type TileFlags } from '@/lib/tile-flags';
import { useRealtimeOrders } from '@/hooks/useRealtimeOrders';
import { useNewOrderAlert } from '@/hooks/useNewOrderAlert';
import { dueToPostToday, postDayHeading, shipByDate } from '@/lib/ship-by';
import { IDLE_EVENT } from '@/components/IdleReturnHome';
import { quickLinesByOrder, type QuickLine } from '@/lib/quick-view';
import Link from 'next/link';
import { useSlipJobs } from '@/hooks/useSlipJobs';
import { itemsKeysByOrder, slipState } from '@/lib/auto-slips';

const GRID = 'grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))]';
const RETRY_DELAYS = [2000, 8000]; // limited backoff — never infinite
const TERMINAL = ['fulfilled', 'cancelled', 'refunded'];

/**
 * Pickups / Deliveries boards. Live (non-fulfilled, non-cancelled) orders
 * only, grouped by day and ordered strictly by time: pickups by collection
 * slot, deliveries by the day they must be POSTED, then order time. Overdue days surface at the top in amber.
 */
export function OrdersBoard({ board }: { board: 'pickups' | 'deliveries' }) {
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [itemCounts, setItemCounts] = useState<Record<string, number>>({});
  const [tileFlags, setTileFlags] = useState<Record<string, TileFlags>>({});
  const [slipKeys, setSlipKeys] = useState<Record<string, string>>({});
  const [quickLines, setQuickLines] = useState<Record<string, QuickLine[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastGoodAt, setLastGoodAt] = useState<Date | null>(null);
  const retryCount = useRef(0);
  const loading = useRef(false);

  const load = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const supabase = supabaseBrowser();
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .not('internal_status', 'in', `(${TERMINAL.join(',')})`)
        .order('operational_date', { ascending: true })
        .limit(500);
      if (error) throw new Error(error.message);

      const rows = (data ?? []) as OrderRow[];
      setOrders(rows);
      setLoadError(null);
      setLastGoodAt(new Date());
      retryCount.current = 0;

      const ids = rows.map((o) => o.id);
      if (ids.length) {
        const { data: li } = await supabase
          .from('order_line_items')
          .select('order_id, quantity, refunded_quantity, sku, title, variant_title, properties')
          .in('order_id', ids);
        const lines = (li ?? []) as Pick<LineItemRow, 'order_id' | 'quantity' | 'refunded_quantity' | 'sku' | 'title' | 'variant_title' | 'properties'>[];
        const counts: Record<string, number> = {};
        for (const item of withoutHamperHeaders(lines)) {
          if (isDeliveryChargeLine(item.sku)) continue; // the charge is not a thing
          counts[item.order_id] = (counts[item.order_id] ?? 0) + item.quantity;
        }
        setItemCounts(counts);
        setTileFlags(tileFlagsByOrder(lines));
        setSlipKeys(itemsKeysByOrder(lines));
        setQuickLines(quickLinesByOrder(lines));
      }
    } catch (err) {
      const message = !navigator.onLine
        ? 'You appear to be offline.'
        : err instanceof Error ? err.message : 'Could not refresh orders.';
      setLoadError(message);
      const delay = RETRY_DELAYS[retryCount.current];
      if (delay != null) {
        retryCount.current += 1;
        setTimeout(() => { loading.current = false; void load(); }, delay);
      }
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onOnline = () => { retryCount.current = 0; void load(); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [load]);
  useRealtimeOrders(() => void load());

  // Left alone for a while: close the quick views, back to plain tiles.
  useEffect(() => {
    const collapse = () => setExpanded(new Set());
    window.addEventListener(IDLE_EVENT, collapse);
    return () => window.removeEventListener(IDLE_EVENT, collapse);
  }, []);

  // Same-day courier orders live on the Pickups screen: a courier order is
  // a pickup with a rider, and one screen should answer "what is leaving
  // this building today, and when".
  const visible = useMemo(
    () =>
      (orders ?? []).filter((o) => {
        if (o.test) return false;
        const belongsWithPickups = isPickupOrder(o) || isSameDayCourier(o);
        return board === 'pickups' ? belongsWithPickups : !belongsWithPickups;
      }),
    [orders, board]
  );

  const slips = useSlipJobs(visible.map((o) => o.id));

  const hasUnread = useMemo(() => visible.some((o) => o.internal_status === 'new'), [visible]);
  useNewOrderAlert(hasUnread);

  /** Old orders with no delivery choice have no posting day, so they get their own group. */
  const undated = useMemo(
    () => (board === 'deliveries' ? sortDelivery(visible.filter((o) => !shipByDate(o))) : []),
    [visible, board]
  );

  /** Day groups, ascending; within each day strictly by time. */
  const days = useMemo(() => {
    const dated = board === 'deliveries' ? visible.filter((o) => shipByDate(o)) : visible;
    const byDay = new Map<string, OrderRow[]>();
    for (const o of dated) {
      const key = (board === 'deliveries' ? shipByDate(o) : null) ?? operationalDateKey(o);
      const list = byDay.get(key) ?? [];
      list.push(o);
      byDay.set(key, list);
    }
    return [...byDay.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([dateKey, list]) => ({
        dateKey,
        orders: board === 'pickups' ? sortLeaveTime(list) : sortDelivery(list),
      }));
  }, [visible, board]);

  const todayKey = londonDateKey(new Date());

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  const todayCount = board === 'deliveries' ? dueToPostToday(visible).length : 0;

  const card = (o: OrderRow) => (
    <OrderCard
      key={o.id} order={o} itemCount={itemCounts[o.id]} flags={tileFlags[o.id]} slip={slipState(slips.byOrder[o.id] ?? [], slipKeys[o.id])} onActioned={() => void load()}
      lines={quickLines[o.id] ?? []} expanded={expanded.has(o.id)} onToggleExpanded={() => toggleExpanded(o.id)}
    />
  );

  if (orders === null && loadError) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-800">
        <p className="font-medium">Couldn&apos;t load orders</p>
        <p className="mt-1 break-words text-sm">{loadError}</p>
        <button onClick={() => { retryCount.current = 0; void load(); }}
          className="mt-3 min-h-11 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white">
          Retry
        </button>
      </div>
    );
  }

  if (orders === null) {
    return (
      <div className="space-y-5" aria-busy="true" aria-label="Loading orders">
        <div className="skeleton h-4 w-40" />
        <div className={GRID}>
          {[...Array(4)].map((_, i) => <SkeletonCard key={i} />)}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-full space-y-8">
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">
          <span className="min-w-0 flex-1 break-words">
            Shopify sync failed. Showing data from {lastGoodAt ? formatLondonFull(lastGoodAt) : 'the last successful refresh'}.
          </span>
          <button onClick={() => { retryCount.current = 0; void load(); }}
            className="min-h-9 rounded-md border border-amber-300 px-3 py-1 text-xs font-semibold hover:bg-amber-100">
            Retry sync
          </button>
        </div>
      )}
      {board === 'deliveries' && (
        <Link
          href="/sheet"
          className="flex min-h-14 w-full items-center justify-center gap-3 rounded-xl bg-cocoa-700 px-5 py-3 text-lg font-semibold text-white hover:bg-cocoa-600"
        >
          See today&apos;s deliveries
          <span className="rounded-full bg-white/20 px-3 py-0.5 text-base">{todayCount}</span>
        </Link>
      )}

      {days.length === 0 && undated.length === 0 && (
        <div className="rounded-xl border border-cocoa-100 bg-white p-10 text-center text-stone-500">
          No open {board === 'pickups' ? 'pickup' : 'delivery'} orders. 🎉
        </div>
      )}

      {undated.length > 0 && (
        <section className="min-w-0">
          <h2 className="mb-3 border-b border-cocoa-100 pb-1.5 text-base font-semibold text-cocoa-900">
            No posting day set <span className="font-normal text-stone-400">· {undated.length}</span>
          </h2>
          <div className={GRID}>
            {undated.map((o) => (
              card(o)
            ))}
          </div>
        </section>
      )}

      {days.map(({ dateKey, orders: dayOrders }) => {
        const overdue = dateKey < todayKey;
        const label = board === 'deliveries'
          ? postDayHeading(dateKey).text
          : overdue
            ? `Overdue — ${formatLondonDate(new Date(`${dateKey}T12:00:00Z`))}`
            : dayGroupLabel(new Date(`${dateKey}T12:00:00Z`));
        return (
          <section key={dateKey} className="min-w-0">
            <h2 className={`mb-3 border-b pb-1.5 text-base font-semibold ${
              overdue ? 'border-red-200 text-red-700' : 'border-cocoa-100 text-cocoa-900'
            }`}>
              {label} <span className="font-normal text-stone-400">· {dayOrders.length}</span>
            </h2>
            <div className={GRID}>
              {dayOrders.map((o) => (
                card(o)
              ))}
            </div>
          </section>
        );
      })}

      <FulfilledToday board={board} refreshKey={lastGoodAt?.getTime() ?? 0} />
    </div>
  );
}

function SkeletonCard() {
  return (
    <div className="w-full min-w-0 rounded-xl border border-cocoa-100 bg-white p-4" aria-hidden>
      <div className="flex items-center gap-2">
        <div className="skeleton h-5 w-16" />
        <div className="skeleton h-5 w-14" />
        <div className="skeleton ml-auto h-5 w-24 rounded-full" />
      </div>
      <div className="skeleton mt-3 h-4 w-44" />
      <div className="mt-2 flex items-center justify-between">
        <div className="skeleton h-4 w-32" />
        <div className="skeleton h-4 w-20" />
      </div>
    </div>
  );
}
