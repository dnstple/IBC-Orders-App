import { describe, it, expect } from 'vitest';
import { checkWeight, kg, type ExpectedWeight } from '@/lib/expected-weight';
import { expectedFromLines, type WeighedLine } from '@/lib/expected-weight-load';

const e = (productsGrams: number, extra: Partial<ExpectedWeight> = {}): ExpectedWeight => ({ productsGrams, unweighed: 0, baskets: 0, ...extra });
const line = (title: string, grams: number | null, qty = 1, keys: string[] = [], sku: string | null = null): WeighedLine => ({
  title, sku, unfulfilledQuantity: qty, customAttributes: keys.map((key) => ({ key })),
  variant: grams === null ? null : { inventoryItem: { measurement: { weight: { value: grams, unit: 'GRAMS' } } } },
});

describe('weight check', () => {
  it('accepts the real parcels weighed so far', () => {
    expect(checkWeight(4700, e(3000))).toBeNull(); // #1231
    expect(checkWeight(750, e(400))).toBeNull(); // #1230
  });

  it('stops an extra or missing zero and suggests the likely weight', () => {
    expect(checkWeight(12000, e(900))).toMatchObject({ problem: 'heavy', suggestion: 1200 });
    expect(checkWeight(250, e(2100))).toMatchObject({ problem: 'light', suggestion: 2500 });
    expect(checkWeight(2000, e(90))).toMatchObject({ problem: 'heavy', suggestion: 200 });
  });

  it('allows for baskets and items with no weight', () => {
    expect(checkWeight(5000, e(1500))).not.toBeNull();
    expect(checkWeight(5000, e(1500, { baskets: 1 }))).toBeNull();
    expect(checkWeight(1200, e(0, { unweighed: 1 }))).toBeNull();
  });

  it('only questions very heavy parcels when Shopify gave no weight', () => {
    expect(checkWeight(9000, null)).toBeNull();
    expect(checkWeight(15000, null)).toMatchObject({ problem: 'heavy', suggestion: null });
  });

  it('adds up only what is still to be sent', () => {
    expect(expectedFromLines([
      line('Dark Chocolate Spread 250g', 430, 2),
      line('Already sent', 500, 0),
      line('Same-day delivery', 0, 1, [], 'IBC-DEL-5'),
      line('Italian Bear Chocolate Hamper', 0, 1, ['Bundle ID', '_Bundle Group']),
      line('Wicker Basket', 0, 1, ['_Bundle Group']),
      line('Mystery', null),
    ])).toEqual({ productsGrams: 860, unweighed: 1, baskets: 1 });
  });

  it('writes weights the way people say them', () => {
    expect([kg(750), kg(2500), kg(12000), kg(20000), kg(1250)]).toEqual(['750 g', '2.5 kg', '12 kg', '20 kg', '1.25 kg']);
  });
});
