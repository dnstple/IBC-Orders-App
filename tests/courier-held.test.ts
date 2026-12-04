import { describe, it, expect } from 'vitest';
import type { OrderRow } from '@/types/db';
import { shopifyFulfilledButCourierPending } from '@/lib/shopify/sync';
import { nativeStatus } from '@/lib/operational';

// #1176 (4 Dec 2026): same-day Gophr order, FULFILLED in Shopify 6s after it
// was placed because booking the rider creates the fulfilment.
const now = new Date('2026-12-04T16:00:00Z');

describe('same-day courier orders stay live after the rider is booked', () => {
  it('holds a same-day order on its delivery day (and later days)', () => {
    expect(shopifyFulfilledButCourierPending('sameday', '2026-12-04', now)).toBe(true);
    expect(shopifyFulfilledButCourierPending('sameday', '2026-12-05', now)).toBe(true);
  });
  it('lets it close once the delivery day has passed', () => {
    expect(shopifyFulfilledButCourierPending('sameday', '2026-12-03', now)).toBe(false);
  });
  it('never holds other orders', () => {
    expect(shopifyFulfilledButCourierPending('standard', '2026-12-04', now)).toBe(false);
    expect(shopifyFulfilledButCourierPending('scheduled', '2026-12-04', now)).toBe(false);
    expect(shopifyFulfilledButCourierPending(null, '2026-12-04', now)).toBe(false);
  });
});

describe('tile status label', () => {
  const o = (over: Partial<OrderRow>) => ({
    cancelled_at: null, financial_status: 'PAID', shopify_fulfillment_status: 'FULFILLED',
    fulfillment_method: 'local_delivery', pickup_requested: false, delivery_option: 'sameday', internal_status: 'new', ...over,
  }) as OrderRow;
  it('a held courier order shows its real stage, not "Fulfilled"', () => {
    expect(nativeStatus(o({}))).toBe('Unfulfilled');
    expect(nativeStatus(o({ internal_status: 'packed' }))).toBe('Packed');
  });
  it('shows Fulfilled once staff hand it over, and for ordinary orders', () => {
    expect(nativeStatus(o({ internal_status: 'fulfilled' }))).toBe('Fulfilled');
    expect(nativeStatus(o({ delivery_option: 'standard', fulfillment_method: 'shipping' }))).toBe('Fulfilled');
  });
});
