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

  it('lists gift box flavours biggest first, without repeating the box size', () => {
    const box = (selection: string, pieces: string) => quickLinesByOrder([{
      order_id: 'a', title: 'Gift Box', variant_title: '16 pieces', sku: null, quantity: 1, properties: [
        { name: 'Gift Box Limit', value: '16' }, { name: 'Gift Box Selection', value: selection }, { name: 'Gift Box Pieces', value: pieces },
      ] }]).a![0]!;
    const full = box('2 × Praline Hazelnut, 1 × Chili Praline, 10 × Truffle Honey & Cinnamon, 3 × Truffle Milk', '16 of 16');
    expect(full.details).toEqual([]);
    expect(full.lists).toEqual([{ name: 'Gift Box Selection', entries: [
      '10 × Truffle Honey & Cinnamon', '3 × Truffle Milk', '2 × Praline Hazelnut', '1 × Chili Praline',
    ] }]);
    expect(box('2 × Truffle Milk, 1 × Truffle Dark', '3 of 16').details).toEqual(['Gift Box Pieces: 3 of 16']);
    expect(box('Random', '16 random pieces').details).toEqual(['Gift Box Selection: Random', 'Gift Box Pieces: 16 random pieces']);
  });
});
