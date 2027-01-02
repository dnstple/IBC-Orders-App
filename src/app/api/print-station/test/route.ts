import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { renderSlipPdf } from '@/lib/order-slip-pdf';
import { activeStation } from '@/lib/print-station';

/** Manager+: print a test slip in the shop. Uses no order. */
export async function POST() {
  const gate = await requireRole('manager');
  if ('error' in gate) return gate.error;
  const station = await activeStation();
  if (!station) return NextResponse.json({ error: 'The shop printer isn\'t set up yet.' }, { status: 409 });

  const { bytes } = await renderSlipPdf({
    orderNumber: 'TEST',
    items: [{ kind: 'product', title: 'Test slip', quantity: 1, details: ['If you can read this, the shop printer works.'], contains: [], traces: [] }],
    careNotes: ['Not a real order. Throw this slip away.'],
    staffWarnings: [],
    allergenNotes: [],
  });
  const { data: job, error } = await supabaseAdmin().from('print_jobs').insert({
    station_id: station.id,
    kind: 'test',
    pdf_base64: Buffer.from(bytes).toString('base64'),
    requested_by: gate.staff.id,
    requested_by_name: gate.staff.fullName,
  }).select('id').single();
  if (error || !job) return NextResponse.json({ error: error?.message ?? 'Couldn\'t queue the test' }, { status: 500 });
  return NextResponse.json({ jobId: job.id });
}
