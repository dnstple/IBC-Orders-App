/**
 * The shop's box sizes, offered as a dropdown on the label screen so staff
 * pick a box instead of measuring it. Shopify has no API to read its saved
 * packages (only to change them), so the list lives in app_settings
 * ('shipping_packages') and managers keep it in step with Shopify from the
 * Settings page. Weight is always weighed per parcel — never stored here.
 */
export interface SavedPackage {
  name: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

export const PACKAGES_SETTING_KEY = 'shipping_packages';
const MAX_PACKAGES = 30;

/** Keep only well-formed packages; rounds sizes to 0.1 cm. */
export function sanitizePackages(raw: unknown): SavedPackage[] {
  const list = Array.isArray(raw) ? raw : (raw as { packages?: unknown })?.packages;
  if (!Array.isArray(list)) return [];
  const out: SavedPackage[] = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const r = p as Record<string, unknown>;
    const name = String(r.name ?? '').trim().slice(0, 60);
    const dims = [r.lengthCm, r.widthCm, r.heightCm].map((v) => Math.round(Number(v) * 10) / 10);
    if (!name || dims.some((d) => !Number.isFinite(d) || d <= 0 || d > 100)) continue;
    out.push({ name, lengthCm: dims[0], widthCm: dims[1], heightCm: dims[2] });
    if (out.length >= MAX_PACKAGES) break;
  }
  return out;
}

/** "Small gift box — 20 × 15 × 6 cm" */
export function packageLabel(p: SavedPackage): string {
  return `${p.name} — ${p.lengthCm} × ${p.widthCm} × ${p.heightCm} cm`;
}

/** Each box's letter and colour, by its place in the list: A, B, C… */
const BOX_COLOURS = [
  'bg-red-600', 'bg-blue-600', 'bg-emerald-600', 'bg-amber-500', 'bg-purple-600',
  'bg-pink-600', 'bg-teal-600', 'bg-orange-600', 'bg-indigo-600', 'bg-stone-600',
];

export function boxBadge(index: number): { letter: string; colour: string } {
  return {
    letter: index < 26 ? String.fromCharCode(65 + index) : String(index + 1),
    colour: BOX_COLOURS[index % BOX_COLOURS.length],
  };
}
