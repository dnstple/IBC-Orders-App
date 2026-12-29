import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { hashStationKey, newStationKey } from '@/lib/print-station';

/**
 * Admin: set up the shop Mac. Returns the command to paste on it, with a new
 * key inside. The key is shown once and any earlier Mac stops working.
 */
export async function POST(req: NextRequest) {
  const gate = await requireRole('admin');
  if ('error' in gate) return gate.error;
  const db = supabaseAdmin();
  const key = newStationKey();

  const { data: created, error } = await db.from('print_stations')
    .insert({ name: 'Shop Mac', key_hash: hashStationKey(key), created_by: gate.staff.id })
    .select('id').single();
  if (error || !created) return NextResponse.json({ error: error?.message ?? 'Couldn\'t set up the printer' }, { status: 500 });

  await db.from('print_stations').update({ revoked_at: new Date().toISOString() })
    .is('revoked_at', null).neq('id', created.id);

  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || req.nextUrl.origin;
  return NextResponse.json(
    { command: `curl -fsSL ${origin}/api/print-station/install | bash -s -- ${key}` },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/** Admin: stop the shop Mac printing. */
export async function DELETE() {
  const gate = await requireRole('admin');
  if ('error' in gate) return gate.error;
  const { error } = await supabaseAdmin().from('print_stations')
    .update({ revoked_at: new Date().toISOString() }).is('revoked_at', null);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
