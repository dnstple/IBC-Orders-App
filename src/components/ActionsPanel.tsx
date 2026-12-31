'use client';

import { isBoxedHamperHeader } from '@/lib/tile-flags';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { OrderRow, FulfillmentGroupRow, LineItemRow, ShippingLabelRow } from '@/types/db';
import { toast } from '@/components/Toaster';
import { PackingFlow } from '@/components/PackingFlow';
import { LabelFlow } from '@/components/LabelFlow';
import { PrintSlipButton } from '@/components/PrintSlipButton';
import { SlipBanner } from '@/components/SlipStatus';
import { useSlipJobs } from '@/hooks/useSlipJobs';
import { slipState } from '@/lib/auto-slips';
import { isDemoOrder } from '@/lib/demo';

/**
 * Order workflow (server-enforced; buttons are convenience):
 *   New            → Acknowledge Order            (internal)
 *   Acknowledged   → Mark ready for pickup        (Shopify mutation, pickup only)
 *   Ready          → Mark fulfilled               (confirmation, Shopify fulfilmentCreate)
 *   Fulfilled      → completed / disabled
 * Delivery orders: Acknowledge → Preparing → Packed → Courier booked →
 * Mark fulfilled. No fake "ready" state is invented for delivery.
 * Shipping orders: Preparing → Packed → Royal Mail label bought & printed
 * in-app (LabelFlow); buying a Shopify Shipping label fulfils the order.
 * Every action disables while running, blocks double-clicks, reports
 * failures, and re-syncs state from Shopify rather than assuming success.
 */
export function ActionsPanel({ order, groups, lineItems, slipKey, role, label }: {
  order: OrderRow;
  groups: FulfillmentGroupRow[];
  lineItems: LineItemRow[];
  /** Fingerprint of every line, to spot an order that changed after its slip printed. */
  slipKey: string;
  role: 'staff' | 'manager' | 'admin';
  label: ShippingLabelRow | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<'fulfill' | 'courier' | 'packing' | 'label' | null>(null);

  const slips = useSlipJobs([order.id], 10_000);
  const slip = slipState(slips.byOrder[order.id] ?? [], slipKey);
  const slipLabel = slip.kind === 'printed' ? 'Reprint order slip' : 'Print order slip';
  const slipDone = slip.kind === 'printed' && !slip.changed;

  const isPickup = order.pickup_requested || order.fulfillment_method === 'pickup';
  const isDelivery = !isPickup && ['local_delivery', 'shipping'].includes(order.fulfillment_method);
  // Posted orders get their Royal Mail label inside the app.
  const isShipping = isDelivery && order.fulfillment_method === 'shipping';
  const hasLabel = label?.status === 'purchased' || label?.status === 'pending';
  const status = order.internal_status;
  const packed = ['packed', 'courier_booked'].includes(status);
  const terminal = ['fulfilled', 'cancelled', 'refunded'].includes(status);
  const hasOpenPickupGroup = useMemo(
    () => groups.some((g) => g.delivery_method_type === 'PICK_UP' && !['CLOSED', 'CANCELLED'].includes(g.status)),
    [groups]
  );

  async function call(label: string, url: string, body?: unknown, successMsg?: string) {
    if (busy) return false; // double-click guard
    setBusy(label);
    setError(null);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = json.detail ? `${json.error}: ${json.detail}` : json.error ?? `Failed (${res.status})`;
        setError(message);
        toast(`${order.order_number}: ${message}`, 'error');
        return false;
      }
      if (successMsg) toast(successMsg, 'success');
      router.refresh(); // state comes back from the server, never assumed
      return true;
    } catch {
      setError('Network error — check your connection and try again.');
      toast('Network error — the order was not changed.', 'error');
      return false;
    } finally {
      setBusy(null);
    }
  }

  // Two big buttons, then small ones for everything less common.
  const big = 'w-full min-h-16 rounded-xl px-4 py-3 text-base font-semibold transition disabled:opacity-60';
  const primary = `${big} bg-cocoa-700 text-white hover:bg-cocoa-600`;
  const secondary = `${big} border-2 border-cocoa-700 bg-white text-cocoa-700 hover:bg-cocoa-50`;
  const success = `${big} bg-emerald-600 text-white hover:bg-emerald-700`;
  const small = 'min-h-11 rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:border-cocoa-500 disabled:opacity-60';

  /** Packing item by item. A new order counts as acknowledged once someone starts it. */
  async function prepare() {
    if (status === 'preparing') return setModal('packing');
    const ok = await call('prep', `/api/orders/${order.id}/status`, { status: 'preparing' });
    if (ok) setModal('packing');
  }

  if (terminal) {
    const reprint = status === 'fulfilled' && isShipping && label?.status === 'purchased';
    return (
      <section aria-label="Actions" className="space-y-3">
        <p className="rounded-xl bg-stone-100 px-5 py-3 text-base text-stone-700">
          {status === 'fulfilled' ? '✓ This order is finished.' : `This order is ${status}.`}
          {reprint && label.tracking_number && <> Royal Mail tracking <span className="font-mono">{label.tracking_number}</span></>}
        </p>
        {status === 'fulfilled' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <PrintSlipButton orderId={order.id} label={slipLabel} onSent={slips.refresh} className={secondary} />
            {reprint && <button className={secondary} onClick={() => setModal('label')}>Print shipping label again</button>}
          </div>
        )}
        {modal === 'label' && (
          <LabelFlow order={order} initialLabel={label} onClose={() => setModal(null)} onDone={() => setModal(null)} />
        )}
      </section>
    );
  }

  // Escape hatch: when Shopify has no open local-pickup fulfilment order (a
  // slot-booked order that checked out on a shipping rate, like #1108), the
  // Ready stage is impossible, so offer fulfilment directly.
  const pickupDone = isPickup && (status === 'ready_for_pickup' || (!hasOpenPickupGroup && ['acknowledged', 'preparing'].includes(status)));
  const canFulfil = isDelivery && ['preparing', 'packed', 'courier_booked'].includes(status);
  // Same-day courier and local deliveries end with a handover, not a label.
  const handover = canFulfil && !isShipping && packed;

  return (
    <section aria-label="Actions" className="space-y-3">
      {slips.loaded && <SlipBanner order={order} state={slip} autoOn={slips.autoOn} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {/* Step one: the "YOUR ORDER" slip. The kitchen makes the order from it, then it goes in the box. */}
        <PrintSlipButton orderId={order.id} label={slipLabel} onSent={slips.refresh} className={secondary} />

        {!isDelivery && status === 'new' && (
          <button className={primary} disabled={busy !== null}
            onClick={() => call('ack', `/api/orders/${order.id}/acknowledge`, undefined, `${order.order_number} acknowledged`)}>
            {busy === 'ack' ? 'Updating…' : 'Acknowledge order'}
          </button>
        )}
        {isPickup && status !== 'new' && status !== 'ready_for_pickup' && hasOpenPickupGroup && (
          <button className={success} disabled={busy !== null}
            onClick={() => call('ready', `/api/orders/${order.id}/ready-for-pickup`, undefined, `${order.order_number} marked ready — customer notified`)}>
            {busy === 'ready' ? 'Updating…' : 'Mark ready for pickup'}
            <span className="block text-sm font-normal">Emails the customer</span>
          </button>
        )}
        {pickupDone && (
          <button className={primary} disabled={busy !== null} onClick={() => setModal('fulfill')}>Mark collected…</button>
        )}

        {isDelivery && !packed && !hasLabel && (
          <button className={primary} disabled={busy !== null} onClick={() => void prepare()}>
            {busy === 'prep' ? 'Opening…' : isShipping ? 'Prepare order & print shipping label' : 'Prepare order'}
            {status === 'preparing' && <span className="block text-sm font-normal">Already started. Carry on packing.</span>}
          </button>
        )}
        {isShipping && (packed || hasLabel) && (
          <button className={hasLabel && label?.status === 'purchased' ? secondary : primary} disabled={busy !== null} onClick={() => setModal('label')}>
            {label?.status === 'purchased' ? 'Print shipping label again'
              : label?.status === 'pending' ? 'Label being bought…'
              : 'Buy & print shipping label'}
          </button>
        )}
        {handover && (
          <button className={primary} disabled={busy !== null} onClick={() => setModal('fulfill')}>Mark fulfilled…</button>
        )}
      </div>

      {isDelivery && (
        <div className="flex flex-wrap gap-2">
          {status === 'new' && (
            <button className={small} disabled={busy !== null}
              onClick={() => call('ack', `/api/orders/${order.id}/acknowledge`, undefined, `${order.order_number} acknowledged`)}>
              {busy === 'ack' ? 'Updating…' : 'Just acknowledge'}
            </button>
          )}
          {packed && <button className={small} disabled={busy !== null} onClick={() => setModal('packing')}>Check the packing again</button>}
          {!isShipping && ['preparing', 'packed'].includes(status) && (
            <button className={small} disabled={busy !== null} onClick={() => setModal('courier')}>Courier booked…</button>
          )}
          {canFulfil && !handover && (
            <button className={small} disabled={busy !== null} onClick={() => setModal('fulfill')}>Mark fulfilled…</button>
          )}
        </div>
      )}
      {isShipping && isDemoOrder(order) && (
        <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm font-medium text-sky-800 ring-1 ring-sky-200">
          Practice order (tagged &ldquo;demo&rdquo;). Nothing is bought or changed in Shopify.
        </p>
      )}

      {isPickup && !hasOpenPickupGroup && !['fulfilled', 'cancelled', 'refunded'].includes(status) && (
        <p className="pt-1 text-xs text-stone-400">
          This pickup order checked out on a shipping rate, so Shopify&apos;s ready-for-pickup
          step (and its customer email) isn&apos;t available — mark it fulfilled directly when collected.
        </p>
      )}

      {error && (
        <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          <p className="font-medium">Action failed — the order was not changed</p>
          <p className="mt-0.5 break-words">{error}</p>
          <p className="mt-1 text-xs text-red-600">Details were saved to the admin error log. You can retry above.</p>
        </div>
      )}

      {modal === 'packing' && (
        <PackingFlow
          order={order}
          lineItems={lineItems}
          busy={busy === 'packed'}
          labelInApp={isShipping}
          onClose={() => setModal(null)}
          onComplete={async () => {
            if (isShipping) {
              // Straight on to the label screens — no trip into Shopify.
              if (status === 'preparing') {
                const ok = await call('packed', `/api/orders/${order.id}/status`, { status: 'packed' }, `${order.order_number} packed`);
                if (!ok) return;
              }
              setModal('label');
              return;
            }
            // Open Shopify first (same user gesture → not popup-blocked).
            window.open(order.shopify_admin_url, '_blank', 'noopener');
            if (status === 'preparing') {
              const ok = await call('packed', `/api/orders/${order.id}/status`, { status: 'packed' }, `${order.order_number} packed — print the label in Shopify`);
              if (ok) setModal(null);
            } else {
              // Re-check of an already packed/booked order: confirm without
              // touching the saved status.
              toast(`${order.order_number} re-checked — all items confirmed`, 'success');
              setModal(null);
            }
          }}
        />
      )}
      {modal === 'label' && (
        <LabelFlow
          order={order}
          slipPrinted={slipDone}
          initialLabel={label}
          onClose={() => { setModal(null); router.refresh(); }}
          onDone={() => {
            setModal(null);
            toast(`${order.order_number} label done`, 'success');
            router.refresh();
          }}
        />
      )}
      {modal === 'fulfill' && (
        <FulfillModal
          order={order} groups={groups} lineItems={lineItems}
          initialTracking={label?.status === 'purchased' ? {
            number: label.tracking_number ?? '',
            company: label.tracking_company ?? '',
            url: label.tracking_url ?? '',
          } : undefined}
          onClose={() => setModal(null)}
          onConfirm={async (payload) => {
            const ok = await call('fulfill', `/api/orders/${order.id}/fulfill`, payload, `${order.order_number} fulfilled in Shopify`);
            if (ok) setModal(null);
          }}
          busy={busy === 'fulfill'}
        />
      )}
      {modal === 'courier' && (
        <CourierModal
          onClose={() => setModal(null)}
          onConfirm={async (payload) => {
            const ok = await call('courier', `/api/orders/${order.id}/courier`, payload, 'Courier details saved');
            if (ok) setModal(null);
          }}
          busy={busy === 'courier'}
        />
      )}
    </section>
  );
}

/* ── Fulfil confirmation: full/partial quantities, tracking, notify ────── */
function FulfillModal({ order, groups, lineItems, initialTracking, onClose, onConfirm, busy }: {
  order: OrderRow;
  groups: FulfillmentGroupRow[];
  lineItems: LineItemRow[];
  initialTracking?: { number: string; company: string; url: string };
  onClose: () => void;
  onConfirm: (payload: unknown) => void;
  busy: boolean;
}) {
  const openGroups = groups.filter((g) => !['CLOSED', 'CANCELLED'].includes(g.status));
  const isPickup = order.pickup_requested || order.fulfillment_method === 'pickup';
  const [quantities, setQuantities] = useState<Record<string, number>>(() => {
    const q: Record<string, number> = {};
    for (const g of openGroups) for (const l of g.line_items) q[l.ffoLineItemGid] = l.remainingQuantity;
    return q;
  });
  const [notify, setNotify] = useState(true);
  const [tracking, setTracking] = useState(initialTracking ?? { number: '', company: '', url: '' });

  // Shopify still needs the hamper header fulfilled with the rest, so it keeps
  // its row here, named for what it is when there is no basket.
  const titleFor = (orderLineItemGid: string) => {
    const line = lineItems.find((li) => li.shopify_line_item_gid === orderLineItemGid);
    if (!line) return 'Item';
    return isBoxedHamperHeader(line, lineItems) ? 'Standard box' : line.title;
  };

  function submit() {
    const selections = openGroups
      .map((g) => ({
        fulfillmentOrderGid: g.shopify_fulfillment_order_gid,
        lines: g.line_items
          .filter((l) => (quantities[l.ffoLineItemGid] ?? 0) > 0)
          .map((l) => ({ ffoLineItemGid: l.ffoLineItemGid, quantity: quantities[l.ffoLineItemGid] })),
      }))
      .filter((s) => s.lines.length > 0);
    onConfirm({
      selections,
      notifyCustomer: notify,
      tracking: isPickup ? undefined : {
        number: tracking.number || undefined,
        company: tracking.company || undefined,
        url: tracking.url || undefined,
      },
    });
  }

  const anySelected = Object.values(quantities).some((v) => v > 0);

  // Same-day courier: booking the rider already fulfilled it in Shopify, so
  // there is nothing to pick here, only "it's gone with the rider".
  if (openGroups.length === 0 && order.delivery_option === 'sameday' && order.shopify_fulfillment_status === 'FULFILLED') {
    return (
      <Modal onClose={onClose} title="Handed to the rider?">
        <p className="text-sm text-stone-600">
          The courier booking already marked this order fulfilled in Shopify and sent the customer their tracking link.
          Confirm the rider has collected it, and it leaves the board.
        </p>
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="min-h-11 flex-1 rounded-lg border border-stone-200 py-2.5 text-sm">Cancel</button>
          <button onClick={() => onConfirm({})} disabled={busy}
            className="min-h-11 flex-1 rounded-lg bg-cocoa-700 py-2.5 text-sm font-medium text-white disabled:opacity-60">
            {busy ? 'Updating…' : 'Yes, the rider has it'}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose} title="Mark fulfilled?">
      <p className="text-sm text-stone-600">
        This marks the selected items <strong>fulfilled in Shopify</strong> and can&apos;t easily be undone.{' '}
        {isPickup ? 'Confirm the customer has collected the order?' : 'Confirm the parcel has been handed to the courier?'}
      </p>
      <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">
        {openGroups.map((g) =>
          g.line_items.map((l) => (
            <div key={l.ffoLineItemGid} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{titleFor(l.orderLineItemGid)}</span>
              <input
                type="number" min={0} max={l.remainingQuantity}
                aria-label={`Quantity to fulfil for ${titleFor(l.orderLineItemGid)}`}
                value={quantities[l.ffoLineItemGid] ?? 0}
                onChange={(e) => setQuantities({
                  ...quantities,
                  [l.ffoLineItemGid]: Math.min(Math.max(0, Number(e.target.value)), l.remainingQuantity),
                })}
                className="w-16 rounded-lg border border-stone-300 px-2 py-1.5 text-right"
              />
              <span className="w-14 text-xs text-stone-400">of {l.remainingQuantity}</span>
            </div>
          ))
        )}
      </div>
      {!isPickup && (
        <div className="mt-3 grid gap-2">
          <input placeholder="Tracking number (optional)" value={tracking.number}
            onChange={(e) => setTracking({ ...tracking, number: e.target.value })}
            className="min-h-11 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
          <input placeholder="Tracking company (optional)" value={tracking.company}
            onChange={(e) => setTracking({ ...tracking, company: e.target.value })}
            className="min-h-11 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
          <input placeholder="Tracking URL (optional, https://…)" value={tracking.url}
            onChange={(e) => setTracking({ ...tracking, url: e.target.value })}
            className="min-h-11 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
        </div>
      )}
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
        Send Shopify {isPickup ? 'confirmation' : 'shipping confirmation'} email to customer
      </label>
      <div className="mt-4 flex gap-2">
        <button onClick={onClose} className="min-h-11 flex-1 rounded-lg border border-stone-200 py-2.5 text-sm">Cancel</button>
        <button onClick={submit} disabled={busy || !anySelected}
          className="min-h-11 flex-1 rounded-lg bg-cocoa-700 py-2.5 text-sm font-medium text-white disabled:opacity-60">
          {busy ? 'Updating…' : 'Confirm & mark fulfilled'}
        </button>
      </div>
    </Modal>
  );
}

/* ── Courier booking ───────────────────────────────────────────────────── */
function CourierModal({ onClose, onConfirm, busy }: {
  onClose: () => void;
  onConfirm: (payload: unknown) => void;
  busy: boolean;
}) {
  const [form, setForm] = useState({ courierName: '', bookingRef: '', trackingUrl: '' });
  return (
    <Modal onClose={onClose} title="Courier booked">
      <div className="grid gap-2">
        <input placeholder="Courier name *" value={form.courierName}
          onChange={(e) => setForm({ ...form, courierName: e.target.value })}
          className="min-h-11 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
        <input placeholder="Booking reference" value={form.bookingRef}
          onChange={(e) => setForm({ ...form, bookingRef: e.target.value })}
          className="min-h-11 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
        <input placeholder="Tracking URL (https://…)" value={form.trackingUrl}
          onChange={(e) => setForm({ ...form, trackingUrl: e.target.value })}
          className="min-h-11 rounded-lg border border-stone-300 px-3 py-2 text-sm" />
      </div>
      <div className="mt-4 flex gap-2">
        <button onClick={onClose} className="min-h-11 flex-1 rounded-lg border border-stone-200 py-2.5 text-sm">Cancel</button>
        <button onClick={() => onConfirm(form)} disabled={busy || !form.courierName.trim()}
          className="min-h-11 flex-1 rounded-lg bg-cocoa-700 py-2.5 text-sm font-medium text-white disabled:opacity-60">
          {busy ? 'Updating…' : 'Save courier details'}
        </button>
      </div>
    </Modal>
  );
}

/* ── Accessible modal: focus trap, Escape, focus return, viewport-safe ── */
function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    dialog?.querySelector<HTMLElement>('button, input, [tabindex]')?.focus();

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialog) {
        const focusables = [...dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')]
          .filter((el) => !el.hasAttribute('disabled'));
        if (focusables.length === 0) return;
        const first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previouslyFocused?.focus();
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
      >
        <h3 className="text-lg font-semibold">{title}</h3>
        <div className="mt-2">{children}</div>
      </div>
    </div>
  );
}
