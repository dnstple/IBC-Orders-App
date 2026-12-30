import { shopifyGraphql } from '@/lib/shopify/client';
import { isDeliveryChargeLine } from '@/lib/courier';
import type { ExpectedWeight } from '@/lib/expected-weight';

const QUERY = /* GraphQL */ `
  query ExpectedWeight($id: ID!) {
    order(id: $id) {
      lineItems(first: 100) {
        nodes {
          title
          sku
          unfulfilledQuantity
          customAttributes { key }
          variant { inventoryItem { measurement { weight { value unit } } } }
        }
      }
    }
  }
`;

const GRAMS: Record<string, number> = { GRAMS: 1, KILOGRAMS: 1000, OUNCES: 28.3495, POUNDS: 453.592 };

export interface WeighedLine {
  title: string;
  sku: string | null;
  unfulfilledQuantity: number;
  customAttributes: Array<{ key: string }>;
  variant: { inventoryItem: { measurement: { weight: { value: number; unit: string } | null } | null } | null } | null;
}

export function expectedFromLines(lines: WeighedLine[]): ExpectedWeight {
  const out: ExpectedWeight = { productsGrams: 0, unweighed: 0, baskets: 0 };
  for (const l of lines) {
    if (l.unfulfilledQuantity <= 0 || isDeliveryChargeLine(l.sku)) continue;
    // The hamper builder's £0 header isn't a thing in the box.
    if (l.customAttributes.some((a) => a.key === 'Bundle ID' || a.key === '_IBC Bundle Items')) continue;
    // Icing on the cake, already allowed for.
    if (/^personalised message$/i.test(l.title.trim())) continue;
    const w = l.variant?.inventoryItem?.measurement?.weight;
    const grams = w ? w.value * (GRAMS[w.unit] ?? 0) : 0;
    if (grams > 0) out.productsGrams += grams * l.unfulfilledQuantity;
    else if (/\bbasket\b/i.test(l.title)) out.baskets += l.unfulfilledQuantity;
    else out.unweighed += l.unfulfilledQuantity;
  }
  out.productsGrams = Math.round(out.productsGrams);
  return out;
}

/** SERVER ONLY. null when Shopify can't say, so a hiccup never blocks a label. */
export async function loadExpectedWeight(orderGid: string): Promise<ExpectedWeight | null> {
  try {
    const data = await shopifyGraphql<{ order: { lineItems: { nodes: WeighedLine[] } } | null }>(QUERY, { id: orderGid }, 'expectedWeight');
    const nodes = data.order?.lineItems.nodes;
    return nodes?.length ? expectedFromLines(nodes) : null;
  } catch (err) {
    console.error('[expected weight] failed', err);
    return null;
  }
}
