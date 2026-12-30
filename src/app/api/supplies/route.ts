import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { sendStaffPush } from '@/lib/push';
import { parseSupplyRequest, supplyText } from '@/lib/supplies';

/** Any staff member can ask for supplies. Managers and admins get a notification. */
export async function POST(req: NextRequest) {
  const gate = await requireRole('staff');
  if ('error' in gate) return gate.error;
  const parsed = parseSupplyRequest(await req.json().catch(() => ({})));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const db = supabaseAdmin();
  // The same thing asked for twice is one request.
  const { data: open } = await db.from('supply_requests').select('detail, requested_by_name').eq('kind', parsed.kind).eq('status', 'open');
  const same = (open ?? []).find((r) => (r.detail ?? '').toLowerCase() === (parsed.detail ?? '').toLowerCase());
  if (same) return NextResponse.json({ error: `${same.requested_by_name ?? 'Someone'} has already asked for that` }, { status: 409 });

  const { data, error } = await db.from('supply_requests').insert({
    ...parsed, requested_by: gate.staff.id, requested_by_name: gate.staff.fullName,
  }).select('id').single();
  if (error) return NextResponse.json({ error: 'Couldn\'t save the request. Try again.' }, { status: 500 });

  try {
    await sendStaffPush({
      heading: 'Supplies needed',
      message: `${supplyText(parsed)} (${gate.staff.fullName})`,
      url: process.env.NEXT_PUBLIC_APP_URL ? `${process.env.NEXT_PUBLIC_APP_URL}/supplies` : undefined,
      dedupeKey: `supply:${data.id}`,
      kind: 'supply_request',
      roles: ['manager', 'admin'],
    });
  } catch (err) {
    console.error('[supplies] notification failed', err); // the request itself is saved
  }
  return NextResponse.json({ ok: true });
}

/** Mark a request sorted, or open it again. */
export async function PATCH(req: NextRequest) {
  const gate = await requireRole('staff');
  if ('error' in gate) return gate.error;
  const body = await req.json().catch(() => ({}));
  if (typeof body.id !== 'string' || typeof body.done !== 'boolean') {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  }
  const { error } = await supabaseAdmin().from('supply_requests').update(body.done
    ? { status: 'done', done_by_name: gate.staff.fullName, done_at: new Date().toISOString() }
    : { status: 'open', done_by_name: null, done_at: null }).eq('id', body.id);
  if (error) return NextResponse.json({ error: 'Couldn\'t update it. Try again.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
