import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { loadOrderSlip, SlipError } from '@/lib/order-slip-load';
import { renderSlipPdf } from '@/lib/order-slip-pdf';
import { activeStation, JustPrintedError, queueOrderPrint } from '@/lib/print-station';

/** Queue this order's slip for the shop Mac. A slip already waiting is reused, so a double tap prints once. */
export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireRole('staff');
  if ('error' in gate) return gate.error;
  const { id } = await ctx.params;

  const station = await activeStation();
  if (!station) return NextResponse.json({ error: 'The shop printer isn\'t set up yet. A manager can do it in Settings.' }, { status: 409 });

  try {
    const slip = await loadOrderSlip(id);
    const pdf = await renderSlipPdf(slip);
    const warnings = [...slip.staffWarnings];
    if (pdf.unprintable.length) {
      warnings.push(`The label printer can't print ${pdf.unprintable.join(' ')}, so the slip leaves ${pdf.unprintable.length > 1 ? 'them' : 'it'} out. Check the personalised message.`);
    }

    const jobId = await queueOrderPrint({
      stationId: station.id, kind: 'slip', orderId: id, orderNumber: slip.orderNumber, pdf: pdf.bytes, staff: gate.staff,
    });
    return NextResponse.json({ jobId, warnings });
  } catch (err) {
    if (err instanceof SlipError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof JustPrintedError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error('[print slip] failed', err);
    return NextResponse.json({ error: 'Couldn\'t send the slip to the shop printer — try again' }, { status: 500 });
  }
}
