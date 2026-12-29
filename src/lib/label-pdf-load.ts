import { supabaseAdmin } from '@/lib/supabase/admin';
import { getLabelPurchaseResult } from '@/lib/shopify/actions';
import { isDemoOrder } from '@/lib/shopify/sync';
import { buildDemoLabelPdf } from '@/lib/shipping-label';

/** A failure with a message staff can read and the HTTP status to send. */
export class LabelError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/**
 * The order's purchased label as a PDF. Never buys anything. The Shopify
 * document URL is re-read on every request in case it expires.
 * SERVER ONLY: callers do their own role check first.
 */
export async function loadLabelPdf(id: string): Promise<{ orderNumber: string; bytes: Uint8Array }> {
  const db = supabaseAdmin();

  const { data: order } = await db.from('orders')
    .select('id, shopify_order_id, order_number, customer_name, delivery_address, tags')
    .eq('id', id).maybeSingle();
  if (!order) throw new LabelError('Order not found', 404);

  const { data: label } = await db.from('shipping_labels')
    .select('status, purchase_result_gid, tracking_number')
    .eq('order_id', id).eq('status', 'purchased')
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!label) throw new LabelError('No label has been bought for this order', 404);

  if (isDemoOrder(order)) {
    const a = (order.delivery_address ?? {}) as Record<string, string | null>;
    const pdf = buildDemoLabelPdf([
      'DEMO LABEL - NOT POSTAGE',
      `Royal Mail Tracked 24  ${order.order_number}`,
      order.customer_name ?? '',
      a.address1 ?? '',
      a.city ?? '',
      a.zip ?? '',
      `Tracking ${label.tracking_number ?? ''}`,
    ]);
    return { orderNumber: order.order_number, bytes: pdf };
  }

  if (!label.purchase_result_gid) {
    throw new LabelError('Label record is missing its Shopify reference', 500);
  }
  try {
    const result = await getLabelPurchaseResult(label.purchase_result_gid);
    const url = result.label?.pdfUrl;
    if (!url) throw new LabelError('Shopify has no printable label for this order', 502);
    const res = await fetch(url);
    if (!res.ok) throw new LabelError(`Couldn't download the label (${res.status})`, 502);
    return { orderNumber: order.order_number, bytes: new Uint8Array(await res.arrayBuffer()) };
  } catch (err) {
    if (err instanceof LabelError) throw err;
    console.error('[label pdf] failed', err);
    throw new LabelError('Couldn\'t get the label from Shopify — try again', 502);
  }
}
