/**
 * Fallback for delivered/opened/bounced when Resend's webhook hasn't
 * reported them (not set up yet, or emails sent before it existed): ask
 * Resend for each recent sent email's latest status (GET /emails/{id}).
 * Needs a Resend key with Full access; a "Sending access" key is refused.
 */
import { supabaseAdmin } from '@/lib/supabase/admin';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function syncDeliveryFromResend(limit = 40): Promise<{ checked: number; updated: number; error?: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { checked: 0, updated: 0, error: 'RESEND_API_KEY is not set.' };
  const db = supabaseAdmin();
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data: rows, error } = await db.from('visit_emails')
    .select('id, email, provider_message_id, sent_at, delivered_at, opened_at, open_count')
    .eq('state', 'sent').not('provider_message_id', 'is', null)
    .is('bounced_at', null).gte('sent_at', since)
    .or('delivered_at.is.null,opened_at.is.null')
    .order('sent_at', { ascending: true }).limit(limit);
  if (error) return { checked: 0, updated: 0, error: error.message };

  let checked = 0, updated = 0;
  for (const r of rows ?? []) {
    const res = await fetch(`https://api.resend.com/emails/${encodeURIComponent(r.provider_message_id)}`, {
      headers: { Authorization: `Bearer ${key}` }, cache: 'no-store',
    });
    if (res.status === 401 || res.status === 403) {
      return { checked, updated, error: 'Your Resend API key can only send emails. Use the webhook (recommended), or create a Full access key in Resend.' };
    }
    if (res.status === 429) { await sleep(1200); continue; }
    checked++;
    if (!res.ok) continue;
    const d = await res.json().catch(() => ({}));
    const ev = String(d.last_event ?? '');
    const at = r.sent_at ?? new Date().toISOString();
    const patch: Record<string, unknown> = {};
    if (['delivered', 'opened', 'clicked'].includes(ev) && !r.delivered_at) patch.delivered_at = at;
    if (['opened', 'clicked'].includes(ev) && !r.opened_at) { patch.opened_at = at; patch.open_count = Math.max(1, r.open_count ?? 0); }
    if (ev === 'bounced') patch.bounced_at = at;
    if (ev === 'delivery_delayed') patch.delayed_at = at;
    if (ev === 'complained') {
      patch.complained_at = at;
      if (r.email) await db.from('visit_email_suppressions').upsert({ email: r.email, reason: 'complaint' }, { onConflict: 'email', ignoreDuplicates: true });
    }
    if (Object.keys(patch).length) { await db.from('visit_emails').update(patch).eq('id', r.id); updated++; }
    await sleep(550); // Resend allows about 2 requests a second
  }
  return { checked, updated };
}
