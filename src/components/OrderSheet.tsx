'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { OrderRow } from '@/types/db';
import { toOperationalOrder, statusBadgeClass } from '@/lib/operational';
import { isSameDayCourier } from '@/lib/courier';
import { formatLondonDate } from '@/lib/dates';
import { quickLinesByOrder, type QuickLine } from '@/lib/quick-view';
import { useOrderSheet } from '@/hooks/useOrderSheet';
import { useRealtimeOrders } from '@/hooks/useRealtimeOrders';
import { QuickItems } from '@/components/QuickItems';
import { combineSlipHtml } from '@/lib/order-slip-html';
import { printHtml } from '@/lib/print-pdf';

/**
 * Today's sheet: every order added with + on one page — who it's for and
 * everything in it, with a tick box per item for walking the shop.
 */
export function OrderSheet() {
  const sheet = useOrderSheet();
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [lines, setLines] = useState<Record<string, QuickLine[]>>({});
  const [error, setError] = useState<string | null>(null);
  const idsKey = sheet.ids.join(',');

  const load = useCallback(async () => {
    const ids = idsKey ? idsKey.split(',') : [];
    if (ids.length === 0) { setOrders([]); return; }
    const supabase = supabaseBrowser();
    const [{ data: o, error: e1 }, { data: li, error: e2 }] = await Promise.all([
      supabase.from('orders').select('*').in('id', ids),
      supabase.from('order_line_items')
        .select('order_id, quantity, refunded_quantity, sku, title, variant_title, properties').in('order_id', ids),
    ]);
    if (e1 || e2) { setError((e1 ?? e2)!.message); return; }
    setError(null);
    setOrders((o ?? []) as OrderRow[]);
    setLines(quickLinesByOrder(li ?? []));
  }, [idsKey]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeOrders(() => void load());

  // Keep the order they were added in.
  const ordered = useMemo(() => {
    const byId = new Map((orders ?? []).map((o) => [o.id, o]));
    return sheet.ids.map((id) => byId.get(id)).filter(Boolean) as OrderRow[];
  }, [orders, sheet.ids]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <h2 className="mr-auto text-base font-semibold text-cocoa-900">
          📋 Today&apos;s sheet <span className="font-normal text-stone-400">· {sheet.ids.length}</span>
        </h2>
        <PrintAllSlips orders={ordered} />
        <button onClick={() => window.print()} disabled={ordered.length === 0}
          className="min-h-11 rounded-lg border border-cocoa-100 bg-white px-4 py-2 text-sm font-semibold text-cocoa-700 hover:border-cocoa-500 disabled:opacity-50">
          Print sheet
        </button>
        <button onClick={() => { if (confirm("Take every order off today's sheet?")) sheet.clear(); }} disabled={sheet.ids.length === 0}
          className="min-h-11 rounded-lg border border-cocoa-100 bg-white px-4 py-2 text-sm font-semibold text-stone-600 hover:border-red-300 disabled:opacity-50">
          Clear sheet
        </button>
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">Couldn&apos;t load the orders: {error}</p>}

      {orders === null && !error && <div className="skeleton h-24 w-full" aria-busy="true" />}

      {orders !== null && sheet.ids.length === 0 && (
        <div className="rounded-xl border border-cocoa-100 bg-white p-8 text-center text-stone-600">
          Nothing on the sheet yet. Tap <b>+ Sheet</b> on an order on{' '}
          <Link href="/pickups" className="font-semibold text-cocoa-700 underline">Pickups</Link> or{' '}
          <Link href="/deliveries" className="font-semibold text-cocoa-700 underline">Deliveries</Link>, or use <b>+ Add today&apos;s</b>.
        </div>
      )}

      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))] print:block">
        {ordered.map((o) => <SheetOrder key={o.id} order={o} lines={lines[o.id] ?? []} onRemove={() => sheet.remove(o.id)} />)}
      </div>
    </div>
  );
}

export function SheetOrder({ order, lines, onRemove }: { order: OrderRow; lines: QuickLine[]; onRemove: () => void }) {
  let op: ReturnType<typeof toOperationalOrder>;
  try {
    op = toOperationalOrder(order);
  } catch {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        Order {order.order_number ?? ''} couldn&apos;t be displayed.{' '}
        <Link href={`/orders/${order.id}`} className="font-medium underline">Open it</Link>
        <button onClick={onRemove} className="ml-3 underline">Take off the sheet</button>
      </section>
    );
  }
  const isPickup = op.orderType === 'pickup';
  const courier = isSameDayCourier(order);
  const when = [
    op.operationalDate ? formatLondonDate(new Date(`${op.operationalDate}T12:00:00Z`)) : null,
    isPickup ? op.operationalTime : null,
  ].filter(Boolean).join(' · ');

  return (
    <section className="min-w-0 rounded-xl border border-cocoa-100 bg-white p-4 shadow-sm print:mb-3 print:break-inside-avoid print:shadow-none">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Link href={`/orders/${order.id}`} className="text-base font-semibold text-cocoa-900 hover:underline">{op.orderNumber}</Link>
        <span className="rounded-md bg-cocoa-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-cocoa-700 ring-1 ring-cocoa-100">
          {isPickup ? 'Pickup' : courier ? 'Courier' : 'Delivery'}
        </span>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${statusBadgeClass(op.nativeOrderStatus)}`}>{op.nativeOrderStatus}</span>
        <button onClick={onRemove} title="Take off the sheet"
          className="ml-auto min-h-9 rounded-md px-2 text-sm text-stone-400 hover:bg-stone-100 hover:text-stone-700 print:hidden">
          ✕
        </button>
      </div>
      <p className="mt-1 text-sm">
        <span className="font-medium">{order.customer_name?.trim() || 'Guest customer'}</span>
        {when && <span className="text-stone-600"> · {when}</span>}
      </p>
      {order.note?.trim() && (
        <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200">
          📝 {order.note.trim()}
        </p>
      )}
      <div className="mt-2 border-t border-stone-100 pt-2">
        <QuickItems orderId={order.id} lines={lines} label={`Items in ${op.orderNumber}`} />
      </div>
    </section>
  );
}

/**
 * Every order slip on the sheet in one print job, one 4×6 label each, in
 * sheet order. Slips that fail are named; the rest still print.
 */
function PrintAllSlips({ orders }: { orders: OrderRow[] }) {
  const [progress, setProgress] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<Array<{ order: string; text: string }>>([]);

  async function printAll() {
    if (progress || orders.length === 0) return;
    setFailed([]);
    setWarnings([]);
    const html: Array<string | null> = new Array(orders.length).fill(null);
    const bad: string[] = [];
    const warn: Array<{ order: string; text: string }> = [];
    let done = 0;
    let next = 0;
    setProgress(`Getting slips… 0 of ${orders.length}`);
    // A few at a time: each slip reads the order and allergens from Shopify.
    const worker = async () => {
      while (next < orders.length) {
        const i = next++;
        const o = orders[i];
        try {
          const res = await fetch(`/api/orders/${o.id}/slip`, { cache: 'no-store' });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json.html) throw new Error();
          html[i] = json.html;
          for (const w of (json.warnings ?? []) as string[]) warn.push({ order: o.order_number, text: w });
        } catch {
          bad.push(o.order_number);
        }
        done += 1;
        setProgress(`Getting slips… ${done} of ${orders.length}`);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setProgress(null);
    setFailed(bad);
    setWarnings(warn);
    const ok = html.filter((h): h is string => Boolean(h));
    if (ok.length) printHtml(combineSlipHtml(ok));
  }

  return (
    <>
      <button onClick={printAll} disabled={Boolean(progress) || orders.length === 0}
        className="min-h-11 rounded-lg bg-cocoa-700 px-4 py-2 text-sm font-semibold text-white hover:bg-cocoa-600 disabled:opacity-60">
        {progress ?? `🧾 Print all slips (${orders.length})`}
      </button>
      {(failed.length > 0 || warnings.length > 0) && (
        <div className="basis-full space-y-2">
          {failed.length > 0 && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200">
              Couldn&apos;t get the slip for {failed.join(', ')}. The others printed. Try again, or print those from the order.
            </p>
          )}
          {warnings.length > 0 && (
            <div role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
              <p className="font-semibold">Check the allergens before these go in the box (not printed on the slips):</p>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {warnings.map((w, i) => <li key={i}><b>{w.order}</b>: {w.text}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </>
  );
}
