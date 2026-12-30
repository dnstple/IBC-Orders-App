import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { loadExpectedWeight } from '@/lib/expected-weight-load';

/** Roughly what this order should weigh, for the check on the label screen. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireRole('staff');
  if ('error' in gate) return gate.error;
  const { id } = await ctx.params;
  const { data: order } = await supabaseAdmin().from('orders').select('shopify_order_gid').eq('id', id).maybeSingle();
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  return NextResponse.json({ expected: await loadExpectedWeight(order.shopify_order_gid) });
}
