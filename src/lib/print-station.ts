import { createHash, randomBytes } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabase/admin';

/** SERVER ONLY. The Mac in the shop that prints for every device. */
export const hashStationKey = (key: string) => createHash('sha256').update(key, 'utf8').digest('hex');
export const newStationKey = () => randomBytes(32).toString('hex');

/** The one station in use, newest first. Setting up a new one retires the old. */
export async function activeStation(): Promise<{ id: string; name: string } | null> {
  const { data } = await supabaseAdmin().from('print_stations')
    .select('id, name').is('revoked_at', null)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  return data;
}

/** Nothing was queued because the same print finished a moment ago. */
export class JustPrintedError extends Error {}

/** Queue a print for an order. One already waiting is reused, so a double tap prints once. */
export async function queueOrderPrint(job: {
  stationId: string; kind: 'slip' | 'label'; orderId: string; orderNumber: string; pdf: Uint8Array;
  /** Null when the app printed it by itself. */
  staff: { id: string; fullName: string | null } | null;
  itemsKey?: string | null;
  warnings?: string[];
  allergenNotes?: string[];
}): Promise<string> {
  const db = supabaseAdmin();
  const { data, error } = await db.from('print_jobs').insert({
    station_id: job.stationId,
    kind: job.kind,
    order_id: job.orderId,
    order_number: job.orderNumber,
    pdf_base64: Buffer.from(job.pdf).toString('base64'),
    requested_by: job.staff?.id ?? null,
    requested_by_name: job.staff?.fullName ?? null,
    auto: !job.staff,
    items_key: job.itemsKey ?? null,
    warnings: job.warnings ?? [],
    allergen_notes: job.allergenNotes ?? [],
  }).select('id').single();
  if (data) return data.id;
  if (error?.code !== '23505') throw error ?? new Error('no job returned');

  const { data: live } = await db.from('print_jobs').select('id')
    .eq('order_id', job.orderId).eq('kind', job.kind).in('status', ['queued', 'printing']).limit(1).maybeSingle();
  if (!live) throw new JustPrintedError(`That ${job.kind} has just been printed. Press again if you need another.`);
  return live.id;
}
