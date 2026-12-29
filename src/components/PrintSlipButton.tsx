'use client';

import { useState } from 'react';
import { printHtml } from '@/lib/print-pdf';
import { PROGRESS_CLASS, useShopPrinter } from '@/hooks/useShopPrinter';

/**
 * Prints the "YOUR ORDER" slip that goes in the box, on the same Munbyn as
 * the shipping label: from this computer, or on the Mac in the shop from
 * any device once that's set up in Settings. Allergen problems found on the website show here for
 * staff — they are never printed on the customer's slip.
 */
export function PrintSlipButton({ orderId, className, shopOnly = false }: {
  orderId: string;
  className: string;
  /** Phones and iPads can't reach the Munbyn, so only offer the shop Mac. */
  shopOnly?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const shop = useShopPrinter();

  async function printAtShop() {
    if (shop.progress?.tone === 'busy') return;
    setError(null);
    setWarnings(await shop.send(`/api/orders/${orderId}/print-slip`));
  }

  async function print() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/slip`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.html) throw new Error(json.error ?? `Couldn't make the slip (${res.status})`);
      setWarnings(json.warnings ?? []);
      printHtml(json.html);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn\'t make the slip');
    } finally {
      setBusy(false);
    }
  }

  if (shopOnly && !shop.station) return null;

  return (
    <div>
      {!shopOnly && (
        <button className={className} disabled={busy} onClick={print}>
          {busy ? 'Getting the slip…' : '🧾  Print order slip'}
        </button>
      )}
      {shop.station && (
        <button
          className={shopOnly ? className : 'mt-2 min-h-11 w-full rounded-lg border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:border-cocoa-500 disabled:opacity-60'}
          disabled={shop.progress?.tone === 'busy'}
          onClick={printAtShop}
        >
          🖨  Print slip at the shop
        </button>
      )}
      {shop.progress && (
        <p role="status" className={`mt-1 text-sm ${PROGRESS_CLASS[shop.progress.tone]}`}>{shop.progress.text}</p>
      )}
      <p className="mt-1 text-xs text-stone-500">The slip goes <strong>inside</strong> the box, on top of the items.</p>
      {error && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {error} <button onClick={print} className="font-semibold underline">Try again</button>
        </p>
      )}
      {warnings.length > 0 && (
        <div role="status" className="mt-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
          <p className="font-semibold">Check the allergens before this goes in the box (not printed on the slip):</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
