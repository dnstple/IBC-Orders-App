import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { labelDefinitelyNotBought, LabelPurchaseError, purchaseShippingLabel } from '@/lib/shopify/actions';
import { ShopifyHttpError } from '@/lib/shopify/client';

describe('was the label bought?', () => {
  beforeEach(() => {
    vi.stubEnv('SHOPIFY_SHOP_DOMAIN', 'x.myshopify.com');
    vi.stubEnv('SHOPIFY_ADMIN_ACCESS_TOKEN', 't');
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('says no only when Shopify clearly refused', () => {
    expect(labelDefinitelyNotBought(new LabelPurchaseError('RATES_NOT_FOUND', 'x'))).toBe(true);
    expect(labelDefinitelyNotBought(new ShopifyHttpError(403, '', 'x'))).toBe(true);
    expect(labelDefinitelyNotBought(new ShopifyHttpError(502, '', 'x'))).toBe(false);
    expect(labelDefinitelyNotBought(new TypeError('fetch failed'))).toBe(false);
  });

  it('never sends a purchase twice when Shopify has a fault', async () => {
    const f = vi.fn(async () => new Response('bad gateway', { status: 502 }));
    vi.stubGlobal('fetch', f);
    await expect(purchaseShippingLabel({})).rejects.toBeInstanceOf(ShopifyHttpError);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
