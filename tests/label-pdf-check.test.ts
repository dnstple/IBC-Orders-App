import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { labelPdfProblem } from '@/lib/label-pdf-check';
import { buildDemoLabelPdf } from '@/lib/shipping-label';

const pdf = async (...sizes: [number, number][]) => {
  const doc = await PDFDocument.create();
  sizes.forEach((s) => doc.addPage(s));
  return doc.save();
};

describe('labels sent to the shop printer', () => {
  it('accepts label-sized pages, either way round, and the practice label', async () => {
    for (const s of [[288, 432], [432, 288], [283.5, 425.2], [297.6, 419.5]] as [number, number][]) {
      expect(await labelPdfProblem(await pdf(s))).toBeNull();
    }
    expect(await labelPdfProblem(buildDemoLabelPdf(['DEMO LABEL']))).toBeNull();
  });

  it('refuses an A4 sheet, extra pages and a broken file', async () => {
    expect(await labelPdfProblem(await pdf([595, 842]))).toContain('210 × 297 mm');
    expect(await labelPdfProblem(await pdf([288, 432], [288, 432], [288, 432]))).toContain('3 pages');
    expect(await labelPdfProblem(new TextEncoder().encode('<html>expired</html>'))).toBeTruthy();
  });
});
