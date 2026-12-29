import { PDFDocument } from 'pdf-lib';

/**
 * Postage has to print at full size or Royal Mail can't scan it, and nobody
 * sees a preview at the shop. So only send pages that are already the size
 * of a label (4x6in, 100x150mm or A6, either way round), never an A4 sheet
 * that would be shrunk to fit. Returns what's wrong, or null.
 */
export async function labelPdfProblem(bytes: Uint8Array): Promise<string | null> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    return 'The label file couldn\'t be read.';
  }
  const pages = doc.getPages();
  if (pages.length === 0 || pages.length > 2) return `The label file has ${pages.length} pages.`;
  for (const page of pages) {
    const { width, height } = page.getCropBox();
    const [short, long] = [Math.min(width, height), Math.max(width, height)];
    if (short < 270 || short > 305 || long < 410 || long > 445) {
      const mm = (pt: number) => Math.round(pt / 72 * 25.4);
      return `The label is ${mm(width)} × ${mm(height)} mm, which won't fit the label printer.`;
    }
  }
  return null;
}
