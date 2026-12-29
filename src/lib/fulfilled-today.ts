import { londonDateKey, londonWallTimeToUtc } from '@/lib/dates';

/** When an order was finished: Shopify closes it on fulfilment, else its last change. */
export const finishedAt = (o: { closed_at: string | null; shopify_updated_at: string | null }): Date | null => {
  const at = o.closed_at ?? o.shopify_updated_at;
  return at ? new Date(at) : null;
};

/** Midnight this morning in London, as the UTC instant to query from. */
export const startOfLondonDay = (now = new Date()): string => londonWallTimeToUtc(londonDateKey(now)).toISOString();

/** Orders finished today in London, latest first. */
export function finishedToday<T extends { closed_at: string | null; shopify_updated_at: string | null }>(orders: T[], now = new Date()): T[] {
  const today = londonDateKey(now);
  return orders
    .filter((o) => { const at = finishedAt(o); return at !== null && londonDateKey(at) === today; })
    .sort((a, b) => finishedAt(b)!.getTime() - finishedAt(a)!.getTime());
}
