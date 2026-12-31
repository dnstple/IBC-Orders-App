import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderRow } from '@/types/db';
import { cakeLines, isCake, type KitchenLine } from '@/lib/kitchen-ticket';

const h = vi.hoisted(() => ({
  setting: { enabled: true } as unknown, orders: [] as Array<Record<string, unknown>>, items: [] as unknown[],
  tickets: [] as Array<Record<string, unknown>>, readError: null as unknown,
  send: vi.fn(), close: vi.fn(), push: vi.fn(), connected: true,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => ({
    from(table: string) {
      let patch: Record<string, unknown> | null = null; let id: unknown; let result: unknown = null;
      const res = () => {
        if (patch) { Object.assign(h.tickets.find((t) => t.id === id)!, patch); return { error: null }; }
        if (result) return result;
        if (table === 'app_settings') return { data: { value: h.setting }, error: null };
        if (table === 'kitchen_tickets') return { data: h.readError ? null : h.tickets.map((t) => ({ ...t })), error: h.readError };
        return { data: table === 'orders' ? h.orders : h.items, error: null };
      };
      const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(res()).then(ok, no) };
      for (const k of ['select', 'in', 'order', 'limit', 'maybeSingle']) q[k] = () => q;
      q.eq = (_: string, v: unknown) => { id = v; return q; };
      q.update = (p: Record<string, unknown>) => { patch = p; return q; };
      q.insert = (r: Record<string, unknown>) => {
        const dup = h.tickets.some((t) => t.id === r.id);
        if (!dup) h.tickets.push({ status: 'sending', square_order_id: null, closed_at: null, ...r });
        result = { error: dup ? { code: '23505' } : null };
        return q;
      };
      return q;
    },
  }),
}));
vi.mock('@/lib/square-kds', () => ({ squareConnected: () => h.connected, sendKitchenTicket: h.send, closeKitchenTicket: h.close }));
vi.mock('@/lib/push', () => ({ sendStaffPush: h.push }));
import { runKitchenTicket } from '@/lib/kitchen-ticket-run';

const line = (order_id: string, title: string, o: Partial<KitchenLine> = {}): KitchenLine => ({ order_id, title, quantity: 1, ...o });
const order = (id: string, o: Record<string, unknown> = {}) => ({
  id, order_number: `#${id}`, internal_status: 'new', fulfillment_method: 'shipping', delivery_option: 'standard', delivery_date: null,
  shopify_created_at: '2027-01-05T15:00:00Z', pickup_requested: false, test: false, cancelled_at: null, shopify_fulfillment_status: 'UNFULFILLED', ...o,
}) as unknown as OrderRow;
const at = (t: string, day = '2027-01-06') => new Date(`${day}T${t}:00Z`);

describe('what the kitchen makes', () => {
  it('knows a cake', () => {
    for (const t of ['Chocolate Cake', 'Caprese Cake Slice', 'Dolce Ricco', 'Dolce Ricco Slice', 'Raspberry Cheesecake', 'Carrot & Walnut Cake', 'Salted Caramel Slice', 'Vegan Cake']) expect([t, isCake(t)]).toEqual([t, true]);
    for (const t of ['Triple Chocolate for Whole Cake', 'Triple Chocolate for Slice', 'Christmas Panettone', 'Panettone Slice', 'Gift Box', 'Cookies', 'Personalised message', 'Chocolate Slabs', 'Truffle Salted Caramel']) expect([t, isCake(t)]).toEqual([t, false]);
  });

  it('adds up the same cake, and keeps written cakes apart', () => {
    const r = cakeLines([order('1'), order('2'), order('3'), order('4')], [
      line('1', 'Chocolate Cake', { quantity: 2 }), line('1', 'Gift Box'),
      line('2', 'Chocolate Cake'), line('2', 'Vegan Cake', { quantity: 2, refunded_quantity: 2 }),
      line('3', 'Dolce Ricco', { properties: [{ name: 'Personalised message', value: 'Happy\nBirthday Mum' }] }),
      line('4', 'Cookies'),
    ]);
    expect(r).toEqual({ orderIds: ['1', '2', '3'], lines: ['3 x Chocolate Cake (#1, #2)', '1 x Dolce Ricco (#3). Write on it: "Happy Birthday Mum"'] });
  });

  it('finds a message that is only on its own line, and puts it on the whole cake', () => {
    const r = cakeLines([order('1')], [line('1', 'Caprese Cake Slice'), line('1', 'Vegan Cake'),
      line('1', 'PERSONALISED MESSAGE', { sku: 'CAK-PER', properties: [{ name: 'Personalised message', value: 'Ciao' }] })]);
    expect(r.lines).toEqual(['1 x Caprese Cake Slice (#1)', '1 x Vegan Cake (#1). Write on it: "Ciao"']);
  });
});

describe('the morning ticket', () => {
  beforeEach(() => {
    Object.assign(h, { setting: { enabled: true }, connected: true, readError: null, tickets: [], orders: [order('1'), order('2')], items: [line('1', 'Chocolate Cake'), line('2', 'Cookies')] });
    h.send.mockReset().mockResolvedValue('SQ1'); h.close.mockReset().mockResolvedValue(undefined); h.push.mockReset();
  });

  it('goes once at 7am, with only the cakes', async () => {
    await runKitchenTicket(at('06:55'));
    expect(h.send).not.toHaveBeenCalled();
    await runKitchenTicket(at('07:00'));
    await runKitchenTicket(at('07:05'));
    expect(h.send.mock.calls).toEqual([['d20270106-1', 'IBC deliveries', ['1 x Chocolate Cake (#1)']]]);
    expect(h.tickets[0]).toMatchObject({ status: 'sent', square_order_id: 'SQ1', order_ids: ['1'] });
  });

  it('a cake ordered before 10am goes on a second ticket; one after waits a day', async () => {
    await runKitchenTicket(at('07:00'));
    h.orders.push(order('3', { shopify_created_at: '2027-01-06T09:30:00Z' }), order('4', { shopify_created_at: '2027-01-06T10:30:00Z' }));
    h.items = [line('3', 'Vegan Cake')];
    await runKitchenTicket(at('09:35'));
    expect(h.send.mock.calls[1]).toEqual(['d20270106-2', 'IBC deliveries', ['1 x Vegan Cake (#3)']]);
    h.items = [line('4', 'Dolce Ricco')];
    await runKitchenTicket(at('10:35'));
    expect(h.send).toHaveBeenCalledTimes(2);
    await runKitchenTicket(at('07:00', '2027-01-07'));
    // Orders 1 and 3 are late now, but the kitchen already knows about them.
    expect(h.send.mock.calls[2]).toEqual(['d20270107-1', 'IBC deliveries', ['1 x Dolce Ricco (#4)']]);
  });

  it('sends nothing with no cakes, when off, when Square is missing or when history cannot be read', async () => {
    h.items = [line('1', 'Gift Box')];
    await runKitchenTicket(at('07:00'));
    h.items = [line('1', 'Chocolate Cake')];
    h.setting = null; await runKitchenTicket(at('07:00'));
    h.setting = { enabled: true }; h.connected = false; await runKitchenTicket(at('07:00'));
    h.connected = true; h.readError = new Error('down');
    await expect(runKitchenTicket(at('07:00'))).rejects.toThrow('down');
    expect(h.send).not.toHaveBeenCalled();
  });

  it('retries the same ticket word for word, and tells staff from 8am', async () => {
    h.send.mockRejectedValueOnce(new Error('Square 500')).mockRejectedValueOnce(new Error('Square 500'));
    await runKitchenTicket(at('07:00'));
    expect(h.push).not.toHaveBeenCalled();
    h.items = [line('1', 'Chocolate Cake', { quantity: 5 })];
    await runKitchenTicket(at('08:00'));
    expect(h.push).toHaveBeenCalledTimes(1);
    await runKitchenTicket(at('08:05'));
    expect(new Set(h.send.mock.calls.map((c) => JSON.stringify(c))).size).toBe(1);
    expect(h.tickets).toHaveLength(1);
    expect(h.tickets[0].status).toBe('sent');
  });

  it('tidies the order away in Square after 7pm, once', async () => {
    await runKitchenTicket(at('07:00'));
    await runKitchenTicket(at('19:00'));
    await runKitchenTicket(at('19:05'));
    expect(h.close.mock.calls).toEqual([['SQ1']]);
  });
});
