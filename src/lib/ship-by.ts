/**
 * "Ship by" for posted delivery orders (Deliveries board, Dec 2026).
 *
 * Posting is Royal Mail Tracked 24: posted one day, delivered the next. So
 * an order the customer wants on Thu 10 Dec must be posted on Wed 9 Dec.
 *
 * Rules:
 *  - Shipping days are Mon–Sat. No collections on Sundays or on England &
 *    Wales bank holidays (plus Boxing Day), so ship-by steps back over them:
 *    a Monday delivery ships on the Saturday before.
 *  - Scheduled orders (the customer chose a day): the last shipping day
 *    before that day.
 *  - Standard ("Next Day") orders: the day it was ordered if before the
 *    10am cut-off and that is a shipping day, otherwise the next shipping day.
 *  - Same-day courier orders, collections, fulfilled/cancelled orders and old
 *    orders with no delivery choice get no ship-by.
 */
import type { OrderRow } from '@/types/db';
import { isPickupOrder, deliveryInfo } from '@/lib/operational';
import { londonDateKey } from '@/lib/dates';

/** No Royal Mail collection on these (England & Wales bank holidays, plus 26 Dec). */
const NO_COLLECTION = new Set([
  '2026-12-25', '2026-12-26', '2026-12-28',
  '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30',
  '2027-12-25', '2027-12-27', '2027-12-28',
]);

const CUTOFF_HOUR = 10;

const toDate = (key: string) => new Date(`${key}T12:00:00Z`);
const toKey = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (key: string, n: number) => toKey(new Date(toDate(key).getTime() + n * 86400000));

export function isShippingDay(key: string): boolean {
  return toDate(key).getUTCDay() !== 0 && !NO_COLLECTION.has(key);
}

/** The last shipping day strictly before `key`. */
export function prevShippingDay(key: string): string {
  let d = addDays(key, -1);
  while (!isShippingDay(d)) d = addDays(d, -1);
  return d;
}

/** The first shipping day strictly after `key`. */
export function nextShippingDay(key: string): string {
  let d = addDays(key, 1);
  while (!isShippingDay(d)) d = addDays(d, 1);
  return d;
}

/** 'Wed 9 Dec' */
export function shipDayLabel(key: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(toDate(key));
}

export function shipByDate(o: OrderRow): string | null {
  if (isPickupOrder(o) || o.delivery_option === 'sameday') return null;
  const info = deliveryInfo(o);
  if (info.kind === 'scheduled' && info.date) return prevShippingDay(info.date);
  if (info.kind === 'standard') {
    const placed = new Date(o.shopify_created_at);
    const day = londonDateKey(placed);
    const hour = parseInt(
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hour12: false }).format(placed),
      10
    ) % 24;
    return hour < CUTOFF_HOUR && isShippingDay(day) ? day : nextShippingDay(day);
  }
  return null;
}

export type ShipState = 'later' | 'tomorrow' | 'today' | 'overdue';

export interface ShipBy {
  date: string;
  state: ShipState;
  label: string;
}

/** What the Deliveries tile shows, or null when nothing needs posting. */
export function shipBy(o: OrderRow, now = new Date()): ShipBy | null {
  if (o.cancelled_at || ['fulfilled', 'cancelled', 'refunded'].includes(o.internal_status)) return null;
  if (o.shopify_fulfillment_status === 'FULFILLED') return null;
  const date = shipByDate(o);
  if (!date) return null;
  const today = londonDateKey(now);
  const day = shipDayLabel(date);
  if (date < today) return { date, state: 'overdue', label: `Overdue: should have shipped ${day}` };
  if (date === today) return { date, state: 'today', label: 'Ship today' };
  if (date === nextShippingDay(today)) {
    const tomorrow = date === addDays(today, 1);
    return { date, state: 'tomorrow', label: tomorrow ? `Ship tomorrow (${day})` : `Ship next: ${day}` };
  }
  return { date, state: 'later', label: `Ship ${day}` };
}

/** Posted deliveries that should go out today, late ones first. */
export function dueToPostToday(orders: OrderRow[], now = new Date()): OrderRow[] {
  return orders
    .map((o) => ({ o, ship: o.test ? null : shipBy(o, now) }))
    .filter((x) => x.ship?.state === 'today' || x.ship?.state === 'overdue')
    .sort((a, b) => a.ship!.date.localeCompare(b.ship!.date) || a.o.shopify_created_at.localeCompare(b.o.shopify_created_at))
    .map((x) => x.o);
}

/** Heading for a group of deliveries that share a posting day. */
export function postDayHeading(key: string, now = new Date()): { text: string; overdue: boolean } {
  const today = londonDateKey(now);
  const day = shipDayLabel(key);
  if (key < today) return { text: `Overdue: should have been posted ${day}`, overdue: true };
  if (key === today) return { text: `Post today (${day})`, overdue: false };
  if (key === addDays(today, 1)) return { text: `Post tomorrow (${day})`, overdue: false };
  return { text: `Post ${day}`, overdue: false };
}
