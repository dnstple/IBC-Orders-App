/**
 * Automatic order slips (Daniel, 31 Dec 2026). Every slip for the day prints
 * at the shop from 7am, so the kitchen makes the order from it and the packer
 * puts it in the box. Pure rules; auto-slips-run.ts does the work.
 *
 *  - Which: what the Deliveries board says to post today, late ones first,
 *    plus same-day courier orders for today. Orders already packed are left.
 *  - An order that comes in before the cut-off is due today, so it prints
 *    within minutes. After the cut-off it's due next posting day and waits.
 *  - A slip that has printed, by hand or by itself, never prints again alone.
 *  - If the printer is off, one slip is tried every 10 minutes until one
 *    comes out. Then the rest follow.
 */
import type { OrderRow } from '@/types/db';
import { dueToPostToday, shipByDate } from '@/lib/ship-by';
import { deliveryInfo, isPickupOrder } from '@/lib/operational';
import { formatLondonTime, londonDateKey } from '@/lib/dates';

export const AUTO_SLIPS_KEY = 'auto_slips';
export const AUTO_SLIP_START = '07:00';
/** Nothing prints by itself after this: the shop is done posting for the day. */
export const AUTO_SLIP_END = '19:00';
const RETRY_MINUTES = 10;

export interface SlipJob {
  order_id: string | null;
  status: 'queued' | 'printing' | 'printed' | 'stuck' | 'failed' | 'expired';
  auto: boolean;
  items_key: string | null;
  warnings?: string[] | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

const live = (j: SlipJob) => j.status === 'queued' || j.status === 'printing';
const missed = (j: SlipJob) => ['stuck', 'failed', 'expired'].includes(j.status);

/** On unless a manager has turned it off. */
export const autoSlipsOn = (value: unknown) => (value as { enabled?: boolean } | null)?.enabled !== false;

const waiting = (o: OrderRow) => ['new', 'acknowledged', 'preparing'].includes(o.internal_status) && !o.test && !o.cancelled_at;

/** Orders whose slip belongs in today's pile, in the order they should come out. */
export function slipsForToday(orders: OrderRow[], now = new Date()): OrderRow[] {
  const today = londonDateKey(now);
  const sameDay = orders.filter((o) => !isPickupOrder(o) && o.delivery_option === 'sameday' && deliveryInfo(o).date === today);
  return [...sameDay, ...dueToPostToday(orders, now)].filter(waiting);
}

/** The slips to send to the printer right now. */
export function slipsToPrint(orders: OrderRow[], jobs: SlipJob[], now = new Date()): OrderRow[] {
  const time = formatLondonTime(now);
  if (time < AUTO_SLIP_START || time >= AUTO_SLIP_END) return [];
  const of = (o: OrderRow) => jobs.filter((j) => j.order_id === o.id);
  const todo = slipsForToday(orders, now).filter((o) => !of(o).some((j) => live(j) || j.status === 'printed'));

  const last = jobs.filter((j) => j.finished_at && j.status !== 'expired')
    .sort((a, b) => b.finished_at!.localeCompare(a.finished_at!))[0];
  if (!last || !missed(last)) return todo;
  // The printer isn't answering. Try one, the least-tried, so a single bad slip can't hold up the rest.
  if (now.getTime() - new Date(last.finished_at!).getTime() < RETRY_MINUTES * 60000 || jobs.some(live)) return [];
  const tries = (o: OrderRow) => of(o).filter(missed).length;
  return [...todo].sort((a, b) => tries(a) - tries(b)).slice(0, 1);
}

/** Orders due today whose slip still hasn't come out 10 minutes after it was first sent. */
export function slipsNotPrinting(orders: OrderRow[], jobs: SlipJob[], now = new Date()): OrderRow[] {
  return slipsForToday(orders, now).filter((o) => {
    const mine = jobs.filter((j) => j.order_id === o.id);
    return mine.length > 0 && !mine.some((j) => j.status === 'printed')
      && mine.some((j) => now.getTime() - new Date(j.created_at).getTime() >= RETRY_MINUTES * 60000);
  });
}

export type SlipState =
  | { kind: 'printed'; at: string; auto: boolean; changed: boolean; warnings: string[] }
  | { kind: 'printing' }
  | { kind: 'missed'; error: string | null }
  | { kind: 'none' };

/** What to tell staff about one order's slip. `key` is the fingerprint of the items now. */
export function slipState(jobs: SlipJob[], key?: string | null): SlipState {
  if (jobs.some(live)) return { kind: 'printing' };
  const newest = [...jobs].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const done = newest.find((j) => j.status === 'printed');
  if (done) {
    return {
      kind: 'printed', at: done.finished_at ?? done.created_at, auto: done.auto, warnings: done.warnings ?? [],
      changed: Boolean(key && done.items_key && done.items_key !== key),
    };
  }
  return newest[0] ? { kind: 'missed', error: newest[0].error } : { kind: 'none' };
}

/** The day this order's slip prints by itself, or null if it won't. */
export function autoSlipDay(o: OrderRow, now = new Date()): string | null {
  if (!waiting(o) || isPickupOrder(o)) return null;
  const today = londonDateKey(now);
  const day = o.delivery_option === 'sameday' ? deliveryInfo(o).date : shipByDate(o);
  if (!day) return null;
  const from = day < today && o.delivery_option !== 'sameday' ? today : day;
  if (from < today) return null;
  return from === today && formatLondonTime(now) >= AUTO_SLIP_END ? null : from;
}

/** Changes when an item, option, message or quantity changes, whatever order the lines come in. */
export function itemsKeysByOrder(lines: Array<Parameters<typeof itemsKey>[0][number] & { order_id: string }>): Record<string, string> {
  const by: Record<string, typeof lines> = {};
  for (const l of lines) (by[l.order_id] ??= []).push(l);
  return Object.fromEntries(Object.entries(by).map(([id, mine]) => [id, itemsKey(mine)]));
}

export function itemsKey(lines: Array<{
  title: string; variant_title?: string | null; quantity: number; refunded_quantity?: number | null;
  properties?: Array<{ name: string; value: string }> | null;
}>): string {
  const text = lines
    .map((l) => ({ ...l, left: l.quantity - (l.refunded_quantity ?? 0) }))
    .filter((l) => l.left > 0)
    .map((l) => JSON.stringify([l.title, l.variant_title ?? '', l.left, (l.properties ?? []).map((p) => `${p.name}=${p.value}`).sort()]))
    .sort().join('\n');
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
