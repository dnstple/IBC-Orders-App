import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { LabelError, loadLabelPdf } from '@/lib/label-pdf-load';
import { labelPdfProblem } from '@/lib/label-pdf-check';
import { activeStation, JustPrintedError, queueOrderPrint } from '@/lib/print-station';

/** Queue this order's bought label for the shop Mac. Prints the same label again; never buys one. */
export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireRole('staff');
  if ('error' in gate) return gate.error;
  const { id } = await ctx.params;

  const station = await activeStation();
  if (!station) return NextResponse.json({ error: 'The shop printer isn\'t set up yet. A manager can do it in Settings.' }, { status: 409 });

  try {
    const { orderNumber, bytes } = await loadLabelPdf(id);
    const problem = await labelPdfProblem(bytes);
    if (problem) {
      console.error('[print label] refused', orderNumber, problem);
      return NextResponse.json({ error: `${problem} Print it from the computer instead.` }, { status: 422 });
    }
    const jobId = await queueOrderPrint({
      stationId: station.id, kind: 'label', orderId: id, orderNumber, pdf: bytes, staff: gate.staff,
    });
    return NextResponse.json({ jobId });
  } catch (err) {
    if (err instanceof LabelError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof JustPrintedError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error('[print label] failed', err);
    return NextResponse.json({ error: 'Couldn\'t send the label to the shop printer. Try again.' }, { status: 500 });
  }
}
