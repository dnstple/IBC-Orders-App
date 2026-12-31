'use client';

import { useCallback, useState } from 'react';
import { printHtml } from '@/lib/print-pdf';
import { useShopPrinter } from '@/hooks/useShopPrinter';
import { PrintDialog } from '@/components/PrintDialog';

/**
 * Prints the "YOUR ORDER" slip that goes in the box, at the shop or on this
 * computer. Allergen problems found on the website show here for staff —
 * they are never printed on the customer's slip.
 */
export function PrintSlipButton({ orderId, className, label = 'Print order slip', onSent }: {
  orderId: string; className: string; label?: string;
  /** The slip is on its way to the shop printer. */
  onSent?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const shop = useShopPrinter();
  const close = useCallback(() => setOpen(false), []);

  async function printAtShop() {
    if (shop.progress?.tone === 'busy') return;
    setError(null);
    setWarnings(await shop.send(`/api/orders/${orderId}/print-slip`));
    onSent?.();
  }

  async function printHere() {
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

  return (
    <>
      <button type="button" className={className} onClick={() => { void shop.refresh(); setOpen(true); }}>
        {label}
      </button>
      {open && (
        <PrintDialog
          title={label}
          note={<>The slip goes <strong>inside</strong> the box, on top of the items.</>}
          station={shop.station} shopProgress={shop.progress}
          onShop={() => void printAtShop()} onComputer={() => void printHere()}
          computerBusy={busy ? 'Getting the slip…' : null}
          onClose={close}
        >
          {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
          {warnings.length > 0 && (
            <div role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
              <p className="font-semibold">Check the allergens before this goes in the box (not printed on the slip):</p>
              <ul className="mt-1 list-disc space-y-1 pl-4">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
        </PrintDialog>
      )}
    </>
  );
}
