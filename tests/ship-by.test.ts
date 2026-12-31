import { describe, it, expect } from 'vitest';
import type { OrderRow } from '@/types/db';
import { prevShippingDay, nextShippingDay, shipByDate, shipBy, dueToPostToday, postDayHeading } from '@/lib/ship-by';

const order = (over: Partial<OrderRow>): OrderRow =>
  ({
    pickup_requested: false, fulfillment_method: 'shipping', delivery_option: 'scheduled',
    delivery_date: null, delivery_label: null, date_source: 'delivery_scheduled', operational_date: null,
    internal_status: 'acknowledged', cancelled_at: null, shopify_fulfillment_status: 'UNFULFILLED',
    shopify_created_at: '2026-12-01T17:38:36+00:00', ...over,
  }) as OrderRow;

// London noon on a given day
const at = (key: string, time = '12:00:00') => new Date(`${key}T${time}Z`);

describe('shipping days', () => {
  it('steps back over Sundays: a Monday delivery ships on Saturday', () => {
    expect(prevShippingDay('2026-12-07')).toBe('2026-12-05'); // Mon -> Sat
    expect(prevShippingDay('2026-12-10')).toBe('2026-12-09'); // Thu -> Wed
  });
  it('steps back over Christmas', () => {
    expect(prevShippingDay('2026-12-29')).toBe('2026-12-24'); // 28 BH, 27 Sun, 26 Boxing, 25 Xmas
  });
  it('next shipping day skips Sunday', () => {
    expect(nextShippingDay('2026-12-05')).toBe('2026-12-07');
  });
});

describe('ship-by date', () => {
  it('real #1171: delivery Thu 10 Dec ships Wed 9 Dec', () => {
    expect(shipByDate(order({ delivery_date: '2026-12-10', delivery_label: 'Thu 10th Dec' }))).toBe('2026-12-09');
  });
  it('standard: before 10am ships that day, from 10am the next shipping day', () => {
    const std = { delivery_option: 'standard', date_source: 'delivery_standard' } as Partial<OrderRow>;
    expect(shipByDate(order({ ...std, shopify_created_at: '2026-12-02T09:30:00+00:00' }))).toBe('2026-12-02');
    expect(shipByDate(order({ ...std, shopify_created_at: '2026-12-02T09:59:59+00:00' }))).toBe('2026-12-02');
    expect(shipByDate(order({ ...std, shopify_created_at: '2026-12-02T10:00:00+00:00' }))).toBe('2026-12-03');
    expect(shipByDate(order({ ...std, shopify_created_at: '2026-07-08T09:00:00+00:00' }))).toBe('2026-07-09'); // 10am in summer time
    expect(shipByDate(order({ ...std, shopify_created_at: '2026-12-02T15:43:44+00:00' }))).toBe('2026-12-03');
    expect(shipByDate(order({ ...std, shopify_created_at: '2026-12-05T14:00:00+00:00' }))).toBe('2026-12-07'); // Sat pm -> Mon
    expect(shipByDate(order({ ...std, shopify_created_at: '2026-12-06T09:00:00+00:00' }))).toBe('2026-12-07'); // Sunday -> Mon
  });
  it('no ship-by for collections, same-day courier or orders with no delivery choice', () => {
    expect(shipByDate(order({ pickup_requested: true, delivery_date: '2026-12-10' }))).toBeNull();
    expect(shipByDate(order({ delivery_option: 'sameday', delivery_date: '2026-12-10' }))).toBeNull();
    expect(shipByDate(order({ delivery_option: null, date_source: null }))).toBeNull();
  });
});

describe('ship-by state on the tile', () => {
  const o = order({ delivery_date: '2026-12-10' }); // ships Wed 9 Dec
  it('later, tomorrow, today, overdue', () => {
    expect(shipBy(o, at('2026-12-02'))).toMatchObject({ state: 'later', label: 'Ship Wed 9 Dec' });
    expect(shipBy(o, at('2026-12-08'))).toMatchObject({ state: 'tomorrow', label: 'Ship tomorrow (Wed 9 Dec)' });
    expect(shipBy(o, at('2026-12-09'))).toMatchObject({ state: 'today', label: 'Ship today' });
    expect(shipBy(o, at('2026-12-10'))).toMatchObject({ state: 'overdue', label: 'Overdue: should have shipped Wed 9 Dec' });
  });
  it('Saturday looking at a Monday ship-by: it is the next shipping day', () => {
    const tue = order({ delivery_date: '2026-12-08' }); // ships Mon 7 Dec
    expect(shipBy(tue, at('2026-12-05'))).toMatchObject({ state: 'tomorrow', label: 'Ship next: Mon 7 Dec' });
    expect(shipBy(tue, at('2026-12-06'))).toMatchObject({ state: 'tomorrow', label: 'Ship tomorrow (Mon 7 Dec)' });
  });
  it('the London day, not UTC: 00:30 BST on 9 Jul is already the 9th', () => {
    const jul = order({ delivery_date: '2026-07-10' }); // ships Thu 9 Jul
    expect(shipBy(jul, new Date('2026-07-08T23:30:00Z'))?.state).toBe('today');
  });
  it('gone once fulfilled or cancelled', () => {
    expect(shipBy(order({ delivery_date: '2026-12-10', internal_status: 'fulfilled' }), at('2026-12-09'))).toBeNull();
    expect(shipBy(order({ delivery_date: '2026-12-10', shopify_fulfillment_status: 'FULFILLED' }), at('2026-12-09'))).toBeNull();
    expect(shipBy(order({ delivery_date: '2026-12-10', cancelled_at: '2026-12-03T10:00:00Z' }), at('2026-12-09'))).toBeNull();
  });
});

describe('deliveries by posting day', () => {
  const now = at('2026-12-30', '10:00:00');
  const o = (id: string, over: Partial<OrderRow>) => order({ id, test: false, ...over } as Partial<OrderRow>);

  it('lists what must be posted today, late ones first, and nothing else', () => {
    const list = dueToPostToday([
      o('later', { delivery_date: '2027-01-05' }),
      o('today', { delivery_date: '2026-12-31' }),
      o('late', { delivery_date: '2026-12-30' }),
      o('collected', { delivery_date: '2026-12-31', shopify_fulfillment_status: 'FULFILLED' }),
      o('test', { delivery_date: '2026-12-31', test: true }),
      o('courier', { delivery_option: 'sameday', delivery_date: '2026-12-30' }),
      o('pickup', { pickup_requested: true }),
    ], now);
    expect(list.map((x) => x.id)).toEqual(['late', 'today']);
  });

  it('heads each group with the posting day', () => {
    expect(postDayHeading('2026-12-29', now)).toEqual({ text: 'Overdue: should have been posted Tue 29 Dec', overdue: true });
    expect(postDayHeading('2026-12-30', now).text).toBe('Post today (Wed 30 Dec)');
    expect(postDayHeading('2026-12-31', now).text).toBe('Post tomorrow (Thu 31 Dec)');
    expect(postDayHeading('2027-01-04', now).text).toBe('Post Mon 4 Jan');
  });
});
