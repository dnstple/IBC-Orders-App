import { cleanLineItemProperties, asSelectionList } from '@/lib/line-item-props';
import { isDeliveryChargeLine } from '@/lib/courier';

/** What the quick view and the order sheet show for one line: "2 × Chocolate Spoon — Dark". */
export interface QuickLine {
  quantity: number;
  title: string;
  variant: string | null;
  /** Options and add-ons the customer chose, one per entry. */
  details: string[];
  /** Multi-item choices, such as a gift box's flavours: one entry per row. */
  lists?: Array<{ name: string; entries: string[] }>;
}

export interface QuickLineSource {
  order_id: string;
  title: string;
  variant_title?: string | null;
  sku: string | null;
  quantity: number;
  refunded_quantity?: number | null;
  properties: Array<{ name: string; value: string }> | null;
}

const prop = (l: QuickLineSource, name: string) =>
  (l.properties ?? []).find((p) => p.name.trim().toLowerCase() === name.toLowerCase())?.value?.trim() || null;

/** The hamper builder's header line repeats every item that already has its own line. */
function isHamperHeader(l: QuickLineSource, all: QuickLineSource[]) {
  if (!prop(l, '_IBC Bundle Items') && !prop(l, 'Bundle ID')) return false;
  const group = prop(l, '_Bundle Group') ?? prop(l, 'Bundle ID');
  return Boolean(group) && all.some((o) => o !== l && o.order_id === l.order_id && prop(o, '_Bundle Group') === group);
}

/** Lines per order, ready to show: no delivery charge, no refunded items, no hamper header. */
export function quickLinesByOrder(lines: QuickLineSource[]): Record<string, QuickLine[]> {
  const out: Record<string, QuickLine[]> = {};
  for (const l of lines) {
    const quantity = l.quantity - (l.refunded_quantity ?? 0);
    if (quantity <= 0 || isDeliveryChargeLine(l.sku) || isHamperHeader(l, lines)) continue;
    const variant = l.variant_title && l.variant_title !== 'Default Title' ? l.variant_title : null;
    const details: string[] = [];
    const lists: NonNullable<QuickLine['lists']> = [];
    for (const p of cleanLineItemProperties(l.properties ?? [])) {
      const picks = asSelectionList(p.value);
      if (/^selection$/i.test(p.name.trim())) details.push(p.value.replace(/\s*\(selection [^)]*\)\s*$/i, ''));
      else if (picks) lists.push({ name: p.name, entries: picks });
      else details.push(`${p.name}: ${p.value}`);
    }
    (out[l.order_id] ??= []).push({ quantity, title: l.title, variant, details, ...(lists.length > 0 && { lists }) });
  }
  return out;
}
