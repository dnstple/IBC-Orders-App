import { supabaseAdmin } from '@/lib/supabase/admin';
import type { OrderRow } from '@/types/db';
import { AUTO_SLIPS_KEY, autoSlipsOn, slipsNotPrinting, slipsToPrint, type SlipJob } from '@/lib/auto-slips';
import { activeStation, JustPrintedError } from '@/lib/print-station';
import { printSlipAtShop } from '@/lib/print-slip';
import { formatLondonTime, londonDateKey } from '@/lib/dates';
import { sendStaffPush } from '@/lib/push';

/** Staff are in by 8. A printer still off at 7:10 isn't worth waking anyone for. */
const TELL_STAFF_FROM = '08:00';
const TIME_LIMIT_MS = 45_000; // anything left goes on the next run, 5 minutes later

/** SERVER ONLY. Sends today's slips to the shop printer. Safe to run as often as you like. */
export async function runAutoSlips(now = new Date()): Promise<{ sent: number; failed: number; left: number }> {
  const none = { sent: 0, failed: 0, left: 0 };
  const db = supabaseAdmin();
  const [{ data: setting }, station] = await Promise.all([
    db.from('app_settings').select('value').eq('key', AUTO_SLIPS_KEY).maybeSingle(),
    activeStation(),
  ]);
  if (!station || !autoSlipsOn(setting?.value)) return none;

  const { data: orders, error } = await db.from('orders').select('*')
    .in('internal_status', ['new', 'acknowledged', 'preparing']).limit(500);
  if (error) throw error;
  const rows = (orders ?? []) as OrderRow[];
  const { data: jobs, error: jobsError } = await db.from('print_jobs')
    .select('order_id, status, auto, items_key, error, created_at, finished_at')
    .eq('kind', 'slip').order('created_at', { ascending: false }).limit(1000);
  if (jobsError) throw jobsError; // never guess: without the history, everything would print again
  const history = (jobs ?? []) as SlipJob[];

  const todo = slipsToPrint(rows, history, now);
  const started = Date.now();
  let sent = 0;
  let failed = 0;
  const broken = new Set<string>(); // a slip that couldn't be made leaves no print job behind
  for (const o of todo) {
    if (Date.now() - started > TIME_LIMIT_MS) break;
    try {
      await printSlipAtShop({ orderId: o.id, stationId: station.id, staff: null });
      sent += 1;
    } catch (err) {
      if (err instanceof JustPrintedError) continue;
      broken.add(o.id);
      failed += 1; // tried again on the next run
      console.error('[auto slips]', o.order_number, err);
    }
  }

  const late = new Set([...slipsNotPrinting(rows, history, now).map((o) => o.id), ...broken]);
  if (late.size > 0 && formatLondonTime(now) >= TELL_STAFF_FROM) {
    await sendStaffPush({
      heading: 'Order slips aren\'t printing',
      message: `${late.size} order slip${late.size === 1 ? ' is' : 's are'} waiting. Check the label printer and the shop Mac are switched on. They'll print by themselves once it's working.`,
      url: `${process.env.NEXT_PUBLIC_APP_URL ?? ''}/sheet`,
      dedupeKey: `auto_slips_stuck:${londonDateKey(now)}`, // once a day
      kind: 'auto_slips_stuck',
    });
  }
  return { sent, failed, left: todo.length - sent - failed };
}
