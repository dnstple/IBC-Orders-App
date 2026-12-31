/**
 * Lays the 4×6 inch order slip out: slip content in, drawing instructions out.
 * order-slip-pdf.ts (shop Mac) and order-slip-html.ts (browser) both draw
 * these, so a slip looks the same wherever it prints. Units are points from
 * the top left.
 *
 * It always aims for one label: text shrinks to fit, and a long order goes
 * into two columns. Allergens never go below MIN_ALLERGEN_PT. An order too
 * big even for that runs onto a second label rather than become unreadable.
 */
import fontkit from '@pdf-lib/fontkit';
import { FRIDGE_NOTE, type SlipContent, type SlipItem } from '@/lib/order-slip';
import { CABIN_400, CABIN_600, OSWALD_500 } from '@/lib/slip-fonts';
import { QR_EXPLORE, QR_FLAVOURS } from '@/lib/slip-qr';

export const SLIP_W = 288; // 4in
export const SLIP_H = 432; // 6in
export const MIN_ALLERGEN_PT = 5.5;

export type FaceName = 'oswald' | 'cabin' | 'bold';
export type SlipOp =
  | { op: 'text'; text: string; x: number; y: number; size: number; face: FaceName; spacing: number } // y = baseline
  | { op: 'rect'; x: number; y: number; w: number; h: number }
  | { op: 'logo'; x: number; y: number; side: number }
  | { op: 'qr'; x: number; y: number; side: number; rows: string[] };

export interface SlipLayout {
  pages: SlipOp[][];
  /** Characters the slip's fonts don't have (emoji and so on). */
  unprintable: string[];
  allergenPt: number;
  columns: 1 | 2;
}

const PAD_X = 14.4;
const PAD_TOP = 12.24;
const PAD_BOTTOM = 10.8;
const INNER = SLIP_W - PAD_X * 2;
const COL_GAP = 15;
const COL_W = (INNER - COL_GAP) / 2;
const RULE = 0.8;
const THIN = 0.5;
const BODY = 8; // text size at scale 1
const ALLERGEN = 0.86; // allergens, against the body text
const MAX_SCALE = 1.5;
const DOT = 72 / 203; // one dot of the label printer

interface Face { em: (s: string) => number; ascent: number; descent: number; chars: Set<number> }
const faces = {} as Record<FaceName, Face>;
function face(name: FaceName): Face {
  if (faces[name]) return faces[name];
  const src = { oswald: OSWALD_500, cabin: CABIN_400, bold: CABIN_600 }[name];
  const font = fontkit.create(Buffer.from(src.ttf, 'base64')) as unknown as {
    unitsPerEm: number; characterSet: number[]; layout: (s: string) => { glyphs: Array<{ advanceWidth: number }> };
  };
  const cache = new Map<string, number>();
  const chars = new Set(font.characterSet);
  const em = (s: string) => {
    let w = cache.get(s);
    if (w === undefined) {
      const known = [...s].filter((c) => chars.has(c.codePointAt(0)!)).join('');
      w = font.layout(known).glyphs.reduce((n, g) => n + g.advanceWidth, 0) / font.unitsPerEm + ([...s].length - [...known].length);
      if (cache.size > 5000) cache.clear();
      cache.set(s, w);
    }
    return w;
  };
  return (faces[name] = { em, ascent: src.ascent, descent: src.descent, chars });
}

interface Style { face: FaceName; size: number; line: number; spacing?: number }
type Run = { text: string; face: FaceName };
/** `parts` lets a block taller than a label be split over two. */
interface Block { height: number; tooWide?: boolean; parts?: Block[]; draw: (out: SlipOp[], x: number, top: number) => void }

const isBasket = (i: SlipItem) => /wicker basket/i.test(i.title);
const isCard = (i: SlipItem) => i.kind === 'message' || /gift (card|note)/i.test(i.title);
const isPieces = (d: string) => /^\d+ pieces?$/i.test(d.trim());

/** What the top of the slip says, and which items are left to list under it. */
export function slipHeading(c: SlipContent) {
  const baskets = c.items.filter(isBasket);
  const others = c.items.filter((i) => !isBasket(i));
  const hamper = baskets.length > 0 && others.length > 0;
  // One basket goes in the heading. Several stay in the list, so none gets missed.
  const basket = hamper && baskets.length === 1 && baskets[0].quantity === 1 && !baskets[0].contains.length && !baskets[0].traces.length ? baskets[0] : null;
  const items = basket ? others : c.items;
  const boxes = c.items.filter((i) => i.kind === 'gift_box');
  const gift = boxes.length > 0 && c.items.every((i) => i.kind === 'gift_box' || isCard(i));
  const count = boxes.reduce((n, b) => n + b.quantity, 0);
  const pieces = boxes.map((b) => b.quantity * (parseInt(b.details.find(isPieces) ?? '', 10) || 0));
  /** A gift box on its own: its flavours are the slip. */
  const solo = gift && count === 1 && boxes[0].pieces?.length ? boxes[0] : null;
  const sub = [
    basket ? `${basket.details.join(' ')} wicker basket`.trim() : '',
    gift && pieces.every(Boolean) ? `${pieces.reduce((a, b) => a + b, 0)} pieces` : '',
    `Order ${c.orderNumber}`,
  ].filter(Boolean).join(' · ');
  return { title: hamper ? 'YOUR HAMPER' : gift ? (count > 1 ? 'YOUR GIFT BOXES' : 'YOUR GIFT BOX') : 'YOUR ORDER', sub, items, solo };
}

/** `keepUnknown` leaves emoji in for a browser, which has other fonts to draw them with. */
export function layoutSlip(content: SlipContent, opts: { keepUnknown?: boolean } = {}): SlipLayout {
  const missing = new Set<string>();
  const clean = (text: string, f: FaceName) => {
    let out = '';
    for (const ch of text.normalize('NFC').replace(/[\t\u00a0\u202f]/g, ' ')) {
      if (face(f).chars.has(ch.codePointAt(0)!)) { out += ch; continue; }
      if (/[\u200b-\u200d\u2060\ufe00-\ufe0f\r]/.test(ch)) continue;
      missing.add(ch);
      if (opts.keepUnknown) out += ch;
    }
    return out;
  };
  const widthOf = (text: string, s: Style, f = s.face) => face(f).em(text) * s.size + (s.spacing ?? 0) * [...text].length;
  const text = (out: SlipOp[], t: string, x: number, top: number, s: Style, f = s.face) => {
    if (!t.trim()) return;
    const { ascent, descent } = face(f);
    out.push({ op: 'text', text: t, x, y: top + (s.line - (ascent + descent) * s.size) / 2 + ascent * s.size, size: s.size, face: f, spacing: s.spacing ?? 0 });
  };
  const centred = (out: SlipOp[], t: string, top: number, s: Style) => text(out, t, (SLIP_W - widthOf(t, s)) / 2, top, s);

  /** Greedy word wrap over mixed fonts. Words wider than the line are broken. */
  const wrap = (runs: Run[], s: Style, max: number): Run[][] => {
    const lines: Run[][] = [];
    let line: Run[] = [];
    let used = 0;
    const add = (t: string, f: FaceName) => {
      const last = line[line.length - 1];
      if (last?.face === f) last.text += t; else line.push({ text: t, face: f });
      used += widthOf(t, s, f);
    };
    const newLine = () => { lines.push(line); line = []; used = 0; };
    for (const run of runs) {
      for (const word of clean(run.text, run.face).split(/( +)/).filter(Boolean)) {
        if (/^ +$/.test(word)) { if (line.length) add(word, run.face); continue; }
        const w = widthOf(word, s, run.face);
        if (used + w > max && line.length) newLine();
        if (w <= max) { add(word, run.face); continue; }
        let part = '';
        for (const ch of word) {
          if (part && widthOf(part + ch, s, run.face) > max) { add(part, run.face); newLine(); part = ''; }
          part += ch;
        }
        add(part, run.face);
      }
    }
    if (line.length || lines.length === 0) lines.push(line);
    return lines;
  };
  const paragraph = (runs: Run[], s: Style, max: number, before = 0, after = 0): Block => {
    const lines = wrap(runs, s, max);
    return {
      height: before + lines.length * s.line + after,
      draw: (out, x0, top) => lines.forEach((l, i) => {
        let x = x0;
        for (const r of l) { text(out, r.text, x, top + before + i * s.line, s, r.face); x += widthOf(r.text, s, r.face); }
      }),
    };
  };
  const stack = (parts: Block[], before = 0, after = 0): Block => ({
    height: before + parts.reduce((n, b) => n + b.height, 0) + after,
    tooWide: parts.some((b) => b.tooWide),
    parts,
    draw: (out, x, top) => { let y = top + before; for (const b of parts) { b.draw(out, x, y); y += b.height; } },
  });
  const rule = (w: number, thick: number, before = 0, after = 0): Block => ({
    height: before + thick + after,
    draw: (out, x, top) => { out.push({ op: 'rect', x, y: top + before, w, h: thick }); },
  });

  const { title, sub, items, solo } = slipHeading(content);
  const styles = (b: number) => ({
    title: (k: number): Style => ({ face: 'oswald', size: b * k, line: b * k * 1.18 }),
    body: { face: 'cabin', size: b, line: b * 1.25 } as Style,
    flavour: { face: 'cabin', size: b * 1.12, line: b * 1.12 * 1.25 } as Style,
    small: { face: 'cabin', size: b * ALLERGEN, line: b * ALLERGEN * 1.25 } as Style,
  });

  const flavours = (item: SlipItem, s: Style, w: number, cols: 1 | 2, pad: number): Block[] => {
    const list = [...(item.pieces ?? [])].sort((a, b) => b.quantity - a.quantity)
      .map((p): Run[] => [{ text: String(p.quantity), face: 'bold' }, { text: ` × ${p.title}`, face: 'cabin' }]);
    if (cols === 1) return list.map((runs) => paragraph(runs, s, w, pad, pad));
    const lineWidth = (runs: Run[]) => runs.reduce((n, r) => n + widthOf(clean(r.text, r.face), s, r.face), 0);
    const rows = Math.ceil(list.length / 2);
    const left = Math.max(0, ...list.slice(0, rows).map(lineWidth));
    const x2 = Math.max((w + PAD_X) / 2, left + PAD_X * 0.75);
    const tooWide = list.slice(rows).some((r) => x2 + lineWidth(r) > w) || left > w;
    return Array.from({ length: rows }, (_, i): Block => ({
      height: s.line + pad * 2,
      tooWide,
      draw: (out, x, top) => [list[i], list[i + rows]].forEach((runs, c) => {
        if (runs) paragraph(runs, s, Infinity).draw(out, x + c * x2, top + pad);
      }),
    }));
  };
  const allergens = (item: SlipItem, b: number, w: number): Block[] => {
    const s = styles(b).small;
    const gap = b * 0.05;
    const list = (label: string, xs: string[]) => (xs.length
      ? [paragraph([{ text: `${label} `, face: 'bold' }, { text: xs.join(', '), face: 'cabin' }], s, w, gap)] : []);
    return [
      ...list('Contains:', item.contains), ...list('May contain traces of:', item.traces),
      ...(item.boxTraceStatement ? [paragraph([{ text: item.boxTraceStatement, face: 'cabin' }], s, w, gap)] : []),
    ];
  };
  /** Options, then anything the customer wrote, keeping their line breaks. */
  const details = (item: SlipItem, s: Style, w: number, skip: (d: string) => boolean = () => false): Block[] => {
    const all = item.details.filter((d) => d.trim() && !skip(d));
    const short = all.filter((d) => !/[\r\n]/.test(d));
    const long = all.filter((d) => /[\r\n]/.test(d));
    const lines = [...(short.length ? [short.join(' · ')] : []), ...long.flatMap((d) => d.split(/\r?\n/))];
    return [
      ...lines.filter((l) => l.trim()).map((l) => paragraph([{ text: l, face: 'cabin' }], s, w)),
      ...(item.message ? `“${item.message}”`.split(/\r?\n/).map((l) => paragraph([{ text: l, face: 'bold' }], s, w)) : []),
    ];
  };
  const itemBlock = (item: SlipItem, b: number, w: number, cols: 1 | 2, pad: number, titleSize: number): Block => {
    const st = styles(b);
    // Beside a gift box's flavours, a card is one more line in the same size, not a headline.
    const head = solo
      ? paragraph([{ text: String(item.quantity), face: 'bold' }, { text: ` × ${item.title}`, face: 'cabin' }], st.flavour, w)
      : paragraph([{ text: `${item.quantity} × ${item.title}`, face: 'oswald' }], st.title(titleSize), w);
    return stack([head, ...details(item, st.body, w), ...flavours(item, st.body, w, cols, b * 0.07), ...allergens(item, b, w)], b * pad, b * pad);
  };
  const care = (b: number): Block[] => {
    if (!content.careNotes.length) return [];
    const s: Style = { face: 'cabin', size: b * 0.9, line: b * 0.9 * 1.25 };
    return [stack([
      rule(INNER, RULE, 0, b * 0.36),
      paragraph([{ text: 'CARE INSTRUCTIONS', face: 'oswald' }], { ...s, face: 'oswald', spacing: s.size * 0.08 }, INNER),
      ...content.careNotes.map((n) => paragraph([{ text: n, face: 'cabin' }], s, INNER, b * 0.135)),
    ])];
  };

  const single = (b: number, cols: 1 | 2 = 2): Block[] => {
    const st = styles(b);
    const out: Block[] = [];
    let rest = items;
    if (solo) {
      rest = items.filter((i) => i !== solo);
      out.push(stack([...flavours(solo, st.flavour, INNER, cols, b * 0.13)], b * 0.5, b * 0.5), rule(INNER, RULE, 0, b * 0.35),
        stack([...details(solo, st.body, INNER, isPieces), ...allergens(solo, b, INNER)], 0, b * 0.4));
    }
    rest.forEach((item, i) => out.push(stack([
      ...(i > 0 ? [rule(INNER, THIN)] : solo ? [rule(INNER, RULE)] : []),
      itemBlock(item, b, INNER, cols, 0.42, 1.3),
    ])));
    return [...out, ...care(b)];
  };
  const double = (b: number): Block[] => {
    // Tallest first into the shorter column, then back to the order's own sequence.
    const blocks = items.map((item) => itemBlock(item, b, COL_W, 1, 0.32, 1.2));
    const total = [0, 0];
    const col: number[] = [];
    for (const i of blocks.map((_, k) => k).sort((x, y) => blocks[y].height - blocks[x].height)) {
      const c = total[0] <= total[1] ? 0 : 1;
      total[c] += blocks[i].height;
      col[i] = c;
    }
    const columns = [0, 1].map((c) => {
      const mine = blocks.filter((_, i) => (col[i] === col[0] ? 0 : 1) === c);
      return stack(mine.flatMap((m, i) => (i > 0 ? [rule(COL_W, THIN), m] : [m])));
    });
    const height = Math.max(...columns.map((c) => c.height));
    return [{
      height,
      tooWide: columns.some((c) => c.tooWide),
      draw: (out, x, top) => {
        columns.forEach((c, i) => c.draw(out, x + i * (COL_W + COL_GAP), top));
        out.push({ op: 'rect', x: x + INNER / 2 - THIN / 2, y: top, w: THIN, h: height });
      },
    }, ...care(b)];
  };

  // ── The top and bottom of the label ──────────────────────────────────
  const frame = (tight: boolean) => {
    const logo = tight ? 32.4 : 43.2;
    const h1: Style = { face: 'oswald', size: tight ? 15 : 18, line: (tight ? 15 : 18) * 1.1, spacing: tight ? 0.9 : 1.08 };
    const order: Style = { face: 'cabin', size: 9, line: 11.25 };
    const headH = logo + (tight ? 2.2 : 4.3) + h1.line + 1.4 + order.line + (tight ? 3.6 : 5.8) + RULE;
    const head = (out: SlipOp[]) => {
      let y = PAD_TOP;
      out.push({ op: 'logo', x: (SLIP_W - logo) / 2, y, side: logo });
      y += logo + (tight ? 2.2 : 4.3);
      centred(out, title, y, h1);
      y += h1.line + 1.4;
      centred(out, clean(sub, 'cabin'), y, order);
      out.push({ op: 'rect', x: PAD_X, y: PAD_TOP + headH - RULE, w: INNER, h: RULE });
    };
    const sweets = content.careNotes.includes(FRIDGE_NOTE);
    const rows = sweets ? QR_FLAVOURS : QR_EXPLORE;
    const qr = rows.length * (tight ? 4 : 5) * DOT; // whole printer dots, so the code prints crisp
    const footH = RULE + (tight ? 4.3 : 5.8) + qr;
    const foot = (out: SlipOp[]) => {
      const top = SLIP_H - PAD_BOTTOM - footH;
      out.push({ op: 'rect', x: PAD_X, y: top, w: INNER, h: RULE }, { op: 'qr', x: PAD_X, y: SLIP_H - PAD_BOTTOM - qr, side: qr, rows });
      const big: Style = { face: 'oswald', size: 13, line: 15.6 };
      const small: Style = { face: 'cabin', size: 8, line: 10 };
      const x = PAD_X + qr + 8.6;
      const y = SLIP_H - PAD_BOTTOM - qr / 2 - 18.8;
      text(out, sweets ? 'Meet your pralines and truffles' : 'See more from our chocolatiers', x, y, big);
      text(out, sweets ? 'Scan to see every flavour.' : 'Scan to explore our chocolates and cakes.', x, y + 16.6, small);
      const thanks = 'Thank you for your order. ';
      text(out, thanks, x, y + 27.6, small);
      text(out, 'italianbearchocolate.com', x + widthOf(thanks, small), y + 27.6, small, 'bold');
    };
    const start = PAD_TOP + headH;
    return { head, foot, start, room: SLIP_H - PAD_BOTTOM - footH - (tight ? 2.9 : 5) - start, footTop: SLIP_H - PAD_BOTTOM - footH };
  };

  const heightOf = (bs: Block[]) => bs.reduce((n, b) => n + b.height, 0);
  const fits = (bs: Block[], room: number) => heightOf(bs) <= room && !bs.some((b) => b.tooWide);
  const smallest = MIN_ALLERGEN_PT / (BODY * ALLERGEN);
  /** The largest scale that fits, or 0. */
  const best = (make: (b: number) => Block[], room: number) => {
    if (!fits(make(BODY * smallest), room)) return 0;
    let lo = smallest;
    let hi = MAX_SCALE;
    if (fits(make(BODY * hi), room)) return hi;
    for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (fits(make(BODY * mid), room)) lo = mid; else hi = mid; }
    return lo;
  };

  const roomy = frame(false);
  const tight = frame(true);
  const s1 = best(single, roomy.room);
  const s2 = s1 < 0.95 && !solo && items.length > 1 ? best(double, tight.room) : 0;
  const two = s2 > s1 + 0.03;
  const scale = two ? s2 : s1;
  const done = (pages: SlipOp[][], s: number, columns: 1 | 2): SlipLayout => ({ pages, unprintable: [...missing], allergenPt: BODY * ALLERGEN * s, columns });

  if (scale > 0) {
    const f = two ? tight : roomy;
    const out: SlipOp[] = [];
    f.head(out);
    let y = f.start;
    for (const b of (two ? double : single)(BODY * scale)) { b.draw(out, PAD_X, y); y += b.height; }
    f.foot(out);
    return done([out], scale, two ? 2 : 1);
  }

  // Too much for one label at a readable size: carry on over more of them.
  const pages: SlipOp[][] = [[]];
  tight.head(pages[0]);
  let y = tight.start;
  const place = (b: Block) => {
    if (b.parts && b.height > SLIP_H - PAD_TOP - PAD_BOTTOM) { b.parts.forEach(place); return; }
    if (y + b.height > SLIP_H - PAD_BOTTOM) { pages.push([]); y = PAD_TOP; }
    b.draw(pages[pages.length - 1], PAD_X, y);
    y += b.height;
  };
  single(BODY, 1).forEach(place);
  if (y + 5 > tight.footTop) pages.push([]);
  tight.foot(pages[pages.length - 1]);
  return done(pages, 1, 1);
}
