/**
 * The morning ticket on the kitchen screen: every cake that has to be posted
 * today, as one Square KDS order called "IBC deliveries". Pure: orders and
 * items in, ticket lines out.
 */
import type { OrderRow } from '@/types/db';
import { slipsForToday } from '@/lib/auto-slips';
import { formatLondonTime } from '@/lib/dates';

export const KITCHEN_KEY = 'kitchen_ticket';
export const KITCHEN_TITLE = 'IBC deliveries';
const START = '07:00';
const END = '19:00';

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
  id: string; day: string; seq: number; order_ids: string[]; lines: string[];
  status: 'sending' | 'sent' | 'failed'; square_order_id: string | null; closed_at: string | null;
}

/** Orders due out today whose cakes the kitchen hasn't been told about. */
export function ordersToTell(orders: OrderRow[], tickets: KitchenTicket[], today: string, now = new Date()): OrderRow[] {
  const told = new Set(tickets.filter((t) => t.status === 'sent' || t.day === today).flatMap((t) => t.order_ids));
  return slipsForToday(orders, now).filter((o) => !told.has(o.id));
}

export const ticketId = (day: string, seq: number) => `d${day.replace(/-/g, '')}-${seq}`;
