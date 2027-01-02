import { supabaseAdmin } from '@/lib/supabase/admin';
import { loadOrderSlip } from '@/lib/order-slip-load';
import { renderSlipPdf } from '@/lib/order-slip-pdf';
import { queueOrderPrint } from '@/lib/print-station';
import { itemsKey } from '@/lib/auto-slips';

/** SERVER ONLY. Makes an order's slip and queues it for the shop Mac. `staff` is null when it prints by itself. */
export async function printSlipAtShop(p: {
  orderId: string; stationId: string; staff: { id: string; fullName: string | null } | null;
}): Promise<{ jobId: string; warnings: string[] }> {
  const slip = await loadOrderSlip(p.orderId);
  const [pdf, { data: lines }] = await Promise.all([
    renderSlipPdf(slip),
    supabaseAdmin().from('order_line_items').select('title, variant_title, quantity, refunded_quantity, properties').eq('order_id', p.orderId),
  ]);
  const warnings = [...slip.staffWarnings];
  if (pdf.unprintable.length) {
    warnings.push(`The label printer can't print ${pdf.unprintable.join(' ')}, so the slip leaves ${pdf.unprintable.length > 1 ? 'them' : 'it'} out. Check the personalised message.`);
  }
  const jobId = await queueOrderPrint({
    stationId: p.stationId, kind: 'slip', orderId: p.orderId, orderNumber: slip.orderNumber, pdf: pdf.bytes,
    staff: p.staff, itemsKey: lines ? itemsKey(lines) : null, warnings, allergenNotes: slip.allergenNotes,
  });
  return { jobId, warnings };
}
