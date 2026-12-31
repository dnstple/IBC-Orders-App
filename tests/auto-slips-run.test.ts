import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The 7am run end to end, with the database, printer and notifications played by stand-ins. */
const h = vi.hoisted(() => ({
  setting: null as unknown, station: { id: 'mac' } as { id: string } | null, jobsError: null as unknown,
  orders: [] as Array<Record<string, unknown>>, jobs: [] as Array<Record<string, unknown>>, print: vi.fn(), push: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => ({
    from(table: string) {
      const res = () => table === 'app_settings' ? { data: h.setting ? { value: h.setting } : null, error: null }
        : table === 'orders' ? { data: h.orders, error: null } : { data: h.jobsError ? null : h.jobs, error: h.jobsError };
      const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(res()).then(ok) };
      for (const k of ['select', 'eq', 'in', 'order', 'limit', 'maybeSingle']) q[k] = () => q;
      return q;
    },
  }),
}));
vi.mock('@/lib/print-station', () => ({ activeStation: async () => h.station, JustPrintedError: class extends Error {} }));
vi.mock('@/lib/print-slip', () => ({ printSlipAtShop: h.print }));
vi.mock('@/lib/push', () => ({ sendStaffPush: h.push }));
import { runAutoSlips } from '@/lib/auto-slips-run';

const at = (t: string) => new Date(`2027-01-06T${t}:00Z`);
const order = (id: string) => ({
  id, order_number: id, internal_status: 'new', fulfillment_method: 'shipping', delivery_option: 'standard', delivery_date: null,
  shopify_created_at: '2027-01-05T15:00:00Z', pickup_requested: false, test: false, cancelled_at: null, shopify_fulfillment_status: 'UNFULFILLED',
});

beforeEach(() => {
  h.setting = null; h.station = { id: 'mac' }; h.jobsError = null; h.jobs = []; h.orders = [order('a'), order('b')];
  h.push.mockReset();
  h.print.mockReset().mockImplementation(async ({ orderId }: { orderId: string }) => {
    h.jobs.push({ order_id: orderId, status: 'printed', auto: true, items_key: null, error: null, created_at: at('07:00').toISOString(), finished_at: at('07:01').toISOString() });
  });
});

describe('the morning run', () => {
  it('prints each slip once, however often it runs', async () => {
    expect((await runAutoSlips(at('06:55'))).sent).toBe(0);
    expect(await runAutoSlips(at('07:00'))).toEqual({ sent: 2, failed: 0, left: 0 });
    expect((await runAutoSlips(at('07:05'))).sent).toBe(0);
    expect(h.print).toHaveBeenCalledTimes(2);
    expect(h.print).toHaveBeenCalledWith({ orderId: 'a', stationId: 'mac', staff: null });
  });
  it('does nothing when switched off or with no printer connected', async () => {
    h.setting = { enabled: false };
    await runAutoSlips(at('08:30'));
    h.setting = null; h.station = null;
    await runAutoSlips(at('08:30'));
    expect(h.print).not.toHaveBeenCalled();
  });
  it('prints nothing if it cannot read what already printed', async () => {
    h.jobsError = new Error('down');
    await expect(runAutoSlips(at('07:00'))).rejects.toThrow();
    expect(h.print).not.toHaveBeenCalled();
  });
  it('one bad order does not stop the rest, and staff hear about it from 8am', async () => {
    const good = h.print.getMockImplementation()!;
    h.print.mockImplementation(async (p: { orderId: string }) => { if (p.orderId === 'a') throw new Error('bad'); return good(p); });
    expect(await runAutoSlips(at('07:00'))).toEqual({ sent: 1, failed: 1, left: 0 });
    expect(h.push).not.toHaveBeenCalled();
    await runAutoSlips(at('08:00'));
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.push.mock.calls[0][0].message).toMatch(/^1 order slip is waiting/);
  });
});
