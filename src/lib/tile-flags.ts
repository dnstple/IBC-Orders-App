/**
 * Flags shown on an order tile on the board (Dec 2026), so staff can see at a
 * glance that an order needs extra care before they open it:
 *
 *   message  the order has a personalised message (piped on a cake). It is its
 *            own line ("Personalised message", SKU CAK-PER), or a
 *            `Personalised message` property on the cake line.
 *   hamper   the order has a hamper from the hamper builder. Every line of a
 *            hamper carries `_Bundle Group`, and the header line `Bundle ID`
 *            (theme assets/ibc-bundle.js, PROPS).
 */
export interface TileFlags {
  message: boolean;
  hamper: boolean;
}

export interface TileFlagLine {
  title: string;
  sku: string | null;
  properties: Array<{ name: string; value: string }> | null;
}

const hasProp = (line: TileFlagLine, name: string) =>
  (line.properties ?? []).some((p) => p.name.toLowerCase() === name.toLowerCase() && (p.value ?? '').trim() !== '');

export function lineFlags(line: TileFlagLine): TileFlags {
  return {
    message:
      /^personalised message$/i.test(line.title.trim()) ||
      line.sku === 'CAK-PER' ||
      hasProp(line, 'Personalised message'),
    hamper: hasProp(line, '_Bundle Group') || hasProp(line, 'Bundle ID'),
  };
}

/** One set of flags per order id, from that order's line items. */
export function tileFlagsByOrder(lines: Array<TileFlagLine & { order_id: string }>): Record<string, TileFlags> {
  const out: Record<string, TileFlags> = {};
  for (const l of lines) {
    const f = lineFlags(l);
    const cur = (out[l.order_id] ??= { message: false, hamper: false });
    cur.message ||= f.message;
    cur.hamper ||= f.hamper;
  }
  return out;
}
