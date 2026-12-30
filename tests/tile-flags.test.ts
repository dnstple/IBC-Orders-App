import { describe, it, expect } from 'vitest';
import { withoutBoxedHamperHeaders, lineFlags, tileFlagsByOrder } from '@/lib/tile-flags';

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

  // Lines as on the real orders: #1232 and #1221 (standard box), #1213 (basket
  // paid for), #1194 (basket included at £0, header with no Packing).
  const g = { name: '_Bundle Group', value: 'b1' };
  const header = (packing?: string) => l('Italian Bear Chocolate Hamper', null, [
    { name: 'Bundle ID', value: 'b1' }, g, { name: '_IBC Bundle Items', value: '[]' },
    ...(packing ? [{ name: 'Packing', value: packing }] : [])]);
  const treat = l('Almond Dragees 100g', 'DRA-ALM-100G-MLK', [g]);
  const basket = l('Wicker Basket', null, [g]);
  const flagged = (lines: ReturnType<typeof l>[]) =>
    tileFlagsByOrder(lines.map((x) => ({ order_id: 'a', ...x }))).a.hamper;

  it('treats a hamper in a standard box as an ordinary order, without its header', () => {
    const lines = [treat, header('Standard box')];
    expect(flagged(lines)).toBe(false);
    expect(withoutBoxedHamperHeaders(lines)).toEqual([treat]);
  });

  it('flags a hamper with a wicker basket, paid or included, and keeps its header', () => {
    for (const lines of [[treat, basket, header('Large wicker basket')], [treat, basket, header()],
      [treat, header('Small basket, the rest packed separately')]]) {
      expect(flagged(lines)).toBe(true);
      expect(withoutBoxedHamperHeaders(lines)).toEqual(lines);
    }
  });

  it('keeps a header that is the only record of the hamper, and ignores a refunded basket', () => {
    expect(withoutBoxedHamperHeaders([header('Standard box')])).toHaveLength(1);
    expect(flagged([treat, { ...basket, quantity: 1, refunded_quantity: 1 } as typeof basket, header()])).toBe(false);
  });

  it('spots a hamper by title', () => {
    expect(lineFlags(l('Wicker Hamper Basket')).hamper).toBe(true);
    expect(lineFlags(l('Chocolate Hamperella')).hamper).toBe(false);
  });

  it('flags nothing on an ordinary order', () => {
    expect(lineFlags(l('Praline Hazelnut', 'PRA-HAZ'))).toEqual({ message: false, messages: [], hamper: false });
  });

  it('rolls lines up per order', () => {
    const flags = tileFlagsByOrder([
      { order_id: 'a', ...l('Chocolate Cake') },
      { order_id: 'a', ...l('Personalised message', 'CAK-PER') },
      { order_id: 'b', ...l('Wicker Basket', null, [{ name: '_Bundle Group', value: 'x' }]) },
      { order_id: 'c', ...l('Truffle Dark') },
    ]);
    expect(flags).toEqual({
      a: { message: true, messages: [], hamper: false },
      b: { message: false, messages: [], hamper: true },
      c: { message: false, messages: [], hamper: false },
    });
  });

  // Order #1168 as stored (30 Nov 2026): the message is on the cake AND on the
  // CAK-PER child line, and must show once.
  it('reads the real #1168 lines: one message, shown once', () => {
    const msg = { name: 'Personalised message', value: 'you 20th edition' };
    const flags = tileFlagsByOrder([
      { order_id: '1168', title: 'Personalised Message', sku: 'CAK-PER', properties: [
        { name: '_Added to cake', value: 'Dolce Ricco - Default Title / SKU: CAK-DOL-WHL' },
        { name: '_Linked cake key', value: 'dolce-ricco-whole-53092873568522-1796077431980' }, msg] },
      { order_id: '1168', title: 'Dolce Ricco', sku: 'CAK-DOL-WHL', properties: [
        { name: '_Linked add-on key', value: 'dolce-ricco-whole-53092873568522-1796077431980' }, msg] },
    ]);
    expect(flags['1168']).toEqual({ message: true, messages: ['you 20th edition'], hamper: false });
  });
});
