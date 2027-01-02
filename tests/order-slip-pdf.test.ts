import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { renderSlipPdf } from '@/lib/order-slip-pdf';
import { layoutSlip, MIN_ALLERGEN_PT, SLIP_H, type SlipLayout } from '@/lib/order-slip-layout';
import { SPREADS_NOTE, FRIDGE_NOTE, toppingCareNote, type SlipContent } from '@/lib/order-slip';

const item = (title: string, over = {}) => ({ kind: 'product' as const, title, quantity: 1, details: [], contains: ['Milk', 'Soy'], traces: [], ...over });
const slip = (over: Partial<SlipContent> = {}): SlipContent => ({ orderNumber: '#1112', items: [item('Dolce Ricco')], careNotes: [], staffWarnings: [], allergenNotes: [], ...over });
const save = (name: string, bytes: Uint8Array) => { if (process.env.SLIP_OUT) writeFileSync(`${process.env.SLIP_OUT}/${name}.pdf`, bytes); };

describe('PDF order slip', () => {
  it('is one 4×6 inch label for a normal order', async () => {
    const { bytes, unprintable } = await renderSlipPdf(slip({
      items: [
        item('Dolce Ricco', { contains: ['Egg', 'Milk', 'Soy'] }),
        item('Triple Chocolate for Whole Cake', { kind: 'topping', details: ['Milk and Dark chocolate'] }),
        item('PERSONALISED MESSAGE', { kind: 'message', message: 'Happy Birthday babu!' }),
        item('Dark Chocolate Spread 250g', { contains: ['Hazelnut'] }),
      ],
      careNotes: [toppingCareNote(['Milk', 'Dark'], 1, 0)!, SPREADS_NOTE],
    }));
    save('normal', bytes);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 288, height: 432 });
    expect(unprintable).toEqual([]);
  });

  const flavours = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `Praline number ${i + 1}`, quantity: 1 }));
  const words = (l: SlipLayout) => l.pages.flat().map((o) => (o.op === 'text' ? o.text : '')).join(' ').replace(/ +/g, ' ');
  const tops = (c: SlipContent) => words(layoutSlip(c));

  it('fits a big hamper on one label, in two columns, with every item and allergen', async () => {
    const big = slip({
      items: [
        item('Wicker Basket', { details: ['Large'], contains: [] }),
        item('Gift Box', { kind: 'gift_box', details: ['16 pieces'], pieces: flavours(9), boxTraceStatement: 'The whole gift box may contain traces of nuts.' }),
        ...Array.from({ length: 9 }, (_, i) => item(`Product ${i}`, { details: ['500g / Dark'] })),
      ],
      careNotes: [SPREADS_NOTE, FRIDGE_NOTE],
    });
    const l = layoutSlip(big);
    expect([l.pages.length, l.columns]).toEqual([1, 2]);
    expect(l.allergenPt).toBeGreaterThanOrEqual(MIN_ALLERGEN_PT);
    for (let i = 0; i < 9; i++) expect(words(l)).toContain(`1 × Product ${i}`);
    expect(words(l)).toContain('YOUR HAMPER Large wicker basket · Order #1112');
    expect(words(l)).not.toContain('1 × Wicker');
    const { bytes } = await renderSlipPdf(big);
    save('hamper', bytes);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it('uses a second label rather than print allergens too small to read', () => {
    const l = layoutSlip(slip({ items: Array.from({ length: 45 }, (_, i) => item(`Product ${i}`)) }));
    expect(l.pages.length).toBeGreaterThan(1);
    expect(l.allergenPt).toBeGreaterThanOrEqual(MIN_ALLERGEN_PT);
    expect(words(l)).toContain('1 × Product 44');
    for (const o of l.pages.flat()) if (o.op === 'text') expect(o.y).toBeLessThan(SLIP_H - 8);
  });

  it('names the slip after what is in it', () => {
    const box = (over = {}) => item('Gift Box', { kind: 'gift_box', details: ['4 pieces'], pieces: flavours(4), ...over });
    expect(tops(slip())).toContain('YOUR ORDER Order #1112');
    expect(tops(slip({ items: [box()] }))).toContain('YOUR GIFT BOX 4 pieces · Order #1112');
    expect(tops(slip({ items: [box({ quantity: 2 })] }))).toContain('YOUR GIFT BOXES 8 pieces');
    expect(tops(slip({ items: [box(), item('Cake')] }))).toContain('YOUR ORDER');
    expect(tops(slip({ items: [item('Wicker Basket', { quantity: 2, contains: [] }), item('Cake')] }))).toContain('2 × Wicker Basket');
    expect(tops(slip({ items: [box({ details: ['4 pieces', 'Red ribbon'] })] }))).toContain('Red ribbon');
  });

  it('prints a gift card beside a gift box in the same size as the flavours', () => {
    const l = layoutSlip(slip({ items: [
      item('Gift card with message', { contains: [], details: ['Message: Dear Maria\nThank you'] }),
      item('Gift Box', { kind: 'gift_box', details: ['4 pieces'], pieces: flavours(4) }),
    ] }));
    const size = (t: string) => l.pages[0].flatMap((o) => (o.op === 'text' && o.text.includes(t) ? [[o.size, o.face]] : []))[0];
    expect(size('Gift card')).toEqual(size('Praline number 1'));
    expect(words(l)).toContain('Message: Dear Maria Thank you');
  });

  it('prints accents and names the characters it cannot print', async () => {
    const { bytes, unprintable } = await renderSlipPdf(slip({
      items: [item('PERSONALISED MESSAGE', { kind: 'message', message: 'Joyeux anniversaire Zoé – café × 2 ❤️🎂\nSecond line' + 'x'.repeat(80) })],
    }));
    save('message', bytes);
    expect(unprintable).toEqual(['❤', '🎂']);
  });
});
