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
