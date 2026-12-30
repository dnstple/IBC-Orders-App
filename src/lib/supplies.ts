/** Supply requests: what the shop has run low on. Shared by the page and its API. */
export type SupplyKind = 'paper' | 'box' | 'tape' | 'custom';

export interface SupplyRequestRow {
  id: string;
  kind: SupplyKind;
  detail: string | null;
  status: 'open' | 'done';
  requested_by_name: string | null;
  done_by_name: string | null;
  done_at: string | null;
  created_at: string;
}

export const SUPPLY_LABELS: Record<SupplyKind, string> = {
  paper: 'Packing paper',
  box: 'New box',
  tape: 'Tape',
  custom: 'Something else',
};

/** Tells the tab badge the list changed. */
export const SUPPLIES_EVENT = 'ibc-supplies-change';

export const BOX_TYPES = ['Shipping box', 'Cake box', 'Gift box', 'Other'] as const;

const clean = (v: unknown, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function parseSupplyRequest(raw: unknown): { kind: SupplyKind; detail: string | null } | { error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const note = clean(r.note);
  switch (r.kind) {
    case 'paper':
    case 'tape':
      return { kind: r.kind, detail: note || null };
    case 'box': {
      const size = clean(r.size, 80);
      const type = clean(r.type, 80);
      if (!size) return { error: 'Choose or type the box size' };
      if (!type) return { error: 'Choose the type of box' };
      return { kind: 'box', detail: [type, size, note].filter(Boolean).join(' · ') };
    }
    case 'custom':
      return note ? { kind: 'custom', detail: note } : { error: 'Type what you need' };
    default:
      return { error: 'Choose what you need' };
  }
}

/** "New box: Cake box · B Standard Box" */
export function supplyText(r: { kind: SupplyKind; detail: string | null }): string {
  if (r.kind === 'custom') return r.detail ?? SUPPLY_LABELS.custom;
  return r.detail ? `${SUPPLY_LABELS[r.kind]}: ${r.detail}` : SUPPLY_LABELS[r.kind];
}
