/**
 * Allergen checks (admin only). Looks over every product on sale for allergen
 * lists that disagree. Pure: products in, things to look at out.
 *
 * Shopify holds two lists: the product's, and optionally one per option. The
 * website and the order slip both use the option's list when it has one. So
 * an allergen missing from the option is one the customer is never told about.
 */
export const ALLERGEN_REVIEWS_KEY = 'allergen_reviews';

export interface CheckProduct {
  id: string; title: string;
  contains: string[] | null; traces: string[] | null;
  options: Array<{ title: string; contains: string[] | null; traces: string[] | null }>;
}

/**
 * untold:  on the product's list but on none of its options, so nobody is told.
 * product: on an option but not on the product's own list. The slip is right.
 * option:  only some options leave it out, as dark chocolate does with milk.
 * none:    no allergens listed anywhere.
 */
export type CheckKind = 'untold' | 'product' | 'option' | 'none';
export interface AllergenCheck { id: string; title: string; kind: CheckKind; notes: string[]; fingerprint: string; reviewed: boolean }

/** Different spellings of the same thing. */
const SAME: Record<string, string> = {
  soya: 'soy', soybean: 'soy', soybeans: 'soy', eggs: 'egg', gluten: 'wheat', nut: 'nuts', 'tree nuts': 'nuts', hazelnuts: 'hazelnut',
  peanuts: 'peanut', 'sesame seed': 'sesame', 'sesame seeds': 'sesame', almonds: 'almond', walnuts: 'walnut', pistachios: 'pistachio', cashews: 'cashew', coconuts: 'coconut',
};
const TREE_NUTS = ['almond', 'hazelnut', 'walnut', 'pistachio', 'cashew', 'pecan', 'macadamia', 'brazil nut'];
const SHOWN: Record<string, string> = { soy: 'Soya', egg: 'Eggs', wheat: 'Wheat (gluten)', nuts: 'Nuts' };

const norm = (v: string[]) => new Set(v.map((x) => { const k = x.trim().toLowerCase(); return SAME[k] ?? k; }).filter(Boolean));
const show = (k: string) => SHOWN[k] ?? k.charAt(0).toUpperCase() + k.slice(1);
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** What `a` has that `b` doesn't. "Nuts" and a named nut count as the same. */
function missing(a: Set<string>, b: Set<string>): string[] {
  const bNamed = TREE_NUTS.some((n) => b.has(n));
  return [...a].filter((k) => !b.has(k) && !(k === 'nuts' && bNamed) && !(TREE_NUTS.includes(k) && b.has('nuts')));
}

/** Gift boxes take their allergens from the pieces inside. The courier charge isn't a thing. */
const skip = (title: string) => /^(gift box|same-day delivery)$/i.test(title.trim());

export function checkProduct(p: CheckProduct): Omit<AllergenCheck, 'reviewed'> | null {
  if (skip(p.title)) return null;
  const has = (v: string[] | null): v is string[] => Boolean(v?.length);
  const notes: string[] = [];
  const kinds = new Set<CheckKind>();

  for (const key of ['contains', 'traces'] as const) {
    const own = p[key];
    if (!has(own) || !p.options.some((o) => has(o[key]))) continue;
    const product = norm(own);
    const options = p.options.map((o) => ({ title: o.title, set: has(o[key]) ? norm(o[key]) : product }));
    const all = new Set(options.flatMap((o) => [...o.set]));
    const where = key === 'traces' ? ' ("may contain")' : '';

    const untold = missing(product, all);
    if (untold.length) {
      kinds.add('untold');
      notes.push(`${list(untold.map(show))}${where}: on the product's main list, but the website and slip don't show it.`);
    }
    const extra = missing(all, product);
    if (extra.length) {
      kinds.add('product');
      notes.push(`${list(extra.map(show))}${where}: shown on the website and slip, but missing from the product's main list.`);
    }
    const byGap = new Map<string, string[]>();
    for (const o of options) {
      const gap = missing(product, o.set).filter((k) => !untold.includes(k));
      if (gap.length) byGap.set(list(gap.map(show)), [...(byGap.get(list(gap.map(show))) ?? []), o.title]);
    }
    for (const [gap, titles] of byGap) {
      kinds.add('option');
      notes.push(`${gap}${where}: not shown for ${list(titles)}.`);
    }
  }

  if (!has(p.contains) && !has(p.traces) && p.options.every((o) => !has(o.contains) && !has(o.traces))) {
    kinds.add('none');
    notes.push('No allergens listed.');
  }
  const kind = (['untold', 'product', 'option', 'none'] as const).find((k) => kinds.has(k));
  return kind ? { id: p.id, title: p.title, kind, notes, fingerprint: notes.join('\n') } : null;
}

/** Anything marked as right stays that way until its lists change. */
export function checkProducts(products: CheckProduct[], reviews: Record<string, string>): AllergenCheck[] {
  return products.flatMap((p) => {
    const c = checkProduct(p);
    return c ? [{ ...c, reviewed: reviews[c.id] === c.fingerprint }] : [];
  });
}
