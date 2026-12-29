import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { LabelError, loadLabelPdf } from '@/lib/label-pdf-load';

/** The order's purchased label, served from this app's own origin so the browser can print it. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireRole('staff');
  if ('error' in gate) return gate.error;
  const { id } = await ctx.params;

  try {
    const { orderNumber, bytes } = await loadLabelPdf(id);
    return new NextResponse(bytes as Uint8Array<ArrayBuffer>, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="label-${orderNumber.replace(/[^\w-]/g, '')}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    if (err instanceof LabelError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
