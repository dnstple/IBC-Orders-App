import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { ALLERGEN_REVIEWS_KEY, checkProducts, type AllergenCheck } from '@/lib/allergen-checks';
import { loadCheckProducts } from '@/lib/allergen-checks-load';
import { AllergenChecks } from '@/components/AllergenChecks';

export const dynamic = 'force-dynamic';

/** Products whose allergen lists disagree, for an admin to put right. Never shown on orders. */
export default async function AllergensPage() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = await supabase.from('staff_profiles').select('role, is_active').eq('id', user!.id).single();
  if (me?.role !== 'admin' || !me.is_active) redirect('/pickups');

  const db = supabaseAdmin();
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [{ data: reviews }, { data: jobs }, products] = await Promise.all([
    db.from('app_settings').select('value').eq('key', ALLERGEN_REVIEWS_KEY).maybeSingle(),
    db.from('print_jobs').select('order_number, allergen_notes').neq('allergen_notes', '[]').gte('created_at', since).order('created_at', { ascending: false }).limit(50),
    loadCheckProducts().catch((err) => { console.error('[allergens]', err); return null; }),
  ]);
  const checks: AllergenCheck[] | null = products && checkProducts(products, (reviews?.value ?? {}) as Record<string, string>);
  const orders = [...new Set((jobs ?? []).flatMap((j) => ((j.allergen_notes ?? []) as string[]).map((n) => `${j.order_number}: ${n}`)))];
  return <AllergenChecks initial={checks} orders={orders} />;
}
