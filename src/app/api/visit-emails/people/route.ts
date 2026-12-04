import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

/**
 * Admin only: who is behind a number in "At a glance".
 *   GET ?list=sent     -> every guest a real email went to
 *   GET ?list=clicked  -> guests who clicked a link (scanners not counted)
 *   GET ?list=optout   -> addresses that opted out, matched to their visit
 * Each row: name, email, shop, booking date/time, plus when it was sent and,
 * for clicks, which links; for opt-outs, when. Same rules as the stats route,
 * so a list's length matches its tile.
 */
type Row = {
  id: string; first_name: string | null; email: string | null; shop: string;
  visit_date: string; visit_at: string | null; sent_at: string | null;
};

const COLS = 'id, first_name, email, shop, visit_date, visit_at, sent_at';

export async function GET(req: NextRequest) {
  const gate = await requireRole('admin');
  if ('error' in gate) return gate.error;
  const db = supabaseAdmin();
  const list = req.nextUrl.searchParams.get('list');

  if (list === 'sent') {
    const { data, error } = await db.from('visit_emails').select(COLS).eq('state', 'sent')
      .order('visit_date', { ascending: false }).limit(50000);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ rows: (data ?? []) as Row[] });
  }

  if (list === 'clicked') {
    const { data: clicks, error } = await db.from('visit_email_clicks')
      .select('visit_email_id, link_key, clicked_at').eq('likely_bot', false).not('visit_email_id', 'is', null).limit(100000);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const by = new Map<string, { links: Set<string>; first: string }>();
    for (const c of clicks ?? []) {
      const e = by.get(c.visit_email_id) ?? { links: new Set<string>(), first: c.clicked_at };
      e.links.add(c.link_key);
      if (c.clicked_at < e.first) e.first = c.clicked_at;
      by.set(c.visit_email_id, e);
    }
    const ids = [...by.keys()];
    const { data } = ids.length ? await db.from('visit_emails').select(COLS).in('id', ids) : { data: [] };
    const rows = ((data ?? []) as Row[]).map((r) => ({ ...r, links: [...by.get(r.id)!.links], clicked_at: by.get(r.id)!.first }))
      .sort((a, b) => (a.clicked_at < b.clicked_at ? 1 : -1));
    return NextResponse.json({ rows });
  }

  if (list === 'optout') {
    const { data: sup, error } = await db.from('visit_email_suppressions').select('email, created_at').eq('reason', 'opt_out').limit(50000);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const emails = (sup ?? []).map((s) => s.email);
    const { data } = emails.length
      ? await db.from('visit_emails').select(COLS).in('email', emails).order('visit_date', { ascending: false })
      : { data: [] };
    // One row per opted-out address: its most recent visit (or just the address if it can't be matched).
    const visit = new Map<string, Row>();
    for (const r of (data ?? []) as Row[]) if (r.email && !visit.has(r.email.toLowerCase())) visit.set(r.email.toLowerCase(), r);
    const rows = (sup ?? []).map((s) => {
      const v = visit.get(s.email.toLowerCase());
      return {
        id: v?.id ?? s.email, first_name: v?.first_name ?? null, email: s.email, shop: v?.shop ?? '',
        visit_date: v?.visit_date ?? '', visit_at: v?.visit_at ?? null, sent_at: v?.sent_at ?? null, opted_out_at: s.created_at,
      };
    }).sort((a, b) => (a.opted_out_at < b.opted_out_at ? 1 : -1));
    return NextResponse.json({ rows });
  }

  return NextResponse.json({ error: 'list must be sent, clicked or optout' }, { status: 400 });
}
