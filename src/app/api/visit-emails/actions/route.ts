import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * Admin only: housekeeping on the Visit emails tab.
 *   requeue_dry_run - put dry-run emails back in the queue (e.g. when going live)
 *   cancel_queued   - cancel everything still waiting to send
 *   suppress        - never email this address (also cancels its queued email)
 *   mark_delivered  - mark sent emails with no delivery event as delivered (check Resend first)
 */
export async function POST(req: NextRequest) {
  const gate = await requireRole('admin');
  if ('error' in gate) return gate.error;
  const body = await req.json().catch(() => ({}));
  const db = supabaseAdmin();

  if (body.action === 'requeue_dry_run') {
    const { data, error } = await db.from('visit_emails')
      .update({ state: 'queued', sent_at: null, due_at: new Date().toISOString() })
      .eq('state', 'dry_run').select('id');
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, count: data?.length ?? 0 });
  }
  if (body.action === 'cancel_queued') {
    const { data, error } = await db.from('visit_emails')
      .update({ state: 'cancelled', skip_reason: 'cancelled', email: null, first_name: null })
      .eq('state', 'queued').select('id');
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, count: data?.length ?? 0 });
  }
  if (body.action === 'mark_delivered') {
    // For emails Resend shows as delivered but whose event never reached the app
    // (e.g. sent before the webhook was set up). Uses the send time as the delivery time.
    const { data: rows, error } = await db.from('visit_emails').select('id, sent_at')
      .eq('state', 'sent').is('delivered_at', null).is('bounced_at', null).not('sent_at', 'is', null).limit(5000);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    for (const r of rows ?? []) await db.from('visit_emails').update({ delivered_at: r.sent_at }).eq('id', r.id).is('delivered_at', null);
    return NextResponse.json({ ok: true, count: rows?.length ?? 0 });
  }
  if (body.action === 'suppress') {
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    await db.from('visit_email_suppressions').upsert({ email, reason: 'manual' }, { onConflict: 'email', ignoreDuplicates: true });
    await db.from('visit_emails').update({ state: 'cancelled', skip_reason: 'opted_out', email: null, first_name: null })
      .eq('email', email).eq('state', 'queued');
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
