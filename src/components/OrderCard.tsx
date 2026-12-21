'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { OrderRow } from '@/types/db';
import { toOperationalOrder, statusBadgeClass, dueState, deliveryInfo } from '@/lib/operational';
import { isSameDayCourier, courierInfo } from '@/lib/courier';
import { formatLondonDate, formatLondonTime } from '@/lib/dates';
import { toast } from '@/components/Toaster';
import { CopyTrackingButton } from '@/components/CopyTrackingButton';
import type { TileFlags } from '@/lib/tile-flags';
import { shipBy, shipDayLabel, type ShipState } from '@/lib/ship-by';
import type { QuickLine } from '@/lib/quick-view';
import { QuickItems } from '@/components/QuickItems';

interface Props {
  order: OrderRow;
  itemCount?: number;
  /** Personalised message / hamper flags, worked out from the line items. */
  flags?: TileFlags;
  /** Hide the date line when the surrounding group already shows the day. */
  showDate?: boolean;
  onActioned?: () => void;
  /** Quick view: the order's items, shown under the tile when expanded. */
  lines?: QuickLine[];
  expanded?: boolean;
  onToggleExpanded?: () => void;
  /** Today's sheet: whether the order is on it, and the + / ✓ button. */
  onSheet?: boolean;
  onToggleSheet?: () => void;
}

/**
 * Order tile. Resilient by design: malformed orders render with fallbacks
 * ("Guest customer", "Pickup time unavailable", "Order total unavailable")
 * instead of breaking the list. No fixed widths — safe in any grid column.
 */
export function OrderCard({
  order, itemCount, flags, showDate = true, onActioned, lines, expanded = false, onToggleExpanded, onSheet = false, onToggleSheet,
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());

  // Keep urgency badges live without re-fetching.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  let op: ReturnType<typeof toOperationalOrder>;
  try {
    op = toOperationalOrder(order);
  } catch (err) {
    console.error('[order card] failed to normalise order', order.id, err);
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        Order {order.order_number ?? ''} couldn&apos;t be displayed.{' '}
        <a href={order.shopify_admin_url} target="_blank" rel="noreferrer" className="font-medium underline">
          Open in Shopify ↗
        </a>
      </div>
    );
  }

  const isPickup = op.orderType === 'pickup';
  const unread = order.internal_status === 'new' && !op.isCancelled;
  const due = dueState(order, now);

  const money = order.total != null ? `£${order.total.toFixed(2)}` : 'Order total unavailable';
  const dateLabel = op.operationalDate ? formatLondonDate(new Date(`${op.operationalDate}T12:00:00Z`)) : 'Date unavailable';
  const dInfo = !isPickup ? deliveryInfo(order) : null;
  const courier = isSameDayCourier(order) ? courierInfo(order) : null;
  // Posted deliveries only: the day it must go in the post (Royal Mail, next day).
  const ship = !isPickup && !courier ? shipBy(order, now) : null;

  async function acknowledge(e: React.MouseEvent) {
    e.stopPropagation();
    if (busy) return; // no duplicate requests
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/acknowledge`, { method: 'POST' });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        toast(`Couldn't acknowledge ${op.orderNumber}: ${json.error ?? res.status}. Tap to retry.`, 'error');
        return;
      }
      toast(`${op.orderNumber} acknowledged`, 'success');
      onActioned?.();
    } catch {
      toast(`Network problem acknowledging ${op.orderNumber} — try again.`, 'error');
    } finally {
      setBusy(false);
    }
  }

  const open = () => router.push(`/orders/${order.id}`);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Open order ${op.orderNumber}`}
      onClick={open}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open())}
      className={`relative block w-full min-w-0 max-w-full cursor-pointer rounded-xl border bg-white p-4 shadow-sm transition hover:border-cocoa-500 ${
        op.isCancelled
          ? 'border-red-200 opacity-75'
          : unread
            ? 'border-amber-300 ring-1 ring-amber-200'
            : 'border-cocoa-100'
      }`}
    >
      {unread && (
        <span className="absolute -left-1 -top-1 h-3 w-3 rounded-full bg-amber-500 ring-2 ring-white" role="status" aria-label="New order" />
      )}

      {/* Row 1: number · type · urgency · status */}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-base font-semibold text-cocoa-900">{op.orderNumber}</span>
        <span
          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ${
            isPickup
              ? 'bg-cocoa-50 text-cocoa-700 ring-cocoa-100'
              : courier
                ? 'bg-orange-50 text-orange-800 ring-orange-200'
                : 'bg-sky-50 text-sky-800 ring-sky-200'
          }`}
        >
          {isPickup ? 'Pickup' : courier ? 'Courier' : 'Delivery'}
        </span>
        {due === 'due_soon' && (
          <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-300">
            Due soon
          </span>
        )}
        {due === 'due_now' && (
          <span className="rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white">
            Pickup due now
          </span>
        )}
        <span className={`ml-auto max-w-full truncate rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${statusBadgeClass(op.nativeOrderStatus)}`}>
          {op.nativeOrderStatus}
        </span>
      </div>

      {/* Row 2: date · time */}
      <div className="mt-2 min-w-0 break-words text-sm">
        {/* The date is the headline on every tile. */}
        {isPickup ? (
          <>
            {showDate && <span className="font-semibold text-cocoa-900">{dateLabel}</span>}
            {op.operationalTime ? (
              <span className="font-semibold text-cocoa-900">{showDate ? ' · ' : ''}{op.operationalTime}</span>
            ) : (
              <span className={showDate ? 'ml-1.5' : ''}>
                <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600 ring-1 ring-stone-200">
                  Pickup time unavailable
                </span>
              </span>
            )}
          </>
        ) : courier ? (
          <>
            <span className="font-semibold text-cocoa-900">
              {courier.estimatedPickupAt
                ? `Ready ${formatLondonTime(new Date(courier.estimatedPickupAt))}`
                : 'Ready time unknown'}
            </span>
            {courier.etaSource === 'courier' && (
              <span className="ml-1 rounded bg-orange-100 px-1 py-0.5 text-[10px] font-semibold text-orange-800">
                courier ETA
              </span>
            )}
            <span className="ml-1 text-stone-600">
              → {courier.deadlineLabel ??
                (courier.deadlineAt ? `by ${formatLondonTime(new Date(courier.deadlineAt))}` : 'same day')}
            </span>
          </>
        ) : dInfo?.kind === 'scheduled' ? (
          <span className="font-semibold text-cocoa-900">
            {dInfo.label ?? (dInfo.date ? formatLondonDate(new Date(`${dInfo.date}T12:00:00Z`)) : '')}
          </span>
        ) : dInfo?.kind === 'standard' ? (
          <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs font-medium text-stone-600 ring-1 ring-stone-200">
            Standard
          </span>
        ) : (
          <>
            {showDate && <span className="text-stone-600">{dateLabel} · </span>}
            <span className="text-stone-600">{op.operationalTime ?? 'Order time unavailable'}</span>
          </>
        )}
      </div>

      {/* Row 3: customer · items · total */}
      <div className="mt-1.5 flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
        <span className="min-w-0 truncate font-medium">
          {order.customer_name?.trim() || 'Guest customer'}
          {courier && order.delivery_address?.zip && (
            <span className="ml-1.5 font-semibold text-stone-600">{order.delivery_address.zip}</span>
          )}
        </span>
        <span className="text-stone-500">
          {itemCount != null && `${itemCount} item${itemCount === 1 ? '' : 's'} · `}
          {money}
          {order.financial_status && order.financial_status !== 'PAID' && (
            <span className="ml-1.5 text-red-600">{order.financial_status.replaceAll('_', ' ').toLowerCase()}</span>
          )}
        </span>
      </div>

      {/* Courier booking state — anything not booked must look like a problem */}
      {courier && !op.isCancelled && (
        courier.status === 'booked' ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="min-w-0 flex-1 truncate text-emerald-700">
              🛵 {courier.riderName ?? 'Rider booked'}
              {courier.lastStatus ? ` · ${courier.lastStatus}` : ''}
            </span>
            {courier.trackingUrl && (
              <>
                <a
                  href={courier.trackingUrl} target="_blank" rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="min-h-9 rounded-md border border-stone-200 px-2.5 py-1 font-medium text-stone-600 hover:border-cocoa-500"
                >
                  Track
                </a>
                <CopyTrackingButton trackingUrl={courier.trackingUrl} compact />
              </>
            )}
          </div>
        ) : (
          <div
            role="alert"
            className={`mt-2 rounded-lg px-3 py-2 text-xs font-semibold ${
              courier.status === 'unbooked'
                ? 'bg-red-600 text-white'
                : 'bg-red-50 text-red-800 ring-1 ring-red-200'
            }`}
          >
            {courier.status === 'unbooked' && '⚠ COURIER NOT BOOKED — the booking never ran. Open the order and book a rider now.'}
            {courier.status === 'needs_review' && `Courier needs review — ${courier.note ?? 'see order for details'}`}
            {courier.status === 'failed' && `Courier booking FAILED — ${courier.note ?? 'book manually'}`}
          </div>
        )
      )}

      {/* Extra-care flags: when to post it, a piped message to write, or a
          hamper to pack. Bold and on their own row so they're seen before the
          order is opened. */}
      {(ship || flags?.message || flags?.hamper) && !op.isCancelled && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ship && (
            <span
              title={`Royal Mail Tracked 24 arrives the next day, so post it on ${shipDayLabel(ship.date)}. No collections on Sundays or bank holidays.`}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 ${SHIP_CLASS[ship.state]}`}
            >
              <span aria-hidden>📦</span> {ship.label}
            </span>
          )}
          {flags?.message && (
            <span
              title={flags.messages.length ? flags.messages.map((m) => `“${m}”`).join('\n') : 'Personalised message (open the order for the text)'}
              className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-lg bg-pink-100 px-3 py-1.5 text-xs font-semibold text-pink-900 ring-1 ring-pink-300"
            >
              <span aria-hidden>✍️</span>
              <span className="shrink-0">Personalised message</span>
              {flags.messages.length > 0 && (
                <span className="min-w-0 break-words font-normal italic">
                  “{flags.messages.join('” · “')}”
                </span>
              )}
            </span>
          )}
          {flags?.hamper && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-300">
              <span aria-hidden>🧺</span> Hamper
            </span>
          )}
        </div>
      )}

      {/* Customer note indicator — content only shown inside the order,
          since notes can contain anything the customer typed */}
      {order.note?.trim() && (
        <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
          <span aria-hidden>📝</span> Customer note — tap to view
        </div>
      )}

      {/* Workflow: acknowledge directly from the tile */}
      {unread && (
        <button
          onClick={acknowledge}
          disabled={busy}
          className="mt-3 min-h-11 w-full rounded-lg bg-cocoa-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-cocoa-600 disabled:opacity-60"
        >
          {busy ? 'Updating…' : 'Acknowledge Order'}
        </button>
      )}

      {op.isCancelled && (
        <div className="mt-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700">
          Cancelled — manage refunds in Shopify
        </div>
      )}

      {/* Quick view: every item in the order, without opening it */}
      {expanded && lines && (
        <div className="mt-3 rounded-lg bg-cocoa-50 px-2 py-2">
          <QuickItems orderId={order.id} lines={lines} label={`Items in ${op.orderNumber}`} />
        </div>
      )}

      {(onToggleExpanded || onToggleSheet) && (
        <div className="mt-3 flex gap-2">
          {onToggleExpanded && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onToggleExpanded(); }}
              aria-expanded={expanded}
              className="min-h-10 flex-1 rounded-lg border border-cocoa-100 px-3 py-1.5 text-sm font-semibold text-cocoa-700 hover:border-cocoa-500"
            >
              {expanded ? 'Hide items ▴' : 'Quick view ▾'}
            </button>
          )}
          {onToggleSheet && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onToggleSheet(); }}
              aria-pressed={onSheet}
              title={onSheet ? "Take off today's sheet" : "Add to today's sheet"}
              className={`min-h-10 rounded-lg px-3 py-1.5 text-sm font-semibold ring-1 ${
                onSheet
                  ? 'bg-cocoa-700 text-white ring-cocoa-700 hover:bg-cocoa-600'
                  : 'bg-white text-cocoa-700 ring-cocoa-100 hover:ring-cocoa-500'
              }`}
            >
              {onSheet ? '✓ On sheet' : '+ Sheet'}
            </button>
          )}
        </div>
      )}

      {/* Make it obvious the whole tile opens the order */}
      <div className="mt-3 flex items-center justify-between border-t border-stone-100 pt-2.5 text-sm font-semibold text-cocoa-700">
        <span>Open order to {unread ? 'see items' : order.internal_status === 'acknowledged' ? 'prepare' : 'see details'}</span>
        <span aria-hidden className="text-lg leading-none">→</span>
      </div>
    </div>
  );
}

/** Ship-by colours: neutral when there's time, brown the day before, light red on the day or late. */
const SHIP_CLASS: Record<ShipState, string> = {
  later: 'bg-stone-100 text-stone-700 ring-stone-300',
  tomorrow: 'bg-orange-100 text-cocoa-900 ring-cocoa-500/50',
  today: 'bg-red-100 text-red-800 ring-red-300',
  overdue: 'bg-red-100 text-red-800 ring-red-400',
};
