import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { loadOrderSlip, SlipError } from '@/lib/order-slip-load';
import { renderSlipPdf } from '@/lib/order-slip-pdf';
import { activeStation } from '@/lib/print-station';

/** Queue this order's slip for the shop Mac. A slip already waiting is reused, so a double tap prints once. */
export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireRole('staff');
  if ('error' in gate) return gate.error;
  const { id } = await ctx.params;
  const db = supabaseAdmin();

  const station = await activeStation();
  if (!station) return NextResponse.json({ error: 'The shop printer isn\'t set up yet. A manager can do it in Settings.' }, { status: 409 });

  try {
    const slip = await loadOrderSlip(id);
    const pdf = await renderSlipPdf(slip);
    const warnings = [...slip.staffWarnings];
    if (pdf.unprintable.length) {
      warnings.push(`The label printer can't print ${pdf.unprintable.join(' ')}, so the slip leaves ${pdf.unprintable.length > 1 ? 'them' : 'it'} out. Check the personalised message.`);
    }

    const { data: job, error } = await db.from('print_jobs').insert({
      station_id: station.id,
      kind: 'slip',
      order_id: id,
      order_number: slip.orderNumber,
      pdf_base64: Buffer.from(pdf.bytes).toString('base64'),
      requested_by: gate.staff.id,
      requested_by_name: gate.staff.fullName,
    }).select('id').single();

    if (error?.code === '23505') {
      const { data: live } = await db.from('print_jobs').select('id')
        .eq('order_id', id).eq('kind', 'slip').in('status', ['queued', 'printing']).limit(1).maybeSingle();
      if (live) return NextResponse.json({ jobId: live.id, warnings });
      return NextResponse.json({ error: 'That slip has just been printed. Press again if you need another.' }, { status: 409 });
    }
    if (error || !job) throw error ?? new Error('no job returned');
    return NextResponse.json({ jobId: job.id, warnings });
  } catch (err) {
    if (err instanceof SlipError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('[print slip] failed', err);
    return NextResponse.json({ error: 'Couldn\'t send the slip to the shop printer — try again' }, { status: 500 });
  }
}
