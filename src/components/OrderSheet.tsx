'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { OrderRow } from '@/types/db';
import { formatLondonDate } from '@/lib/dates';
import { dueToPostToday, shipBy, shipByDate, shipDayLabel } from '@/lib/ship-by';
import { quickLinesByOrder, type QuickLine, type QuickLineSource } from '@/lib/quick-view';
import { tileFlagsByOrder, type TileFlags } from '@/lib/tile-flags';
import { useRealtimeOrders } from '@/hooks/useRealtimeOrders';
import { QuickItems } from '@/components/QuickItems';
import { PrintAllSlips } from '@/components/PrintAllSlips';
import { SlipTag } from '@/components/SlipStatus';
import { useSlipJobs } from '@/hooks/useSlipJobs';
import { itemsKeysByOrder, slipState, type SlipState } from '@/lib/auto-slips';

/** Today's deliveries: everything to post today (and anything late), order by order, on one page. */
export function OrderSheet() {
  const [open, setOpen] = useState<OrderRow[] | null>(null);
  const [lines, setLines] = useState<Record<string, QuickLine[]>>({});
  const [flags, setFlags] = useState<Record<string, TileFlags>>({});
  const [error, setError] = useState<string | null>(null);

  const [slipKeys, setSlipKeys] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const supabase = supabaseBrowser();
    const { data, error: e1 } = await supabase.from('orders').select('*')
      .not('internal_status', 'in', '(fulfilled,cancelled,refunded)').limit(500);
    if (e1) { setError(e1.message); return; }
    const rows = (data ?? []) as OrderRow[];
    const ids = dueToPostToday(rows).map((o) => o.id);
    if (ids.length) {
      const { data: li, error: e2 } = await supabase.from('order_line_items')
        .select('order_id, quantity, refunded_quantity, sku, title, variant_title, properties').in('order_id', ids);
      if (e2) { setError(e2.message); return; }
      setSlipKeys(itemsKeysByOrder((li ?? []) as QuickLineSource[]));
      setLines(quickLinesByOrder((li ?? []) as QuickLineSource[]));
      setFlags(tileFlagsByOrder((li ?? []) as QuickLineSource[]));
    }
    setError(null);
    setOpen(rows);
  }, []);

  useEffect(() => { void load(); }, [load]);
  useRealtimeOrders(() => void load());

  const today = useMemo(() => dueToPostToday(open ?? []), [open]);
  const slips = useSlipJobs(today.map((o) => o.id), 15_000);
  const slipOf = (o: OrderRow) => slipState(slips.byOrder[o.id] ?? [], slipKeys[o.id]);
  /** Nothing to print: it's on paper and still right, or the box is already packed. */
  const slipDone = (o: OrderRow) => { const s = slipOf(o); return o.internal_status === 'packed' || (s.kind === 'printed' && !s.changed); };
  const printed = today.filter(slipDone).length;
  // Nothing to do today: say when the next one is.
  const next = useMemo(() => {
    const days = (open ?? []).filter((o) => !o.test && shipBy(o)).map((o) => shipByDate(o)!).sort();
    return days[0] ?? null;
  }, [open]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/deliveries" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-600 hover:border-cocoa-500">
        <span aria-hidden>←</span> All deliveries
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-cocoa-900">Today&apos;s deliveries</h2>
          <p className="text-sm text-stone-600">
            {formatLondonDate(new Date())}{open && ` · ${today.length} to post`}
            {slips.loaded && printed > 0 && ` · ${printed === today.length ? 'all slips done' : `${printed} of ${today.length} slips done`}`}
          </p>
        </div>
        {today.length > 0 && slips.loaded && (
          <PrintAllSlips orders={printed === today.length ? today : today.filter((o) => !slipDone(o))} again={printed === today.length} some={printed > 0} />
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          Couldn&apos;t load the orders: {error} <button onClick={() => void load()} className="font-semibold underline">Try again</button>
        </p>
      )}
      {open === null && !error && <div className="skeleton h-40 w-full" aria-busy="true" />}
      {open !== null && today.length === 0 && (
        <div className="rounded-xl border border-cocoa-100 bg-white p-8 text-center text-stone-600">
          Nothing to post today.{next && <> Next: <b>{shipDayLabel(next)}</b>.</>}
        </div>
      )}

      {today.length > 0 && (
        <div className="divide-y-2 divide-cocoa-100 rounded-xl border border-cocoa-100 bg-white">
          {today.map((o) => <SheetOrder key={o.id} order={o} lines={lines[o.id] ?? []} flags={flags[o.id]} slip={slipOf(o)} />)}
        </div>
      )}
    </div>
  );
}

function SheetOrder({ order, lines, flags, slip }: { order: OrderRow; lines: QuickLine[]; flags?: TileFlags; slip: SlipState }) {
  const ship = shipBy(order);
  return (
    <section className="p-4 sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
      <div className="mb-2 min-w-0 sm:mb-0">
        <Link href={`/orders/${order.id}`} className="text-lg font-semibold text-cocoa-900 hover:underline">{order.order_number}</Link>
        <p className="break-words text-sm font-medium text-stone-700">{order.customer_name?.trim() || 'Guest customer'}</p>
        {ship?.state === 'overdue' && <p className="mt-1 text-sm font-semibold text-red-700">Late: due {shipDayLabel(ship.date)}</p>}
        {flags?.hamper && <p className="mt-1 text-sm font-semibold text-emerald-800">🧺 Wicker basket</p>}
        {['preparing', 'packed'].includes(order.internal_status) && (
          <p className="mt-1 text-sm text-indigo-800">{order.internal_status === 'packed' ? 'Packed' : 'Being prepared'}</p>
        )}
        <div className="mt-1.5"><SlipTag state={slip} /></div>
      </div>
      <div className="min-w-0">
        {order.note?.trim() && (
          <p className="mb-2 whitespace-pre-wrap break-words rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-900 ring-1 ring-amber-200">
            📝 {order.note.trim()}
          </p>
        )}
        <QuickItems orderId={order.id} lines={lines} label={`Items in ${order.order_number}`} />
      </div>
    </section>
  );
}
