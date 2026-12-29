import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { renderSlipPdf } from '@/lib/order-slip-pdf';
import { SPREADS_NOTE, FRIDGE_NOTE, toppingCareNote, type SlipContent } from '@/lib/order-slip';

const item = (title: string, over = {}) => ({ kind: 'product' as const, title, quantity: 1, details: [], contains: ['Milk', 'Soy'], traces: [], ...over });
const slip = (over: Partial<SlipContent> = {}): SlipContent => ({ orderNumber: '#1112', items: [item('Dolce Ricco')], careNotes: [], staffWarnings: [], ...over });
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

  it('runs a long order onto more labels', async () => {
    const { bytes } = await renderSlipPdf(slip({
      items: [
        item('Gift Box', { kind: 'gift_box', pieces: Array.from({ length: 12 }, (_, i) => ({ title: `Praline number ${i + 1}`, quantity: 2 })), boxTraceStatement: 'The whole gift box may contain traces of nuts, peanut and sesame.' }),
        ...Array.from({ length: 9 }, (_, i) => item(`A product with quite a long name that has to wrap ${i}`, { details: ['500g / Dark'], traces: ['Nuts', 'Peanut'] })),
      ],
      careNotes: [SPREADS_NOTE, FRIDGE_NOTE],
    }));
    save('long', bytes);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  });

  it('splits a gift box too long for one label, keeping its allergens', async () => {
    const { bytes } = await renderSlipPdf(slip({
      items: [item('Gift Box', { kind: 'gift_box', pieces: Array.from({ length: 50 }, (_, i) => ({ title: `Praline ${i + 1}`, quantity: 1 })), contains: ['Hazelnut'] })],
    }));
    save('huge', bytes);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  });

  it('prints accents and names the characters it cannot print', async () => {
    const { bytes, unprintable } = await renderSlipPdf(slip({
      items: [item('PERSONALISED MESSAGE', { kind: 'message', message: 'Joyeux anniversaire Zoé – café × 2 ❤️🎂\nSecond line' + 'x'.repeat(80) })],
    }));
    save('message', bytes);
    expect(unprintable).toEqual(['❤', '🎂']);
  });
});
