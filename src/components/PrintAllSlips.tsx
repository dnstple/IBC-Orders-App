'use client';

import { useCallback, useState } from 'react';
import type { OrderRow } from '@/types/db';
import { combineSlipHtml } from '@/lib/order-slip-combine';
import { printHtml } from '@/lib/print-pdf';
import { useShopPrinter } from '@/hooks/useShopPrinter';
import { PrintDialog } from '@/components/PrintDialog';

type Warning = { order: string; text: string };

/** Every order slip on the page, one label each, in page order. Slips that fail are named; the rest still print. */
export function PrintAllSlips({ orders, again = false, some = false }: {
  orders: OrderRow[];
  /** They've all printed once already. */
  again?: boolean;
  /** Others on the page have printed; these are the ones left. */
  some?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const shop = useShopPrinter();
  const close = useCallback(() => setOpen(false), []);

  async function printHere() {
    if (progress) return;
    setFailed([]);
    setWarnings([]);
    const html: Array<string | null> = new Array(orders.length).fill(null);
    const bad: string[] = [];
    const warn: Warning[] = [];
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

  async function printAtShop() {
    if (shop.progress?.tone === 'busy') return;
    setFailed([]);
    setWarnings([]);
    const r = await shop.sendMany(orders.map((o) => ({ name: o.order_number, url: `/api/orders/${o.id}/print-slip` })));
    setFailed(r.failed);
    setWarnings(r.warnings);
  }

  return (
    <>
      <button type="button" onClick={() => { void shop.refresh(); setOpen(true); }} disabled={orders.length === 0}
        className="min-h-12 rounded-xl bg-cocoa-700 px-5 py-2.5 text-base font-semibold text-white hover:bg-cocoa-600 disabled:opacity-60">
        {again ? 'Reprint all order slips' : some ? 'Print the missing slips' : 'Print all order slips'} ({orders.length})
      </button>
      {open && (
        <PrintDialog
          title={`Print ${orders.length} order slip${orders.length === 1 ? '' : 's'}`}
          note={<>One slip per order, in the same order as this page. Each goes <strong>inside</strong> its box.</>}
          station={shop.station} shopProgress={shop.progress}
          onShop={() => void printAtShop()} onComputer={() => void printHere()}
          computerBusy={progress} onClose={close}
        >
          {failed.length > 0 && (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200">
              No slip was made for {failed.join(', ')}. The others were sent. Print those from the order.
            </p>
          )}
          {warnings.length > 0 && (
            <div role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
              <p className="font-semibold">Check the allergens before these go in the box (not printed on the slips):</p>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {warnings.map((w, i) => <li key={i}><b>{w.order}</b>: {w.text}</li>)}
              </ul>
            </div>
          )}
        </PrintDialog>
      )}
    </>
  );
}
