import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { sanitizePackages, PACKAGES_SETTING_KEY } from '@/lib/packages';

/** Manager+: replace the box-size list shown on the label screen. */
export async function POST(req: NextRequest) {
  const gate = await requireRole('manager');
  if ('error' in gate) return gate.error;
  const body = await req.json().catch(() => ({}));
  const packages = sanitizePackages(body.packages);

  const { error } = await supabaseAdmin().from('app_settings').upsert({
    key: PACKAGES_SETTING_KEY,
    value: { packages },
    updated_by: gate.staff.id,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, packages });
}
