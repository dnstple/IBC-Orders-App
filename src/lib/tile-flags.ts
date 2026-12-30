/**
 * Flags shown on an order tile on the board (Dec 2026), so staff can see at a
 * glance that an order needs extra care before they open it:
 *
 *   message  the order has a personalised message (piped on a cake). The theme
 *            writes it as a `Personalised message` property on the cake AND on
 *            its own child line ("Personalised Message", SKU CAK-PER, £10), so
 *            the same text usually appears twice; it is shown once.
 *   hamper   the order needs a wicker basket. The hamper builder (theme
 *            assets/ibc-bundle.js) also sells its picks in a "Standard box":
 *            same header line and `_Bundle Group`, but no Wicker Basket line.
 *            Those go in normal boxes, so staff see an ordinary order (Daniel,
 *            30 Dec 2026). A basket included at £0 still counts: it has to be
 *            packed. A title saying hamper covers one added without the builder.
 */
export interface TileFlags {
  message: boolean;
  /** The distinct message texts, for the person piping them. */
  messages: string[];
  hamper: boolean;
}

export interface TileFlagLine {
  title: string;
  sku: string | null;
  properties: Array<{ name: string; value: string }> | null;
  quantity?: number;
  refunded_quantity?: number | null;
}

const MESSAGE_PROP = 'personalised message';

const propValue = (line: TileFlagLine, name: string) =>
  (line.properties ?? []).find((p) => p.name.trim().toLowerCase() === name)?.value?.trim() ?? '';

/** The builder's £0 header line: it only repeats what the other lines already say. */
const isHamperHeader = (line: TileFlagLine) =>
  propValue(line, 'bundle id') !== '' || propValue(line, '_ibc bundle items') !== '';

const needsBasket = (line: TileFlagLine) => {
  if (line.quantity != null && line.quantity - (line.refunded_quantity ?? 0) <= 0) return false;
  if (isHamperHeader(line)) return /\bbasket\b/i.test(propValue(line, 'packing'));
  return /\b(hamper|wicker)\b/i.test(line.title ?? '');
};

/**
 * One order's lines without the hamper header, when that hamper goes in a
 * standard box. The header stays if a basket is in its group, or if it is the
 * only line of its group (then it is the only record of what was bought).
 */
export function withoutBoxedHamperHeaders<T extends TileFlagLine>(lines: T[]): T[] {
  return lines.filter((l) => !isBoxedHamperHeader(l, lines));
}

export function isBoxedHamperHeader(line: TileFlagLine, orderLines: TileFlagLine[]): boolean {
  if (!isHamperHeader(line) || needsBasket(line)) return false;
  const group = propValue(line, '_bundle group') || propValue(line, 'bundle id');
  const rest = orderLines.filter((o) => o !== line && group !== '' && propValue(o, '_bundle group') === group);
  return rest.length > 0 && !rest.some(needsBasket);
}

export function lineFlags(line: TileFlagLine): TileFlags {
  const text = propValue(line, MESSAGE_PROP);
  const title = (line.title ?? '').trim();
  return {
    message: text !== '' || /^personalised message$/i.test(title) || (line.sku ?? '').toUpperCase() === 'CAK-PER',
    messages: text ? [text] : [],
    hamper: needsBasket(line),
  };
}

/** One set of flags per order id, from that order's line items. */
export function tileFlagsByOrder(lines: Array<TileFlagLine & { order_id: string }>): Record<string, TileFlags> {
  const out: Record<string, TileFlags> = {};
  for (const l of lines) {
    const f = lineFlags(l);
    const cur = (out[l.order_id] ??= { message: false, messages: [], hamper: false });
    cur.message ||= f.message;
    cur.hamper ||= f.hamper;
    for (const m of f.messages) if (!cur.messages.includes(m)) cur.messages.push(m);
  }
  return out;
}

/** "Large wicker basket" for the top of the order page, or null when there's no basket to pack. */
export function basketSummary(lines: Array<TileFlagLine & { variant_title?: string | null }>): string | null {
  if (!lines.some(needsBasket)) return null;
  // "Small basket, the rest packed separately" says more than the basket's own line.
  const packing = lines.filter(isHamperHeader).map((l) => propValue(l, 'packing')).find((p) => /basket/i.test(p));
  if (packing) return packing;
  const basket = lines.find((l) => /\bwicker\b/i.test(l.title ?? '') && needsBasket(l));
  const size = basket?.variant_title && basket.variant_title !== 'Default Title' ? basket.variant_title : null;
  return size ? `${size} wicker basket` : 'Wicker basket';
}

/** The order page's items: every hamper header goes when its items have their own lines. */
export function withoutHamperHeaders<T extends TileFlagLine>(lines: T[]): T[] {
  return lines.filter((l) => {
    if (!isHamperHeader(l)) return true;
    const group = propValue(l, '_bundle group') || propValue(l, 'bundle id');
    return !lines.some((o) => o !== l && group !== '' && propValue(o, '_bundle group') === group);
  });
}
