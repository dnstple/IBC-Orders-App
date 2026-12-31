import { describe, it, expect } from 'vitest';
import type { OrderRow } from '@/types/db';
import { autoSlipDay, itemsKey, itemsKeysByOrder, slipsForToday, slipsNotPrinting, slipsToPrint, slipState, type SlipJob } from '@/lib/auto-slips';

// Wed 6 Jan 2027, London = UTC.
const at = (time: string, day = '2027-01-06') => new Date(`${day}T${time}:00Z`);
const order = (id: string, o: Partial<OrderRow> = {}) => ({
  id, order_number: id, internal_status: 'new', fulfillment_method: 'shipping', delivery_option: 'standard', delivery_date: null,
  shopify_created_at: '2027-01-05T15:00:00Z', pickup_requested: false, test: false, cancelled_at: null, shopify_fulfillment_status: 'UNFULFILLED', ...o,
}) as OrderRow;
const job = (order_id: string, status: SlipJob['status'], time: string, o: Partial<SlipJob> = {}): SlipJob => ({
  order_id, status, auto: true, items_key: null, error: null, created_at: at(time).toISOString(),
  finished_at: ['queued', 'printing'].includes(status) ? null : at(time).toISOString(), ...o,
});
const ids = (xs: OrderRow[]) => xs.map((o) => o.id);

describe('which slips print by themselves', () => {
  it('everything to post today, late first, and nothing for another day', () => {
    const all = [
      order('today'),
      order('late', { shopify_created_at: '2027-01-04T15:00:00Z' }),
      order('arrives-tomorrow', { delivery_option: 'scheduled', delivery_date: '2027-01-07' }),
      order('next-week', { delivery_option: 'scheduled', delivery_date: '2027-01-14' }),
      order('pickup', { fulfillment_method: 'pickup', pickup_requested: true }),
      order('packed', { internal_status: 'packed' }),
      order('cancelled', { internal_status: 'cancelled', cancelled_at: '2027-01-05T16:00:00Z' }),
      order('courier', { delivery_option: 'sameday', delivery_date: '2027-01-06', shopify_fulfillment_status: 'FULFILLED' }),
    ];
    expect(ids(slipsForToday(all, at('07:00')))).toEqual(['courier', 'late', 'today', 'arrives-tomorrow']);
  });

  it('starts at 7am and stops in the evening', () => {
    expect(slipsToPrint([order('a')], [], at('06:59'))).toEqual([]);
    expect(ids(slipsToPrint([order('a')], [], at('07:00')))).toEqual(['a']);
    expect(slipsToPrint([order('a')], [], at('19:00'))).toEqual([]);
  });

  it('7am is London time in summer too', () => {
    const o = order('a', { shopify_created_at: '2027-07-06T15:00:00Z' });
    expect(slipsToPrint([o], [], at('05:59', '2027-07-07'))).toEqual([]);
    expect(ids(slipsToPrint([o], [], at('06:00', '2027-07-07')))).toEqual(['a']);
  });

  it('an order before 10am prints today; after 10am it waits for the next posting day', () => {
    const before = order('before', { shopify_created_at: '2027-01-06T09:58:00Z' });
    const after = order('after', { shopify_created_at: '2027-01-06T10:02:00Z' });
    expect(ids(slipsToPrint([before, after], [], at('10:05')))).toEqual(['before']);
    expect(ids(slipsToPrint([after], [], at('07:00', '2027-01-07')))).toEqual(['after']);
  });

  it('Saturday\'s and Sunday\'s orders wait for Monday', () => {
    const o = order('a', { shopify_created_at: '2027-01-09T14:00:00Z' });
    expect(slipsToPrint([o], [], at('09:00', '2027-01-10'))).toEqual([]);
    expect(ids(slipsToPrint([o], [], at('07:00', '2027-01-11')))).toEqual(['a']);
  });
});

describe('never twice, always once', () => {
  it('leaves slips that printed (by hand or not) or are on their way', () => {
    const all = ['auto', 'hand', 'queued', 'printing', 'none'].map((id) => order(id));
    const jobs = [job('auto', 'printed', '07:01'), job('hand', 'printed', '06:30', { auto: false }), job('queued', 'queued', '07:00'), job('printing', 'printing', '07:00')];
    expect(ids(slipsToPrint(all, jobs, at('07:05')))).toEqual(['none']);
  });

  it('with the printer off, tries one every 10 minutes, then sends the rest once it works', () => {
    const all = ['a', 'b', 'c'].map((id) => order(id));
    const stuck = [job('a', 'stuck', '07:01'), job('b', 'stuck', '07:02'), job('c', 'stuck', '07:03')];
    expect(slipsToPrint(all, stuck, at('07:10'))).toEqual([]);
    expect(ids(slipsToPrint(all, stuck, at('07:15')))).toEqual(['a']);
    // a failed again, so another order gets its turn
    expect(ids(slipsToPrint(all, [...stuck, job('a', 'stuck', '07:16')], at('07:30')))).toEqual(['b']);
    expect(slipsToPrint(all, [...stuck, job('b', 'queued', '07:30')], at('07:45'))).toEqual([]);
    expect(ids(slipsToPrint(all, [...stuck, job('b', 'printed', '09:01')], at('09:05')))).toEqual(['a', 'c']);
  });

  it('prints again after the Mac was off so long that the slip was cancelled', () => {
    expect(ids(slipsToPrint([order('a')], [job('a', 'expired', '07:00')], at('09:00')))).toEqual(['a']);
  });

  it('says which are waiting too long', () => {
    const all = ['a', 'b', 'c'].map((id) => order(id));
    const jobs = [job('a', 'queued', '07:00'), job('b', 'stuck', '07:00'), job('b', 'printed', '07:20')];
    expect(slipsNotPrinting(all, jobs, at('07:05'))).toEqual([]);
    expect(ids(slipsNotPrinting(all, jobs, at('08:00')))).toEqual(['a']);
  });
});

describe('what the order page says', () => {
  it('printed, changed, printing, missed', () => {
    expect(slipState([])).toEqual({ kind: 'none' });
    expect(slipState([job('a', 'stuck', '07:00', { error: 'No labels' })])).toEqual({ kind: 'missed', error: 'No labels' });
    const printed = job('a', 'printed', '07:05', { items_key: 'k1' });
    expect(slipState([printed, job('a', 'stuck', '07:10')], 'k1')).toMatchObject({ kind: 'printed', changed: false, auto: true });
    expect(slipState([printed], 'k2')).toMatchObject({ kind: 'printed', changed: true });
    expect(slipState([printed, job('a', 'queued', '08:00')], 'k2')).toEqual({ kind: 'printing' });
    expect(slipState([printed, job('a', 'printed', '08:01', { items_key: 'k2' })], 'k2')).toMatchObject({ changed: false });
  });

  it('keeps what staff must check, such as missing allergens', () => {
    expect(slipState([job('a', 'printed', '07:05', { warnings: ['No allergens'] })])).toMatchObject({ warnings: ['No allergens'] });
    expect(slipState([job('a', 'printed', '07:05')])).toMatchObject({ warnings: [] });
  });

  it('knows the day a slip will print', () => {
    expect(autoSlipDay(order('a'), at('06:00'))).toBe('2027-01-06');
    expect(autoSlipDay(order('a', { delivery_option: 'scheduled', delivery_date: '2027-01-14' }), at('09:00'))).toBe('2027-01-13');
    expect(autoSlipDay(order('a', { internal_status: 'packed' }), at('06:00'))).toBeNull();
    expect(autoSlipDay(order('a', { pickup_requested: true }), at('06:00'))).toBeNull();
  });

  it('keys each order by its own items', () => {
    const l = { order_id: 'a', title: 'Cake', quantity: 1 };
    expect(itemsKeysByOrder([l, { ...l, order_id: 'b', quantity: 2 }])).toEqual({ a: itemsKey([l]), b: itemsKey([{ ...l, quantity: 2 }]) });
  });

  it('the fingerprint follows items, not their order', () => {
    const a = { title: 'Cake', variant_title: null, quantity: 1, properties: [{ name: 'Personalised message', value: 'Hi' }] };
    const b = { title: 'Bar', variant_title: 'Milk', quantity: 2 };
    expect(itemsKey([a, b])).toBe(itemsKey([b, a]));
    expect(itemsKey([a, b])).not.toBe(itemsKey([a, { ...b, refunded_quantity: 1 }]));
    expect(itemsKey([a])).not.toBe(itemsKey([{ ...a, properties: [{ name: 'Personalised message', value: 'Ho' }] }]));
    expect(itemsKey([a])).toBe(itemsKey([a, { ...b, refunded_quantity: 2 }]));
  });
});
