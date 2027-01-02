import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { ALLERGEN_REVIEWS_KEY } from '@/lib/allergen-checks';

/** Admin-only. Body: { id, fingerprint }: this product's lists are right as they are. A null fingerprint puts it back. */
export async function POST(req: NextRequest) {
  const gate = await requireRole('admin');
  if ('error' in gate) return gate.error;
  const { id, fingerprint } = await req.json().catch(() => ({}));
  if (!/^\d{1,20}$/.test(String(id ?? '')) || (fingerprint !== null && typeof fingerprint !== 'string') || (fingerprint?.length ?? 0) > 4000) {
    return NextResponse.json({ error: 'Something was missing. Refresh the page and try again.' }, { status: 400 });
  }
  const db = supabaseAdmin();
  const { data, error } = await db.from('app_settings').select('value').eq('key', ALLERGEN_REVIEWS_KEY).maybeSingle();
  if (error) return NextResponse.json({ error: 'Couldn\'t save that. Try again.' }, { status: 500 });
  const value = { ...((data?.value ?? {}) as Record<string, string>) };
  if (fingerprint === null) delete value[String(id)];
  else value[String(id)] = fingerprint;
  const { error: saveError } = await db.from('app_settings').upsert([{ key: ALLERGEN_REVIEWS_KEY, value, updated_by: gate.staff.id }]);
  if (saveError) return NextResponse.json({ error: 'Couldn\'t save that. Try again.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
