import { notFound } from 'next/navigation';
import Image from 'next/image';
import { supabaseServer } from '@/lib/supabase/server';
import type { OrderRow, LineItemRow, FulfillmentGroupRow, OrderEventRow, ShippingLabelRow } from '@/types/db';
import { toOperationalOrder, statusBadgeClass, deliveryInfo } from '@/lib/operational';
import { isSameDayCourier, courierInfo, isDeliveryChargeLine } from '@/lib/courier';
import { CopyTrackingButton } from '@/components/CopyTrackingButton';
import { Chips } from '@/components/Chips';
import { Countdown } from '@/components/Countdown';
import { orderChips } from '@/lib/orders-view';
import { formatLondonFull, formatLondonDate, formatLondonTime } from '@/lib/dates';
import { basketSummary, withoutHamperHeaders } from '@/lib/tile-flags';
import { shipBy } from '@/lib/ship-by';
import { itemsKey } from '@/lib/auto-slips';
import { ActionsPanel } from '@/components/ActionsPanel';
import { BackButton } from '@/components/BackButton';
import { VariantTag } from '@/components/VariantTag';
import { cleanLineItemProperties, asSelectionList } from '@/lib/line-item-props';

export default async function OrderDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('staff_profiles').select('role').eq('id', user!.id).single();
  const role = (profile?.role ?? 'staff') as 'staff' | 'manager' | 'admin';

  const [{ data: order }, { data: items }, { data: groups }, { data: events }, { data: labelRow }] = await Promise.all([
    supabase.from('orders').select('*').eq('id', id).maybeSingle(),
    supabase.from('order_line_items').select('*').eq('order_id', id).order('title'),
    supabase.from('fulfillment_groups').select('*').eq('order_id', id),
    supabase.from('order_events').select('*').eq('order_id', id).order('created_at', { ascending: false }).limit(50),
    supabase.from('shipping_labels').select('*').eq('order_id', id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!order) notFound();

  const o = order as OrderRow;
  const op = toOperationalOrder(o);
  const allLineItems = (items ?? []) as LineItemRow[];
  // The courier charge rides as a hidden product line — it is not a thing
  // the kitchen packs. Keep it out of the item list; show it as a charge.
  const lineItems = allLineItems.filter((li) => !isDeliveryChargeLine(li.sku));
  const chargeLine = allLineItems.find((li) => isDeliveryChargeLine(li.sku));
  const ffGroups = (groups ?? []) as FulfillmentGroupRow[];
  const timeline = (events ?? []) as OrderEventRow[];
  const money = (n: number | null) => (n == null ? '—' : `£${n.toFixed(2)}`);
  const isPickup = op.orderType === 'pickup';

  const courierOrder = !isPickup && isSameDayCourier(o);
  const shownItems = withoutHamperHeaders(lineItems);
  const basket = basketSummary(lineItems);
  const address = o.delivery_address;
  const phone = o.customer_phone ?? address?.phone ?? ffGroups.find((g) => g.delivery_info?.phone)?.delivery_info?.phone ?? null;
  const chips = orderChips(o).filter((c) => c !== 'note'); // the note itself is shown
  const ship = !isPickup && !courierOrder ? shipBy(o) : null;
  const details = o.note_attributes.filter((a) => !a.name.startsWith('ibc_pickup')
    && !/^_|linked.*key|\bsku\b|variant\s*id/i.test(a.name) && a.value?.trim() && a.value.trim() !== 'Default Title');

  return (
    <div className="mx-auto w-full max-w-3xl">
      <BackButton />
      <div className="min-w-0 space-y-4">
        {/* 1. Who and where */}
        <section className="overflow-hidden rounded-xl border border-cocoa-100 bg-white">
          {basket && (
            <p className="bg-emerald-700 px-5 py-3 text-base font-semibold text-white">
              🧺 Hamper: {basket}
            </p>
          )}
          <div className="p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="mr-1 text-3xl font-bold text-cocoa-900">{op.orderNumber}</h1>
              <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${
                isPickup ? 'bg-cocoa-50 text-cocoa-700 ring-cocoa-100'
                  : courierOrder ? 'bg-orange-50 text-orange-800 ring-orange-200'
                    : 'bg-sky-50 text-sky-800 ring-sky-200'}`}>
                {isPickup ? 'Pickup' : courierOrder ? 'Courier' : 'Delivery'}
              </span>
              <span className={`rounded-full px-3 py-1 text-sm font-medium ring-1 ${statusBadgeClass(op.nativeOrderStatus)}`}>
                {op.nativeOrderStatus}
              </span>
              <a href={op.shopifyAdminUrl} target="_blank" rel="noreferrer"
                className="ml-auto text-sm font-medium text-cocoa-600 underline">
                Open in Shopify ↗
              </a>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <p className="break-words text-lg font-semibold text-cocoa-900">{o.customer_name ?? 'Guest customer'}</p>
                {phone && <p><a href={`tel:${phone.replace(/[^+\d]/g, '')}`} className="text-base text-cocoa-700 underline">{phone}</a></p>}
                {o.customer_email && <p className="break-all text-base text-stone-700">{o.customer_email}</p>}
                {!phone && !o.customer_email && <p className="text-base text-stone-500">No contact details</p>}
              </div>
              {!isPickup && (
                <address className="min-w-0 break-words text-base not-italic text-stone-800">
                  {address
                    ? [address.name !== o.customer_name ? address.name : null, address.company, address.address1, address.address2, address.city, address.zip]
                      .filter(Boolean).map((l, i) => <span key={i} className="block">{l}</span>)
                    : 'No delivery address'}
                </address>
              )}
            </div>
            {chips.length > 0 && <div className="mt-3"><Chips chips={chips} /></div>}
          </div>
        </section>

        {/* 2. When */}
        {isPickup && (
          <section className="rounded-xl border-2 border-cocoa-500 bg-cocoa-50 px-5 py-4">
            <h2 className="text-sm font-semibold text-cocoa-700">Collection</h2>
            <p className="mt-0.5 text-xl font-semibold text-cocoa-900">
              {op.pickupSlotLabel
                ?? (o.required_fulfilment_at
                  ? `${formatLondonDate(new Date(o.required_fulfilment_at))}${op.operationalTime ? `, ${op.operationalTime}` : ', time to be confirmed'}`
                  : 'Time to be confirmed')}
            </p>
            <p className="text-base text-cocoa-900">{op.pickupLocation ?? 'Italian Bear Chocolate'}</p>
            {o.time_confirmed && o.required_fulfilment_at && !op.isCancelled && (
              <div className="mt-2"><Countdown targetIso={o.required_fulfilment_at} /></div>
            )}
          </section>
        )}
        {/* Same-day courier — a pickup with a rider; the clock is not negotiable */}
        {courierOrder && (() => {
          const c = courierInfo(o);
          const localFg = ffGroups.find((g) => g.delivery_method_type === 'LOCAL');
          const phone = localFg?.delivery_info?.phone;
          const instructions = localFg?.delivery_info?.instructions;
          const addrZip = (o.delivery_address?.zip ?? '').replace(/\s/g, '').toUpperCase();
          const quotedZip = (c.quotedPostcode ?? '').replace(/\s/g, '').toUpperCase();
          const zipMismatch = Boolean(addrZip && quotedZip && addrZip !== quotedZip);
          return (
            <section className="rounded-xl border-2 border-orange-300 bg-orange-50/50 p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-orange-800">Same-day courier</h2>
              <p className="mt-1 text-lg font-semibold text-cocoa-900">
                {c.estimatedPickupAt ? `Ready for rider: ${formatLondonTime(new Date(c.estimatedPickupAt))}` : 'Ready time unknown'}
                {c.etaSource === 'courier' && <span className="ml-2 rounded bg-orange-100 px-1.5 py-0.5 text-xs font-semibold text-orange-800">courier ETA</span>}
                {c.etaSource === 'planned' && <span className="ml-2 text-xs font-normal text-stone-500">planned</span>}
              </p>
              <p className="text-lg text-cocoa-900">
                Deadline: {c.deadlineLabel ?? (c.deadlineAt ? `by ${formatLondonTime(new Date(c.deadlineAt))}` : 'same day')}
                {c.deadlineLabel && c.deadlineAt && (
                  <span className="ml-1.5 text-sm text-stone-500">({formatLondonTime(new Date(c.deadlineAt))})</span>
                )}
              </p>

              {/* Booking state — the column that matters most */}
              {c.status === 'booked' ? (
                <p className="mt-3 text-sm text-emerald-700">
                  🛵 Booked{c.bookedAt ? ` at ${formatLondonTime(new Date(c.bookedAt))}` : ''}
                  {c.riderName ? ` · ${c.riderName}` : ''}
                  {c.lastStatus ? ` · ${c.lastStatus}` : ''}
                  {c.statusUpdatedAt ? ` (${formatLondonTime(new Date(c.statusUpdatedAt))})` : ''}
                </p>
              ) : (
                <div role="alert" className={`mt-3 rounded-lg px-4 py-3 text-sm font-semibold ${
                  c.status === 'unbooked' ? 'bg-red-600 text-white' : 'bg-red-50 text-red-800 ring-1 ring-red-200'
                }`}>
                  {c.status === 'unbooked' && '⚠ NO COURIER BOOKED — the booking never ran (webhook or app failure). Book a rider in Gophr now, before this looks like an ordinary order.'}
                  {c.status === 'needs_review' && `Courier needs review — ${c.note ?? 'no reason recorded'}. A human must act.`}
                  {c.status === 'failed' && `Courier booking failed — ${c.note ?? 'no reason recorded'}. Book manually.`}
                </div>
              )}

              {/* Contact + rider instructions (from the local-delivery form) */}
              {(phone || instructions) && (
                <div className="mt-3 space-y-1 text-sm text-cocoa-900">
                  {phone && <p><span className="font-semibold">Customer mobile:</span> {phone}</p>}
                  {instructions && <p><span className="font-semibold">Rider instructions:</span> {instructions}</p>}
                </div>
              )}
              {zipMismatch && (
                <p className="mt-2 text-xs text-amber-800">
                  Note: price was quoted for {c.quotedPostcode} but the delivery address is {o.delivery_address?.zip} — worth checking.
                </p>
              )}

              {/* Links */}
              <div className="mt-4 flex flex-wrap gap-2">
                {c.trackingUrl && (
                  <a href={c.trackingUrl} target="_blank" rel="noreferrer"
                    className="min-h-11 rounded-lg border border-orange-300 px-4 py-2.5 text-sm font-semibold text-orange-800 hover:bg-orange-100">
                    Track rider ↗
                  </a>
                )}
                {c.jobUrl && (
                  <a href={c.jobUrl} target="_blank" rel="noreferrer"
                    className="min-h-11 rounded-lg border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:border-cocoa-500">
                    Open job in Gophr ↗
                  </a>
                )}
              </div>
              {c.trackingUrl && (
                <div className="mt-2">
                  <CopyTrackingButton trackingUrl={c.trackingUrl} />
                </div>
              )}
            </section>
          );
        })()}


        {!isPickup && !courierOrder && (() => {
          const d = deliveryInfo(o);
          return (
            <section className="flex flex-wrap items-end justify-between gap-3 rounded-xl border-2 border-sky-300 bg-sky-50 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-sky-800">Delivery date</h2>
                <p className="mt-0.5 text-xl font-semibold text-sky-900">
                  {d.kind === 'scheduled'
                    ? d.label ?? (d.date ? formatLondonDate(new Date(`${d.date}T12:00:00Z`)) : '')
                    : d.kind === 'standard' ? 'Standard, no date chosen' : 'No date chosen'}
                </p>
              </div>
              {ship && (
                <p className={`text-lg font-semibold ${['today', 'overdue'].includes(ship.state) ? 'text-red-700' : 'text-sky-900'}`}>
                  📦 {ship.label}
                </p>
              )}
            </section>
          );
        })()}

        {o.note?.trim() && (
          <section className="rounded-xl border-2 border-amber-300 bg-amber-50 px-5 py-4 text-amber-950">
            <h2 className="text-sm font-semibold">Customer note</h2>
            <p className="mt-0.5 whitespace-pre-wrap break-words text-base">{o.note.trim()}</p>
          </section>
        )}

        {/* 3. What to do */}
        <ActionsPanel order={o} groups={ffGroups} lineItems={lineItems} slipKey={itemsKey(allLineItems)} role={role} label={(labelRow as ShippingLabelRow | null) ?? null} />

        {/* 4. What's in it */}
        <section>
          <h2 className="mb-2 px-1 text-lg font-semibold text-cocoa-900">
            Items <span className="font-normal text-stone-500">· {shownItems.reduce((n, li) => n + Math.max(0, li.quantity - li.refunded_quantity), 0)}</span>
          </h2>
          <ul className="space-y-2">
            {shownItems.map((li) => {
              const lineTotal = li.unit_price != null ? li.unit_price * li.quantity : null;
              const partial = li.fulfilled_quantity > 0 && li.fulfilled_quantity < li.quantity;
              return (
                <li key={li.id} className="flex gap-4 rounded-xl border-2 border-cocoa-100 bg-white p-4">
                  <span className="flex h-12 min-w-12 shrink-0 items-center justify-center rounded-lg bg-cocoa-700 px-2 text-xl font-bold text-white">
                    {li.quantity}×
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-lg font-semibold leading-snug text-cocoa-900">{li.title}</p>
                    {/* The variant is what gets packed — product photos can be
                        of a different variant, so the words must win. */}
                    <VariantTag variant={li.variant_title} />
                    <LineItemProperties properties={li.properties} />
                    {partial && (
                      <p className="mt-1 text-sm font-semibold text-violet-700">Already sent: {li.fulfilled_quantity} of {li.quantity}</p>
                    )}
                    {li.refunded_quantity > 0 && (
                      <p className="mt-1 text-sm font-semibold text-red-600">{li.refunded_quantity} removed or refunded</p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    {li.image_url && (
                      <Image src={li.image_url} alt="" width={56} height={56} className="h-14 w-14 rounded-lg border border-stone-100 object-cover" />
                    )}
                    {lineTotal != null && <span className="text-sm text-stone-600">£{lineTotal.toFixed(2)}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* 5. Price */}
        <section className="rounded-xl border border-cocoa-100 bg-white p-5 text-sm">
          <h2 className="text-lg font-semibold text-cocoa-900">Price</h2>
          <dl className="mt-2 space-y-1">
            <div className="flex justify-between"><dt className="text-stone-500">Subtotal</dt><dd>{money(o.subtotal)}</dd></div>
            <div className="flex justify-between"><dt className="text-stone-500">Delivery</dt><dd>{money(o.shipping_total)}</dd></div>
            {chargeLine && (
              <div className="flex justify-between">
                <dt className="text-stone-500">Same-day courier charge</dt>
                <dd>{chargeLine.unit_price != null ? `£${(chargeLine.unit_price * chargeLine.quantity).toFixed(2)}` : '—'}</dd>
              </div>
            )}
            <div className="flex justify-between"><dt className="text-stone-500">Tax</dt><dd>{money(o.tax_total)}</dd></div>
            {o.discounts.length > 0 && (
              <div className="flex justify-between text-emerald-700">
                <dt>Discounts ({o.discounts.map((d) => d.code).join(', ')})</dt>
                <dd>−£{Number(o.discounts[0]?.amount ?? 0).toFixed(2)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t border-stone-100 pt-1 font-semibold"><dt>Total</dt><dd>{money(o.total)}</dd></div>
          </dl>
          {o.refund_summary.length > 0 && (
            <div className="mt-3 rounded-lg bg-red-50 p-3 text-red-800">
              {o.refund_summary.map((r) => (
                <div key={r.id}>Refund £{Number(r.amount ?? 0).toFixed(2)} — {new Date(r.createdAt).toLocaleString('en-GB')}{r.note ? ` — ${r.note}` : ''}</div>
              ))}
            </div>
          )}
        </section>

        {/* 6. Everything else */}
        <section className="rounded-xl border border-cocoa-100 bg-white p-5 text-sm">
          <h2 className="text-lg font-semibold text-cocoa-900">Other details</h2>
          <dl className="mt-2 min-w-0 space-y-1 [overflow-wrap:anywhere]">
            <Detail name="Ordered">{formatLondonFull(new Date(o.shopify_created_at))}</Detail>
            <Detail name="Payment">{sentence(op.financialStatus)}</Detail>
            <Detail name="Shopify status">{sentence(op.fulfilmentStatus)}</Detail>
            {(o.courier_name || o.courier_booking_ref) && (
              <Detail name="Courier">
                {o.courier_name}{o.courier_booking_ref && ` · ref ${o.courier_booking_ref}`}
                {o.courier_tracking_url && <> · <a className="text-cocoa-600 underline" href={o.courier_tracking_url} target="_blank" rel="noreferrer">tracking</a></>}
              </Detail>
            )}
            {isPickup && o.pickup_delay_minutes != null && <Detail name="Preparation time">{o.pickup_delay_minutes} min</Detail>}
            {details.map((a) => <Detail key={a.name} name={a.name}>{a.value}</Detail>)}
          </dl>
          <p className="mt-4 text-stone-600">To cancel or refund, use <strong>Open in Shopify</strong> at the top.</p>
        </section>

        {/* 7. Timeline, closed until wanted */}
        <details className="rounded-xl border border-cocoa-100 bg-white">
          <summary className="flex min-h-12 cursor-pointer items-center px-5 py-3 text-base font-semibold text-cocoa-900">
            Timeline <span className="ml-1.5 font-normal text-stone-500">· {timeline.length}</span>
            <span aria-hidden className="ml-auto text-stone-500">▾</span>
          </summary>
          <ul className="space-y-2 px-5 pb-5 text-sm">
            {timeline.map((e) => (
              <li key={e.id} className="flex justify-between gap-3">
                <span>
                  <span className="font-medium">{e.actor_name}</span>{' '}
                  <span className="text-stone-600">{e.event_type.replaceAll('_', ' ')}</span>
                </span>
                <span className="whitespace-nowrap text-xs text-stone-500">{formatLondonFull(new Date(e.created_at))}</span>
              </li>
            ))}
            {timeline.length === 0 && <li className="text-stone-500">No activity yet.</li>}
          </ul>
        </details>
      </div>
    </div>
  );
}

const sentence = (s: string) => {
  const t = s.replaceAll('_', ' ').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function Detail({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-32 shrink-0 text-stone-500">{name}</dt>
      <dd className="min-w-0 text-stone-800">{children}</dd>
    </div>
  );
}

function LineItemProperties({ properties }: { properties: Array<{ name: string; value: string }> }) {
  const visible = cleanLineItemProperties(properties);
  if (visible.length === 0) return null;

  return (
    <div className="mt-1 min-w-0 space-y-1 text-sm text-amber-900 [overflow-wrap:anywhere]">
      {visible.map((p) => {
        const list = asSelectionList(p.value);
        if (list) {
          return (
            <div key={p.name}>
              <span className="font-semibold">{p.name}:</span>
              <ul className="mt-0.5 space-y-0.5 pl-3">
                {list.map((entry, i) => (
                  <li key={i} className="list-none">{entry}</li>
                ))}
              </ul>
            </div>
          );
        }
        return (
          <div key={p.name}>
            <span className="font-semibold">{p.name}:</span> {p.value}
          </div>
        );
      })}
    </div>
  );
}
