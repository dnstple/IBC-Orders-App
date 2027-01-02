/**
 * Online orders' cakes on the kitchen screen (Daniel, 2 Jan 2027). Pure:
 * orders and items in, ticket lines out.
 *
 *  - 7am, one ticket: everything to post today, plus pickups and couriers for
 *    today that were ordered yesterday or overnight, each with its time.
 *  - Ordered further ahead, or during the day for later that day: its own
 *    "Ready by" ticket 2 hours before. Less than 2 hours to go: straight away.
 *  - Nothing goes before 7am, and each order is told once.
 */
import type { OrderRow } from '@/types/db';
import { slipsForToday } from '@/lib/auto-slips';
import { formatLondonTime, londonDateKey, londonWallTimeToUtc } from '@/lib/dates';
import { courierInfo, isSameDayCourier } from '@/lib/courier';
import { isPickupOrder, operationalDateKey } from '@/lib/operational';

export const KITCHEN_KEY = 'kitchen_ticket';
export const KITCHEN_TITLE = 'IBC orders';
/** How long before it's needed a timed cake goes on the screen. */
const LEAD_HOURS = 2;
const START = '07:00';
/** The shop is done posting for the day. */
const POST_END = '19:00';
/** The last pickups are late evening. After this the day's tickets are tidied away in Square. */
const END = '22:45';

/** Off until someone switches it on. */
export const kitchenOn = (value: unknown) => (value as { enabled?: boolean } | null)?.enabled === true;
export const kitchenHours = (now: Date) => { const t = formatLondonTime(now); return t >= START && t < END; };
export const kitchenDayOver = (now: Date) => formatLondonTime(now) >= END;

export interface KitchenLine {
  order_id: string; title: string; sku?: string | null; quantity: number; refunded_quantity?: number | null;
  properties?: Array<{ name: string; value: string }> | null;
}

/** Whole cakes and slices. Not chocolate topping pots, and not panettone, which comes ready made. */
export const isCake = (title: string) =>
  !/^triple chocolate/i.test(title.trim()) && (/cake(\s+slice)?s?$/i.test(title.trim()) || /^dolce ricco(\s+slice)?$/i.test(title.trim()) || /^salted caramel slice$/i.test(title.trim()));

const messageOf = (l: KitchenLine) =>
  l.properties?.find((p) => /^personalised message$/i.test(p.name))?.value?.replace(/\s+/g, ' ').trim() || null;
const isMessageLine = (l: KitchenLine) => l.sku === 'CAK-PER' || /^personalised message$/i.test(l.title.trim());

/** One line per kind of cake, with its order numbers. A cake with writing on it gets its own line. */
export function cakeLines(orders: Array<Pick<OrderRow, 'id' | 'order_number'>>, lines: KitchenLine[]): { orderIds: string[]; lines: string[] } {
  const plain = new Map<string, { n: number; orders: string[] }>();
  const written: string[] = [];
  const orderIds: string[] = [];
  for (const o of orders) {
    const mine = lines.filter((l) => l.order_id === o.id)
      .map((l) => ({ ...l, left: l.quantity - (l.refunded_quantity ?? 0) })).filter((l) => l.left > 0);
    const cakes = mine.filter((l) => isCake(l.title));
    if (cakes.length === 0) continue;
    orderIds.push(o.id);
    // Older orders carry the message only on its own line, so give it to the first whole cake.
    const loose = cakes.some(messageOf) ? null : mine.filter(isMessageLine).map(messageOf).find(Boolean) ?? null;
    const target = loose ? cakes.find((c) => !/slice$/i.test(c.title.trim())) ?? cakes[0] : null;
    for (const c of cakes) {
      const message = messageOf(c) ?? (c === target ? loose : null);
      if (message) { written.push(`${c.left} x ${c.title.trim()} (${o.order_number}). Write on it: "${message}"`); continue; }
      const row = plain.get(c.title.trim()) ?? { n: 0, orders: [] };
      row.n += c.left;
      if (!row.orders.includes(o.order_number)) row.orders.push(o.order_number);
      plain.set(c.title.trim(), row);
    }
  }
  const counted = [...plain].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))
    .map(([title, r]) => `${r.n} x ${title} (${r.orders.join(', ')})`);
  return { orderIds, lines: [...counted, ...written] };
}

export interface KitchenTicket {
  id: string; day: string; seq: number; title: string; order_ids: string[]; lines: string[];
  status: 'sending' | 'sent' | 'failed'; square_order_id: string | null; closed_at: string | null;
}

/** When the kitchen hears about an order, and what it says. */
interface Plan { tellAt: string; until: string; ready: string | null; label: string }

/** 14:00 -> "2pm", 15:30 -> "3:30pm" */
export const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
};

/** Null when there's nothing to tell the kitchen today. Times are London wall-clock "HH:MM". */
export function kitchenPlan(o: OrderRow, now = new Date()): Plan | null {
  const today = londonDateKey(now);
  const pickup = isPickupOrder(o);
  if (!pickup && !isSameDayCourier(o)) {
    // No time of its own: it goes in the post, so it's always a morning job.
    return slipsForToday([o], now).length ? { tellAt: START, until: POST_END, ready: null, label: 'DELIVERY' } : null;
  }
  if (!['new', 'acknowledged', 'preparing'].includes(o.internal_status) || o.test || o.cancelled_at) return null;
  const courier = pickup ? null : courierInfo(o);
  const at = (pickup ? o.pickup_slot_start : courier!.plannedReadyAt ?? courier!.estimatedPickupAt)
    ?? (o.time_confirmed ? o.required_fulfilment_at : null);
  const word = pickup ? 'PICKUP' : 'COURIER';
  if (!at) return operationalDateKey(o) === today ? { tellAt: START, until: END, ready: null, label: `${word} today, no time given` } : null;

  const ready = new Date(at);
  if (londonDateKey(ready) !== today || ready <= now) return null;
  const time = formatLondonTime(ready);
  const label = `${word} ${clock(time)}`;
  const placed = new Date(o.shopify_created_at);
  const yesterday = londonDateKey(new Date(londonWallTimeToUtc(today, '12:00').getTime() - 86400000));
  if (londonDateKey(placed) >= yesterday && placed < londonWallTimeToUtc(today, START)) return { tellAt: START, until: END, ready: null, label };
  const early = new Date(ready.getTime() - LEAD_HOURS * 3600000);
  const tellAt = londonDateKey(early) < today ? START : formatLondonTime(early);
  return { tellAt: tellAt < START ? START : tellAt, until: END, ready: time, label };
}

export interface KitchenGroup { title: string; sections: Array<{ label: string; orders: OrderRow[] }> }

/** What to send right now: the morning round on one ticket, then one ticket for each time. Each order is told once. */
export function groupsToTell(orders: OrderRow[], tickets: KitchenTicket[], now = new Date()): KitchenGroup[] {
  const today = londonDateKey(now);
  const time = formatLondonTime(now);
  const told = new Set(tickets.filter((t) => t.status === 'sent' || t.day === today).flatMap((t) => t.order_ids));
  const due = orders.filter((o) => !told.has(o.id))
    .map((o) => ({ o, plan: kitchenPlan(o, now), sort: o.pickup_slot_start ?? o.required_fulfilment_at ?? '' }))
    .filter((x): x is typeof x & { plan: Plan } => Boolean(x.plan && x.plan.tellAt <= time && time < x.plan.until))
    .sort((a, b) => (a.plan.ready ?? '').localeCompare(b.plan.ready ?? '') || Number(b.plan.label === 'DELIVERY') - Number(a.plan.label === 'DELIVERY')
      || a.sort.localeCompare(b.sort) || a.o.shopify_created_at.localeCompare(b.o.shopify_created_at));
  const groups = new Map<string, KitchenGroup>();
  for (const { o, plan } of due) {
    const key = plan.ready ?? '';
    const g = groups.get(key) ?? { title: plan.ready ? `Ready by ${clock(plan.ready)}` : KITCHEN_TITLE, sections: [] };
    const s = g.sections.find((x) => x.label === plan.label);
    if (s) s.orders.push(o);
    else g.sections.push({ label: plan.label, orders: [o] });
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** The ticket's lines, each saying where the cake is going. */
export function groupLines(g: KitchenGroup, lines: KitchenLine[]): { orderIds: string[]; lines: string[] } {
  const parts = g.sections.map((s) => ({ label: s.label, ...cakeLines(s.orders, lines) }));
  return { orderIds: parts.flatMap((p) => p.orderIds), lines: parts.flatMap((p) => p.lines.map((l) => `${p.label}: ${l}`)) };
}

export const ticketId = (day: string, seq: number) => `d${day.replace(/-/g, '')}-${seq}`;
