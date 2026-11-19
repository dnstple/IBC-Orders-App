import { describe, it, expect } from 'vitest';
import { sanitizePackages, packageLabel } from '@/lib/packages';

describe('sanitizePackages', () => {
  it('reads the stored { packages } shape and typed strings', () => {
    expect(sanitizePackages({ packages: [{ name: ' Small gift box ', lengthCm: '20', widthCm: '15.04', heightCm: 6 }] }))
      .toEqual([{ name: 'Small gift box', lengthCm: 20, widthCm: 15, heightCm: 6 }]);
  });

  it('skips rows with no name or an impossible size', () => {
    expect(sanitizePackages([
      { name: '', lengthCm: 10, widthCm: 10, heightCm: 10 },
      { name: 'Too big', lengthCm: 250, widthCm: 10, heightCm: 10 },
      { name: 'Missing height', lengthCm: 10, widthCm: 10 },
      { name: 'OK', lengthCm: 10, widthCm: 10, heightCm: 10 },
    ]).map((p) => p.name)).toEqual(['OK']);
  });

  it('treats anything unexpected as no packages', () => {
    expect(sanitizePackages(null)).toEqual([]);
    expect(sanitizePackages('boxes')).toEqual([]);
  });
});

it('labels a box with its name and size in cm', () => {
  expect(packageLabel({ name: 'Cake box', lengthCm: 30, widthCm: 30, heightCm: 12.5 })).toBe('Cake box — 30 × 30 × 12.5 cm');
});
