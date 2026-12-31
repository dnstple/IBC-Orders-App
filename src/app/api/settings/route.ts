import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/permissions';
import { squareConnected } from '@/lib/square-kds';
import { supabaseAdmin } from '@/lib/supabase/admin';

/** Manager+: update operational settings (escalation + reminder timings). */
export async function POST(req: NextRequest) {
  const gate = await requireRole('manager');
  if ('error' in gate) return gate.error;
  const body = await req.json().catch(() => ({}));

  const clamp = (v: unknown, def: number) => Math.min(Math.max(Number(v) || def, 1), 1440);
  const clampHour = (v: unknown, def: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 0), 23) : def;
  };
  const db = supabaseAdmin();
  // Only rewrite the alert/reminder rows when they were actually sent —
  // saving the sync interval alone used to reset them all to defaults.
  const hasTimings = body.dashboard_repeat_minutes != null || body.pickup_lead_minutes != null;
  const rows: Array<{ key: string; value: Record<string, unknown>; updated_by: string }> = !hasTimings ? [] : [
    {
      key: 'escalation',
      value: {
        dashboard_repeat_minutes: clamp(body.dashboard_repeat_minutes, 2),
        push_repeat_minutes: clamp(body.push_repeat_minutes, 5),
        manager_escalation_minutes: clamp(body.manager_escalation_minutes, 15),
        manager_escalation_enabled: Boolean(body.manager_escalation_enabled),
        working_start_hour: clampHour(body.working_start_hour, 9),
        working_end_hour: clampHour(body.working_end_hour, 22),
      },
      updated_by: gate.staff.id,
    },
    {
      key: 'reminders',
      value: {
        pickup_lead_minutes: clamp(body.pickup_lead_minutes, 60),
        delivery_lead_minutes: clamp(body.delivery_lead_minutes, 60),
      },
      updated_by: gate.staff.id,
    },
  ];
  // Auto-resync interval lives inside sync_state so the reconcile lock and
  // interval are updated atomically.
  if (body.sync_interval_minutes != null) {
    const { data: current } = await db.from('app_settings').select('value').eq('key', 'sync_state').maybeSingle();
    rows.push({
      key: 'sync_state',
      value: { ...(current?.value ?? {}), interval_minutes: clamp(body.sync_interval_minutes, 3) },
      updated_by: gate.staff.id,
    });
  }
  if (typeof body.auto_slips_enabled === 'boolean') {
    rows.push({ key: 'auto_slips', value: { enabled: body.auto_slips_enabled }, updated_by: gate.staff.id });
  }
  if (typeof body.kitchen_ticket_enabled === 'boolean') {
    if (body.kitchen_ticket_enabled && !squareConnected()) {
      return NextResponse.json({ error: 'Square isn\'t connected to this app yet.' }, { status: 409 });
    }
    rows.push({ key: 'kitchen_ticket', value: { enabled: body.kitchen_ticket_enabled }, updated_by: gate.staff.id });
  }
  if (rows.length === 0) return NextResponse.json({ ok: true });
  const { error } = await db.from('app_settings').upsert(rows);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
