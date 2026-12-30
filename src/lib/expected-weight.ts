/**
 * "Does this weight make sense for this order?" Compares what staff typed
 * with the product weights in Shopify, so an extra or missing zero is caught
 * before postage is paid. Pure, so the label screen and the server agree.
 *
 * The limits are wide on purpose. Real parcels come out at 1.6 to 1.9 times
 * their product weight once boxed (#1231: 3000 g of products, 4700 g boxed;
 * #1230: 400 g, 750 g), and a warning that cries wolf gets ignored.
 */
export interface ExpectedWeight {
  /** Shopify weight of everything still to be sent. */
  productsGrams: number;
  /** Items with no weight in Shopify. */
  unweighed: number;
  /** Wicker baskets, which have no weight in Shopify and are heavy. */
  baskets: number;
}

export interface WeightWarning {
  problem: 'heavy' | 'light';
  message: string;
  /** The likely intended weight, when it looks like one zero too many or too few. */
  suggestion: number | null;
}

const UNKNOWN_ORDER_HEAVY = 10000;

export const kg = (grams: number) =>
  grams < 1000 ? `${grams} g` : `${(grams / 1000).toFixed(2).replace(/\.?0+$/, '')} kg`;

export function weightLimits(e: ExpectedWeight): { min: number; max: number } {
  return {
    min: Math.round(e.productsGrams * 0.6),
    max: Math.round(e.productsGrams * 2 + 1000 + e.baskets * 2500 + e.unweighed * 1500),
  };
}

/** null when the weight looks right. `expected` is null if Shopify couldn't be asked. */
export function checkWeight(grams: number, expected: ExpectedWeight | null): WeightWarning | null {
  const { min, max } = expected ? weightLimits(expected) : { min: 0, max: UNKNOWN_ORDER_HEAVY };
  if (grams >= min && grams <= max) return null;
  const heavy = grams > max;
  const guess = Math.round(heavy ? grams / 10 : grams * 10);
  const suggestion = expected && guess >= min && guess <= max ? guess : null;
  const about = expected && expected.productsGrams > 0
    ? ` The items in this order weigh about ${kg(expected.productsGrams)} before packing.`
    : '';
  return {
    problem: heavy ? 'heavy' : 'light',
    message: `You typed ${grams} g${grams >= 1000 ? `, which is ${kg(grams)}` : ''}. That looks too ${heavy ? 'heavy' : 'light'}.${about}`,
    suggestion,
  };
}
