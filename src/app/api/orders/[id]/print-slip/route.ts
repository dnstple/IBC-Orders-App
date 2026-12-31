import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { SlipError } from '@/lib/order-slip-load';
import { printSlipAtShop } from '@/lib/print-slip';
import { activeStation, JustPrintedError } from '@/lib/print-station';

/** Queue this order's slip for the shop Mac. A slip already waiting is reused, so a double tap prints once. */
export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireRole('staff');
  if ('error' in gate) return gate.error;
  const { id } = await ctx.params;

  const station = await activeStation();
  if (!station) return NextResponse.json({ error: 'The shop printer isn\'t set up yet. A manager can do it in Settings.' }, { status: 409 });

  try {
    const { jobId, warnings } = await printSlipAtShop({ orderId: id, stationId: station.id, staff: gate.staff });
    return NextResponse.json({ jobId, warnings });
  } catch (err) {
    if (err instanceof SlipError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof JustPrintedError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error('[print slip] failed', err);
    return NextResponse.json({ error: 'Couldn\'t send the slip to the shop printer — try again' }, { status: 500 });
  }
}
