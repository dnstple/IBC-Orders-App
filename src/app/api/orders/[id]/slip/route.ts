import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { loadOrderSlip, SlipError } from '@/lib/order-slip-load';
import { renderSlipHtml } from '@/lib/order-slip-html';

/** The order's "YOUR ORDER" packing slip: print-ready 4×6 HTML plus any allergen warnings for staff. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireRole('staff');
  if ('error' in gate) return gate.error;
  const { id } = await ctx.params;

  try {
    const slip = await loadOrderSlip(id);
    const html = renderSlipHtml(slip, { fontBase: `${req.nextUrl.origin}/fonts` });
    return NextResponse.json(
      { html, warnings: slip.staffWarnings },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (err) {
    if (err instanceof SlipError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
