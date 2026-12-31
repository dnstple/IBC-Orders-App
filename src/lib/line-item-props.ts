/**
 * Line-item property hygiene, shared by the order detail page and the
 * packing flow. Filters technical junk (hidden underscore properties,
 * linked add-on/cake keys, SKUs, variant IDs, "Default Title" noise) so
 * staff only ever see real product options and add-ons.
 */
export interface CleanProp {
  name: string;
  value: string;
}

const JUNK_NAME = /^_|linked.*key|\bsku\b|variant\s*id/i;

/** "Gift Box Limit: 16" and "Gift Box Pieces: 16 of 16" only repeat the box size. "14 of 16" is worth seeing. */
function repeatsBoxSize(p: CleanProp) {
  if (/^gift box limit$/i.test(p.name.trim())) return true;
  const m = /^gift box pieces$/i.test(p.name.trim()) && /^(\d+) of (\d+)$/.exec(p.value);
  return Boolean(m && m[1] === m[2]);
}

export function cleanLineItemProperties(
  properties: Array<{ name: string; value: string }>
): CleanProp[] {
  return properties
    .filter((p) => !JUNK_NAME.test(p.name))
    .map((p) => ({
      name: p.name,
      value: (p.value ?? '').replace(/\s*-\s*Default Title$/i, '').trim(),
    }))
    .filter((p) => p.value && p.value !== 'Default Title' && !repeatsBoxSize(p));
}

/** "2 × Praline Hazelnut, 3 × Truffle Gianduia" → one entry per flavour, biggest quantity first. */
export function asSelectionList(value: string): string[] | null {
  const parts = value.split(/,\s+(?=\d+\s*[×x]\s)/).map((x) => x.trim()).filter(Boolean);
  return parts.length >= 2 && parts.every((x) => /^\d+\s*[×x]\s/.test(x))
    ? parts.sort((a, b) => parseInt(b, 10) - parseInt(a, 10))
    : null;
}
