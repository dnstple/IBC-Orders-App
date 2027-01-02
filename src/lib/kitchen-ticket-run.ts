import { supabaseAdmin } from '@/lib/supabase/admin';
import type { OrderRow } from '@/types/db';
import { formatLondonTime, londonDateKey } from '@/lib/dates';
import {
  groupLines, groupsToTell, KITCHEN_KEY, kitchenDayOver, kitchenHours, kitchenOn, ticketId,
  type KitchenLine, type KitchenTicket,
} from '@/lib/kitchen-ticket';
import { closeKitchenTicket, sendKitchenTicket, squareConnected } from '@/lib/square-kds';
import { sendStaffPush } from '@/lib/push';

/** SERVER ONLY. Tells the kitchen screen about today's cakes, once per order. Safe to run as often as you like. */
export async function runKitchenTicket(now = new Date()): Promise<{ sent: number }> {
  if (!squareConnected()) return { sent: 0 };
  const db = supabaseAdmin();
  const { data: setting } = await db.from('app_settings').select('value').eq('key', KITCHEN_KEY).maybeSingle();
  if (!kitchenOn(setting?.value)) return { sent: 0 };

  const today = londonDateKey(now);
  const { data, error } = await db.from('kitchen_tickets').select('*').order('created_at', { ascending: false }).limit(500);
  if (error) throw error; // never guess: without the history, everything would be sent again
  const tickets = (data ?? []) as KitchenTicket[];

  if (!kitchenHours(now)) {
    for (const t of tickets.filter((x) => x.status === 'sent' && !x.closed_at && x.square_order_id && (x.day < today || kitchenDayOver(now))).slice(0, 10)) {
      await closeKitchenTicket(t.square_order_id!)
        .then(() => db.from('kitchen_tickets').update({ closed_at: now.toISOString() }).eq('id', t.id))
        .catch((err) => console.error('[kitchen] could not close', t.id, err));
    }
    return { sent: 0 };
  }

  // Anything that didn't get through goes again first, word for word.
  const todo = tickets.filter((t) => t.day === today && t.status !== 'sent').map((t) => ({ id: t.id, title: t.title, lines: t.lines }));

  const { data: orders, error: e1 } = await db.from('orders').select('*').in('internal_status', ['new', 'acknowledged', 'preparing']).limit(500);
  if (e1) throw e1;
  const groups = groupsToTell((orders ?? []) as OrderRow[], tickets, now);
  if (groups.length) {
    const ids = groups.flatMap((g) => g.sections.flatMap((x) => x.orders.map((o) => o.id)));
    const { data: items, error: e2 } = await db.from('order_line_items')
      .select('order_id, title, sku, quantity, refunded_quantity, properties').in('order_id', ids);
    if (e2) throw e2;
    let seq = Math.max(0, ...tickets.filter((t) => t.day === today).map((t) => t.seq));
    for (const g of groups) {
      const cakes = groupLines(g, (items ?? []) as KitchenLine[]);
      if (!cakes.lines.length) continue;
      seq += 1;
      const id = ticketId(today, seq);
      // Written down before it's sent. If two runs overlap, only one can take the number, and the other stops here.
      const { error: taken } = await db.from('kitchen_tickets').insert({ id, day: today, seq, title: g.title, order_ids: cakes.orderIds, lines: cakes.lines });
      if (taken && taken.code !== '23505') throw taken;
      if (taken) break;
      todo.push({ id, title: g.title, lines: cakes.lines });
    }
  }

  let sent = 0;
  for (const t of todo) {
    try {
      const squareId = await sendKitchenTicket(t.id, t.title, t.lines);
      await db.from('kitchen_tickets').update({ status: 'sent', square_order_id: squareId, sent_at: now.toISOString(), error: null }).eq('id', t.id);
      sent += 1;
    } catch (err) {
      console.error('[kitchen]', t.id, err);
      await db.from('kitchen_tickets').update({ status: 'failed', error: err instanceof Error ? err.message : String(err) }).eq('id', t.id);
      if (formatLondonTime(now) >= '08:00') {
        await sendStaffPush({
          heading: 'Cakes aren\'t on the kitchen screen',
          message: 'The app couldn\'t send some cakes to the kitchen screen. Tell the kitchen from the order slips. The app will keep trying.',
          url: `${process.env.NEXT_PUBLIC_APP_URL ?? ''}/sheet`,
          dedupeKey: `kitchen_failed:${today}`, // once a day
          kind: 'kitchen_failed',
        });
      }
    }
  }
  return { sent };
}
