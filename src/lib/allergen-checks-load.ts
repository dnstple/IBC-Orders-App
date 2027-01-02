import { shopifyGraphql } from '@/lib/shopify/client';
import { ALLERGEN_SCAN_QUERY } from '@/lib/shopify/queries';
import { parseList } from '@/lib/order-slip-load';
import type { CheckProduct } from '@/lib/allergen-checks';

type Mf = { value: string } | null;
interface ScanQuery {
  products: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: Array<{ legacyResourceId: string; title: string; pa: Mf; pt: Mf; variants: { nodes: Array<{ title: string; va: Mf; vt: Mf }> } }>;
  };
}

/** SERVER ONLY. Every product on sale with its allergen lists, read live. Changes nothing. */
export async function loadCheckProducts(): Promise<CheckProduct[]> {
  const out: CheckProduct[] = [];
  let after: string | null = null;
  do {
    const { products }: ScanQuery = await shopifyGraphql<ScanQuery>(ALLERGEN_SCAN_QUERY, { after }, 'allergenScan');
    for (const p of products.nodes) {
      out.push({
        id: p.legacyResourceId, title: p.title, contains: parseList(p.pa), traces: parseList(p.pt),
        options: p.variants.nodes.map((v) => ({ title: v.title, contains: parseList(v.va), traces: parseList(v.vt) })),
      });
    }
    after = products.pageInfo.hasNextPage ? products.pageInfo.endCursor : null;
  } while (after);
  return out;
}
