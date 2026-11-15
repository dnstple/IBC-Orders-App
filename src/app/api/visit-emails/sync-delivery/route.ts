import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { syncDeliveryFromResend } from '@/lib/visit-emails/delivery-sync';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Admin only: ask Resend for the latest status of recent sent emails (fills Delivered/Opened if the webhook missed them). */
export async function POST() {
  const gate = await requireRole('admin');
  if ('error' in gate) return gate.error;
  const r = await syncDeliveryFromResend();
  return NextResponse.json(r, { status: r.error && r.checked === 0 ? 502 : 200 });
}
