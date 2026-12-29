import { describe, it, expect } from 'vitest';
import { finishedToday, startOfLondonDay } from '@/lib/fulfilled-today';

const o = (id: string, closed_at: string | null, shopify_updated_at: string | null = closed_at) => ({ id, closed_at, shopify_updated_at });

describe('fulfilled today', () => {
  it('keeps only today, latest first', () => {
    const now = new Date('2026-12-29T15:00:00Z');
    const list = [o('early', '2026-12-29T09:00:00Z'), o('late', '2026-12-29T13:22:59Z'), o('yesterday', '2026-12-28T23:59:00Z')];
    expect(finishedToday(list, now).map((x) => x.id)).toEqual(['late', 'early']);
  });

  it('leaves out an order fulfilled yesterday but edited today', () => {
    expect(finishedToday([o('x', '2026-12-28T12:00:00Z', '2026-12-29T09:00:00Z')], new Date('2026-12-29T15:00:00Z'))).toEqual([]);
  });

  it('uses the last change when Shopify left the order open', () => {
    expect(finishedToday([o('x', null, '2026-12-29T09:00:00Z'), o('y', null)], new Date('2026-12-29T15:00:00Z'))).toHaveLength(1);
  });

  it('starts the day at London midnight, in summer too', () => {
    expect(startOfLondonDay(new Date('2026-12-29T15:00:00Z'))).toBe('2026-12-29T00:00:00.000Z');
    expect(startOfLondonDay(new Date('2026-07-10T23:30:00Z'))).toBe('2026-07-10T23:00:00.000Z');
  });
});
