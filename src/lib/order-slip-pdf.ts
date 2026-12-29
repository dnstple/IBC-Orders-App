/**
 * The same 4×6 inch packing slip as order-slip-html.ts, drawn as a PDF so the
 * shop Mac can print it without a browser. Sizes and spacing follow that
 * file's CSS: change one, change the other. Pure: content in, bytes out.
 */
import { PDFDocument, PDFFont, PDFPage, rgb, setCharacterSpacing, setCharacterSqueeze } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { SlipContent, SlipItem } from '@/lib/order-slip';
import { CABIN_400, CABIN_600, OSWALD_500 } from '@/lib/slip-fonts';

const W = 288; // 4in
const H = 432; // 6in
const PAD_X = 15.84;
const PAD_TOP = 14.4;
const PAD_BOTTOM = 11.52;
const INNER = W - PAD_X * 2;
const RULE = 0.6;
const BLACK = rgb(0, 0, 0);
const WHITE = rgb(1, 1, 1);

interface Face { font: PDFFont; ascent: number; descent: number; chars: Set<number> }
interface Style { face: Face; size: number; line: number; spacing?: number }
type Run = { text: string; face: Face };
/** Kept on one label. `parts` lets one that is taller than a whole label split instead of running off it. */
interface Block { height: number; draw: (page: PDFPage, top: number) => void; parts?: Block[] }

export interface SlipPdf {
  bytes: Uint8Array;
  /** Characters the slip's fonts can't print (emoji and so on), left out of the PDF. */
  unprintable: string[];
}

export async function renderSlipPdf(content: SlipContent): Promise<SlipPdf> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`Order slip ${content.orderNumber}`);
  const load = async (f: { ttf: string; ascent: number; descent: number }): Promise<Face> => {
    const font = await doc.embedFont(Buffer.from(f.ttf, 'base64'), { subset: true });
    return { font, ascent: f.ascent, descent: f.descent, chars: new Set(font.getCharacterSet()) };
  };
  const oswald = await load(OSWALD_500);
  const cabin = await load(CABIN_400);
  const bold = await load(CABIN_600);

  const missing = new Set<string>();
  const clean = (text: string, face: Face) => {
    let out = '';
    for (const ch of text.normalize('NFC').replace(/[\t\u00a0\u202f]/g, ' ')) {
      const code = ch.codePointAt(0)!;
      if (face.chars.has(code)) out += ch;
      else if (!/[\u200b-\u200d\u2060\ufe00-\ufe0f\r]/.test(ch)) missing.add(ch);
    }
    return out;
  };

  const widthOf = (text: string, s: Style, face = s.face) =>
    face.font.widthOfTextAtSize(text, s.size) + (s.spacing ?? 0) * [...text].length;

  /** Top of a CSS line box → the text baseline in PDF coordinates. */
  const baseline = (top: number, s: Style) =>
    H - (top + (s.line - (s.face.ascent + s.face.descent) * s.size) / 2 + s.face.ascent * s.size);

  const drawText = (page: PDFPage, text: string, x: number, top: number, s: Style, face = s.face, color = BLACK) => {
    if (!text) return;
    page.pushOperators(setCharacterSpacing(s.spacing ?? 0));
    page.drawText(text, { x, y: baseline(top, s), size: s.size, font: face.font, color });
    page.pushOperators(setCharacterSpacing(0));
  };
  const drawCentred = (page: PDFPage, text: string, top: number, s: Style) =>
    drawText(page, text, (W - widthOf(text, s)) / 2, top, s);
  const rule = (page: PDFPage, top: number) =>
    page.drawRectangle({ x: PAD_X, y: H - top - RULE, width: INNER, height: RULE, color: BLACK });

  /** Greedy word wrap over mixed fonts. Words wider than the line are broken. */
  const wrap = (runs: Run[], s: Style, max: number): Run[][] => {
    const lines: Run[][] = [];
    let line: Run[] = [];
    let used = 0;
    const newLine = () => { lines.push(line); line = []; used = 0; };
    for (const run of runs) {
      for (const word of clean(run.text, run.face).split(/( +)/).filter(Boolean)) {
        const w = widthOf(word, s, run.face);
        if (/^ +$/.test(word)) {
          if (line.length) { line.push({ text: word, face: run.face }); used += w; }
          continue;
        }
        if (used + w > max && line.length) newLine();
        if (w <= max) { line.push({ text: word, face: run.face }); used += w; continue; }
        let part = '';
        for (const ch of word) {
          if (part && widthOf(part + ch, s, run.face) > max) {
            line.push({ text: part, face: run.face });
            newLine();
            part = '';
          }
          part += ch;
        }
        line.push({ text: part, face: run.face });
        used = widthOf(part, s, run.face);
      }
    }
    if (line.length || lines.length === 0) lines.push(line);
    return lines;
  };

  const paragraph = (runs: Run[], s: Style, marginTop = 0, max = INNER): Block => {
    const lines = wrap(runs, s, max);
    return {
      height: marginTop + lines.length * s.line,
      draw: (page, top) => lines.forEach((l, i) => {
        let x = PAD_X;
        for (const r of l) {
          drawText(page, r.text, x, top + marginTop + i * s.line, s, r.face);
          x += widthOf(r.text, s, r.face);
        }
      }),
    };
  };

  const stack = (blocks: Block[], padTop = 0, padBottom = 0): Block => ({
    height: padTop + blocks.reduce((n, b) => n + b.height, 0) + padBottom,
    parts: blocks,
    draw: (page, top) => {
      let y = top + padTop;
      for (const b of blocks) { b.draw(page, y); y += b.height; }
    },
  });

  const title: Style = { face: oswald, size: 11.5, line: 11.5 * 1.15, spacing: 0.23 };
  const qty: Style = { face: cabin, size: 7, line: 7 * 1.3 };
  const detail: Style = { face: cabin, size: 8, line: 8 * 1.3 };
  const piece: Style = { face: cabin, size: 8, line: 8 * 1.35 };
  const allergen: Style = { face: cabin, size: 7, line: 7 * 1.3 };
  const messageStyle: Style = { face: bold, size: 10, line: 13 };

  /** Text on the left with "Qty n" on the right, sharing the first baseline. */
  const withQty = (text: string, s: Style, quantity: number): Block => {
    const label = `Qty ${quantity}`;
    const qtyWidth = widthOf(label, qty);
    const body = paragraph([{ text, face: s.face }], s, 0, INNER - qtyWidth - 7.2);
    return {
      height: body.height,
      draw: (page, top) => {
        body.draw(page, top);
        page.drawText(label, { x: W - PAD_X - qtyWidth, y: baseline(top, s), size: qty.size, font: cabin.font, color: BLACK });
      },
    };
  };

  const itemBlock = (item: SlipItem): Block => {
    const blocks: Block[] = [withQty(item.title, title, item.quantity)];
    for (const d of item.details) blocks.push(paragraph([{ text: d, face: cabin }], detail, 1));
    if (item.kind === 'message') {
      (item.message ?? '').split(/\r?\n/).forEach((l, i) =>
        blocks.push(paragraph([{ text: l, face: bold }], messageStyle, i === 0 ? 2 : 0)));
    }
    for (const p of item.pieces ?? []) blocks.push(withQty(p.title, piece, p.quantity));
    const statement = (label: string, list: string[]) => list.length &&
      blocks.push(paragraph([{ text: `${label} `, face: bold }, { text: list.join(', '), face: cabin }], allergen, 2));
    statement('Contains:', item.contains);
    statement('May contain traces of:', item.traces);
    if (item.boxTraceStatement) blocks.push(paragraph([{ text: item.boxTraceStatement, face: cabin }], allergen, 2));
    return stack(blocks, 5.04, 5.04);
  };

  const drawLogo = (page: PDFPage, top: number) => {
    const side = 64.8; // 0.9in
    const k = side / 220;
    const left = (W - side) / 2;
    const rect = (x: number, y: number, w: number, h: number, color = BLACK) =>
      page.drawRectangle({ x: left + x * k, y: H - top - (y + h) * k, width: w * k, height: h * k, color });
    const word = (text: string, base: number, size: number, width: number, color = BLACK) => {
      const natural = oswald.font.widthOfTextAtSize(text, size);
      page.pushOperators(setCharacterSqueeze((width / natural) * 100));
      page.drawText(text, { x: left + (110 - width / 2) * k, y: H - top - base * k, size: size * k, font: oswald.font, color });
      page.pushOperators(setCharacterSqueeze(100));
    };
    rect(0, 0, 220, 220);
    rect(3, 3, 214, 214, WHITE);
    word('ITALIAN', 61, 50, 104);
    rect(9, 74, 202, 68);
    rect(9, 104.5, 12, 5.5, WHITE);
    rect(199, 104.5, 12, 5.5, WHITE);
    word('BEAR', 128.5, 45, 68, WHITE);
    rect(9, 144.5, 202, 66.5);
    word('CHOCOLATE', 198.5, 46, 152, WHITE);
  };

  // ── Lay the label out ────────────────────────────────────────────────
  let page = doc.addPage([W, H]);
  let y = PAD_TOP;
  drawLogo(page, y);
  y += 64.8 + 7.2;
  const h1: Style = { face: oswald, size: 12, line: 15.6, spacing: 1.68 };
  drawCentred(page, 'YOUR ORDER', y, h1);
  y += h1.line + 1;
  const orderNo: Style = { face: cabin, size: 7.5, line: 9.75 };
  drawCentred(page, clean(`Order ${content.orderNumber}`, cabin), y, orderNo);
  y += orderNo.line + 5.76;
  rule(page, y);
  y += RULE;

  const place = (block: Block, ruled: boolean) => {
    if (block.parts && block.height + RULE > H - PAD_TOP - PAD_BOTTOM) {
      block.parts.forEach((part, i) => place(part, ruled && i === 0));
      y += 5.04;
      return;
    }
    const need = block.height + (ruled ? RULE : 0);
    if (y + need > H - PAD_BOTTOM && y > PAD_TOP) {
      page = doc.addPage([W, H]);
      y = PAD_TOP;
    }
    if (ruled) { rule(page, y); y += RULE; }
    block.draw(page, y);
    y += block.height;
  };

  content.items.forEach((item, i) => place(itemBlock(item), i > 0));

  if (content.careNotes.length) {
    const h3: Style = { face: oswald, size: 8.5, line: 11.05, spacing: 0.85 };
    const care: Style = { face: cabin, size: 7.5, line: 9.75 };
    place(stack([
      paragraph([{ text: 'CARE INSTRUCTIONS', face: oswald }], h3),
      ...content.careNotes.map((n) => paragraph([{ text: n, face: cabin }], care, 2)),
    ], 5.04), true);
  }

  // Footer sits at the bottom of the last label.
  const thanks: Style = { face: cabin, size: 9, line: 11.7 };
  const site: Style = { face: oswald, size: 8, line: 10.4, spacing: 0.64 };
  const footer = RULE + 5.76 + thanks.line + 2 + site.line;
  if (y + 8.64 + footer > H - PAD_BOTTOM) page = doc.addPage([W, H]);
  const top = H - PAD_BOTTOM - footer;
  rule(page, top);
  drawCentred(page, 'Thank you for your order.', top + RULE + 5.76, thanks);
  drawCentred(page, 'italianbearchocolate.com', top + RULE + 5.76 + thanks.line + 2, site);

  return { bytes: await doc.save(), unprintable: [...missing] };
}
