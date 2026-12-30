import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

/** The label route end to end, with Shopify and the database played by stand-ins. Nothing here may ever buy twice. */
const h = vi.hoisted(() => ({
  order: {} as Record<string, unknown>,
  labels: [] as Array<Record<string, unknown>>,
  purchase: vi.fn(),
  sync: vi.fn(),
  weight: vi.fn(),
}));

vi.mock('@/lib/permissions', () => ({ requireRole: async () => ({ staff: { id: 's', fullName: 'Test', role: 'staff' } }) }));
vi.mock('@/lib/audit', () => ({ audit: async () => {} }));
vi.mock('@/lib/shopify/sync', () => ({ syncOrderFromShopify: h.sync, isDemoOrder: () => false }));
vi.mock('@/lib/expected-weight-load', () => ({ loadExpectedWeight: h.weight }));
vi.mock('@/lib/shopify/actions', async (orig) => ({
  ...(await orig<typeof import('@/lib/shopify/actions')>()),
  purchaseShippingLabel: h.purchase,
  getLabelPurchaseResult: async () => ({ status: 'PURCHASED', error: null, label: { gid: 'L', tracking: { number: 'T1', company: 'Royal Mail', url: null }, pdfUrl: null } }),
  logWriteError: async () => {},
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => ({
    from(table: string) {
      const where: Array<[string, unknown]> = [];
      let patch: Record<string, unknown> | null = null;
      let added: Record<string, unknown> | null = null;
      const rows = () => {
        const all = table === 'orders' ? [h.order] : table === 'shipping_labels' ? h.labels
          : [{ order_id: 'o', shopify_fulfillment_order_gid: 'F', status: 'OPEN', delivery_method_type: 'SHIPPING' }];
        const hit = added ? [added] : all.filter((r) => where.every(([k, v]) => (r[k] ?? null) === v));
        if (patch) hit.forEach((r) => Object.assign(r, patch));
        return hit;
      };
      const q = {
        select: () => q, limit: () => q, order: () => q,
        eq: (k: string, v: unknown) => { where.push([k, v]); return q; },
        is: (k: string, v: unknown) => { where.push([k, v]); return q; },
        update: (p: Record<string, unknown>) => { patch = p; return q; },
        insert: (r: Record<string, unknown>) => {
          added = { id: `l${h.labels.length}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...r };
          h.labels.push(added);
          return q;
        },
        maybeSingle: async () => { const r = rows().at(-1); return { data: r ? { ...r } : null, error: null }; },
        single: async () => ({ data: { ...rows().at(-1) }, error: null }),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok),
      };
      return q;
    },
  }),
}));

import { GET, POST } from '@/app/api/orders/[id]/label/route';
import { LabelPurchaseError } from '@/lib/shopify/actions';

const ctx = { params: Promise.resolve({ id: 'o' }) };
const box = { lengthCm: 20, widthCm: 20, heightCm: 20, weightGrams: 1200 };
const buy = async (over = {}) => {
  const res = await POST({ json: async () => ({ ...box, ...over }) } as unknown as NextRequest, ctx);
  return { status: res.status, json: await res.json() };
};
const look = async () => (await GET({} as NextRequest, ctx)).json();
const age = (minutes: number) => h.labels.forEach((l) => {
  l.created_at = l.updated_at = new Date(Date.now() - minutes * 60000).toISOString();
});

beforeEach(() => {
  h.order = { id: 'o', shopify_order_gid: 'G', shopify_order_id: 1, internal_status: 'packed', shopify_fulfillment_status: 'UNFULFILLED', fulfillment_method: 'shipping', tags: [] };
  h.labels.length = 0;
  h.purchase.mockReset().mockResolvedValue('R');
  h.sync.mockReset().mockResolvedValue({});
  h.weight.mockReset().mockResolvedValue({ productsGrams: 800, unweighed: 0, baskets: 0 });
});

describe('buying a label', () => {
  it('buys when the weight fits', async () => {
    expect((await buy()).json.label.status).toBe('purchased');
    expect((await buy()).status).toBe(409);
    expect(h.purchase).toHaveBeenCalledTimes(1);
  });

  it('refuses an odd weight before paying, until it is confirmed', async () => {
    const r = await buy({ weightGrams: 12000 });
    expect(r.status).toBe(422);
    expect(r.json.weightWarning.suggestion).toBe(1200);
    expect(h.purchase).not.toHaveBeenCalled();
    expect((await buy({ weightGrams: 12000, weightConfirmed: true })).json.label.status).toBe('purchased');
  });

  it('a clear refusal is a plain failure and can be tried again', async () => {
    h.purchase.mockRejectedValueOnce(new LabelPurchaseError('RATES_NOT_FOUND', 'x'));
    expect((await buy()).json.label).toMatchObject({ status: 'failed', outcome_unknown: false });
    expect((await buy()).json.label.status).toBe('purchased');
  });

  it('a dropped connection blocks buying again until Shopify has been checked', async () => {
    h.purchase.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect((await buy()).json.label).toMatchObject({ status: 'failed', outcome_unknown: true });
    expect((await buy()).status).toBe(409);
    expect(h.purchase).toHaveBeenCalledTimes(1);

    expect((await look()).check).toBe('wait');
    h.sync.mockRejectedValueOnce(new Error('down'));
    age(3);
    expect((await look()).check).toBe('no_answer');
    expect((await buy()).status).toBe(409);
    expect((await look()).check).toBe('not_bought');
    expect((await buy()).json.label.status).toBe('purchased');
  });

  it('says so when the interrupted purchase did go through', async () => {
    h.purchase.mockRejectedValueOnce(new TypeError('fetch failed'));
    await buy();
    h.sync.mockImplementationOnce(async () => { h.order.shopify_fulfillment_status = 'FULFILLED'; });
    expect((await look()).check).toBe('bought');
    expect((await buy()).status).toBe(409);
  });

  it('picks up a purchase the app never heard back about', async () => {
    h.labels.push({ id: 'l0', order_id: 'o', status: 'pending', purchase_result_gid: null });
    age(3);
    expect((await look()).check).toBe('wait');
    expect(h.labels[0]).toMatchObject({ status: 'failed', outcome_unknown: true });
  });
});
