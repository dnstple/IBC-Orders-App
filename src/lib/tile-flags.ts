/**
 * Flags shown on an order tile on the board (Dec 2026), so staff can see at a
 * glance that an order needs extra care before they open it:
 *
 *   message  the order has a personalised message (piped on a cake). The theme
 *            writes it as a `Personalised message` property on the cake AND on
 *            its own child line ("Personalised Message", SKU CAK-PER, £10), so
 *            the same text usually appears twice; it is shown once.
 *   hamper   the order has a hamper from the hamper builder (product
 *            ibc-bundle, "IBC Hamper"). Every line it adds, the header, each
 *            chocolate and the wicker basket (product hamper), carries
 *            `_Bundle Group`; the header also has `Bundle ID` and
 *            `_IBC Bundle Items` (theme assets/ibc-bundle.js, PROPS). The
 *            line items we store have no product handle, so the title is a
 *            fallback for a hamper added without the builder.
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
}

const MESSAGE_PROP = 'personalised message';
const HAMPER_PROPS = ['_bundle group', 'bundle id', '_ibc bundle items'];

const propValue = (line: TileFlagLine, name: string) =>
  (line.properties ?? []).find((p) => p.name.trim().toLowerCase() === name)?.value?.trim() ?? '';

export function lineFlags(line: TileFlagLine): TileFlags {
  const text = propValue(line, MESSAGE_PROP);
  const title = (line.title ?? '').trim();
  return {
    message: text !== '' || /^personalised message$/i.test(title) || (line.sku ?? '').toUpperCase() === 'CAK-PER',
    messages: text ? [text] : [],
    hamper: HAMPER_PROPS.some((n) => propValue(line, n) !== '') || /\bhamper\b/i.test(title),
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
