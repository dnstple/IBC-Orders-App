import { describe, expect, it } from 'vitest';
import { checkProduct, checkProducts, type CheckProduct } from '@/lib/allergen-checks';

type O = [string, string[] | null, (string[] | null)?];
const p = (title: string, contains: string[] | null, options: O[], traces: string[] | null = null): CheckProduct =>
  ({ id: '1', title, contains, traces, options: options.map(([t, c, tr]) => ({ title: t, contains: c, traces: tr ?? null })) });

describe('allergen checks, on the shop\'s real lists (2 Jan 2027)', () => {
  it('leaves matching lists alone, whatever the spelling, and a named nut counts as nuts', () => {
    for (const x of [
      p('Chocolate Cake', ['Gluten', 'Milk', 'Eggs', 'Soya'], [['Default Title', ['Wheat', 'Egg', 'Milk', 'Soy']]]),
      p('Pistachio Cake', ['Gluten', 'Eggs', 'Milk', 'Nuts', 'Soya'], [['Default Title', ['Wheat', 'Egg', 'Milk', 'Pistachio', 'Soy']]]),
      p('Caprese Cake', ['Milk', 'Eggs', 'Almonds', 'Soya'], [['Default Title', ['Egg', 'Milk', 'Almond', 'Soy']]]),
      p('Prosecco', ['Sulphites'], [['Default Title', null]]),
      p('Gift Box', null, [['4 pieces', null]]),
    ]) expect([x.title, checkProduct(x)]).toEqual([x.title, null]);
  });
  it('dark chocolate without milk is probably right', () => {
    const c = checkProduct(p('Chocolate Callets', ['Milk', 'Soya'], [['Milk / 1 kg', ['Milk', 'Soy']], ['Dark / 1 kg', ['Soy']]]));
    expect(c).toMatchObject({ kind: 'option', notes: ['Milk: not shown for Dark / 1 kg.'] });
  });
  it('an allergen no option mentions comes first', () => {
    expect(checkProduct(p('Carrot & Walnut Cake', ['Gluten', 'Eggs', 'Milk', 'Nuts', 'Soya'], [['Default Title', ['Wheat', 'Egg', 'Milk', 'Walnut']]])))
      .toMatchObject({ kind: 'untold', notes: ['Soya: on the product\'s main list, but the website and slip don\'t show it.'] });
    expect(checkProduct(p('Truffle Dark', ['Soya'], [['Default Title', ['Soy'], ['Nuts']]], ['Milk', 'Nuts'])))
      .toMatchObject({ kind: 'untold', notes: ['Milk ("may contain"): on the product\'s main list, but the website and slip don\'t show it.'] });
  });
  it('an option that inherits the product\'s list counts as having it', () => {
    expect(checkProduct(p('Dragees', ['Milk', 'Soya', 'Nuts'], [['Dark', ['Soy', 'Hazelnut']], ['Mixed', null]]))).toMatchObject({ kind: 'option', notes: ['Milk: not shown for Dark.'] });
  });
  it('spots a main list that is short, and a product with none', () => {
    expect(checkProduct(p('Chocolate Brownie', ['Wheat', 'Eggs', 'Walnut', 'Soya'], [['Default Title', ['Wheat', 'Egg', 'Milk', 'Walnut', 'Soy']]]))?.kind).toBe('product');
    expect(checkProduct(p('Home Coffee Bags', null, [['1kg', null]]))?.kind).toBe('none');
  });
  it('stays away once marked right, until the lists change', () => {
    const before = p('Callets', ['Milk', 'Soya'], [['Milk', ['Milk', 'Soy']], ['Dark', ['Soy']]]);
    const [c] = checkProducts([before], {});
    expect(c.reviewed).toBe(false);
    expect(checkProducts([before], { 1: c.fingerprint })[0].reviewed).toBe(true);
    expect(checkProducts([{ ...before, contains: ['Milk', 'Soya', 'Nuts'] }], { 1: c.fingerprint })[0].reviewed).toBe(false);
  });
});
