import { describe, it, expect } from 'vitest';
import { quickLinesByOrder } from '@/lib/quick-view';

const G = { name: '_Bundle Group', value: 'g1' };

describe('quick view lines', () => {
  it('lists items with variant and chosen options, skipping delivery, refunded and hamper header lines', () => {
    const out = quickLinesByOrder([
      { order_id: 'a', title: 'Chocolate Spoon', variant_title: 'Dark', sku: 'X', quantity: 2, properties: [G, { name: '_Bundle Unit', value: '2' }] },
      { order_id: 'a', title: 'Italian Bear Chocolate Hamper', variant_title: 'Large', sku: null, quantity: 1,
        properties: [{ name: 'Bundle ID', value: 'g1' }, G, { name: 'Choose five treats', value: '2 × Chocolate Spoon — Dark' }] },
      { order_id: 'a', title: 'Delivery', variant_title: null, sku: 'IBC-DEL-STD', quantity: 1, properties: [] },
      { order_id: 'a', title: 'Gone', variant_title: null, sku: null, quantity: 1, refunded_quantity: 1, properties: [] },
      { order_id: 'b', title: 'Chocolate Cake', variant_title: 'Default Title', sku: null, quantity: 1,
        properties: [{ name: 'Personalised message', value: 'Happy birthday' }, { name: '_Linked add-on key', value: 'k' }] },
    ]);
    expect(out.a).toEqual([{ quantity: 2, title: 'Chocolate Spoon', variant: 'Dark', details: [] }]);
    expect(out.b).toEqual([{ quantity: 1, title: 'Chocolate Cake', variant: null, details: ['Personalised message: Happy birthday'] }]);
  });
});
