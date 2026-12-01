import { describe, it, expect } from 'vitest';
import { lineFlags, tileFlagsByOrder } from '@/lib/tile-flags';

const l = (title: string, sku: string | null = null, properties: Array<{ name: string; value: string }> = []) => ({ title, sku, properties });

describe('tile flags', () => {
  it('spots a personalised message line, by title or SKU', () => {
    expect(lineFlags(l('Personalised message')).message).toBe(true);
    expect(lineFlags(l('Message', 'CAK-PER')).message).toBe(true);
  });

  it('spots a personalised message written on the cake line', () => {
    expect(lineFlags(l('Chocolate Cake', 'CAK-CHC-WHL', [{ name: 'Personalised message', value: 'Happy birthday' }])).message).toBe(true);
    expect(lineFlags(l('Chocolate Cake', 'CAK-CHC-WHL', [{ name: 'Personalised message', value: '  ' }])).message).toBe(false);
  });

  it('spots a hamper by its bundle properties', () => {
    expect(lineFlags(l('Praline Hazelnut', null, [{ name: '_Bundle Group', value: 'b1' }])).hamper).toBe(true);
    expect(lineFlags(l('Hamper', null, [{ name: 'Bundle ID', value: 'b1' }])).hamper).toBe(true);
  });

  it('flags nothing on an ordinary order', () => {
    expect(lineFlags(l('Praline Hazelnut', 'PRA-HAZ'))).toEqual({ message: false, hamper: false });
  });

  it('rolls lines up per order', () => {
    const flags = tileFlagsByOrder([
      { order_id: 'a', ...l('Chocolate Cake') },
      { order_id: 'a', ...l('Personalised message', 'CAK-PER') },
      { order_id: 'b', ...l('Prosecco', null, [{ name: '_Bundle Group', value: 'x' }]) },
      { order_id: 'c', ...l('Truffle Dark') },
    ]);
    expect(flags).toEqual({
      a: { message: true, hamper: false },
      b: { message: false, hamper: true },
      c: { message: false, hamper: false },
    });
  });
});
