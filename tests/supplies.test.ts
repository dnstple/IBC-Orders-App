import { describe, it, expect } from 'vitest';
import { parseSupplyRequest, supplyText } from '@/lib/supplies';
import { boxBadge } from '@/lib/packages';

describe('supply requests', () => {
  it('takes paper and tape with or without a note', () => {
    expect(parseSupplyRequest({ kind: 'tape' })).toEqual({ kind: 'tape', detail: null });
    expect(parseSupplyRequest({ kind: 'paper', note: '  one   roll left ' })).toEqual({ kind: 'paper', detail: 'one roll left' });
  });
  it('needs a size and a type for a box, and words for a custom request', () => {
    expect(parseSupplyRequest({ kind: 'box', type: 'Cake box' })).toHaveProperty('error');
    expect(parseSupplyRequest({ kind: 'box', size: 'A Small box' })).toHaveProperty('error');
    expect(parseSupplyRequest({ kind: 'box', size: 'A Small box', type: 'Cake box' })).toEqual({ kind: 'box', detail: 'Cake box · A Small box' });
    expect(parseSupplyRequest({ kind: 'custom', note: ' ' })).toHaveProperty('error');
    expect(parseSupplyRequest({ kind: 'nope' })).toHaveProperty('error');
    expect(parseSupplyRequest(null)).toHaveProperty('error');
  });
  it('reads back in plain words', () => {
    expect(supplyText({ kind: 'custom', detail: 'Ribbon' })).toBe('Ribbon');
    expect(supplyText({ kind: 'box', detail: 'Cake box · 30 cm' })).toBe('New box: Cake box · 30 cm');
  });
  it('gives each box its own letter and colour', () => {
    const five = [0, 1, 2, 3, 4].map(boxBadge);
    expect(five.map((b) => b.letter).join('')).toBe('ABCDE');
    expect(new Set(five.map((b) => b.colour)).size).toBe(5);
  });
});
