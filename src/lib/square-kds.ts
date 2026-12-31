/**
 * SERVER ONLY. Puts a ticket on the Fitzrovia kitchen screen. Square has no
 * "send a message", so this is a £0 order holding the real item "Custom
 * Kitchen Request", with a pickup attached, marked paid (that's what releases
 * it to the screen). Worked out and tested in IBC/reporting/kds-messages.
 * Only ever touches orders whose reference starts KDS-MSG-.
 */
const API = 'https://connect.squareup.com';
const FITZROVIA = '09Y967D0AF1NV';
const KITCHEN_REQUEST = 'TEVV4YYTSEMEZP2VVRYMHT5V';
const PREFIX = 'KDS-MSG-';

export const squareConnected = () => Boolean(process.env.SQUARE_ACCESS_TOKEN);

interface SquareOrder {
  id: string; version: number; state: string; location_id: string; reference_id?: string;
  total_money: { amount: number }; fulfillments?: Array<{ uid: string; state: string }>;
}

async function call(method: string, path: string, body?: unknown): Promise<{ order: SquareOrder }> {
  const token = process.env.SQUARE_ACCESS_TOKEN;
  if (!token) throw new Error('Square isn\'t connected');
  const res = await fetch(API + path, {
    method, cache: 'no-store', signal: AbortSignal.timeout(10_000), body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: `Bearer ${token}`, 'Square-Version': '2025-10-16', 'Content-Type': 'application/json' },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json.errors?.[0];
    throw new Error(`Square ${res.status}: ${e?.code ?? ''} ${e?.detail ?? ''}`.trim());
  }
  return json;
}

function order(id: string, title: string, lines: string[]) {
  return {
    location_id: FITZROVIA,
    reference_id: PREFIX + id,
    source: { name: 'IBC Kitchen Messages' },
    line_items: lines.map((note) => ({ catalog_object_id: KITCHEN_REQUEST, quantity: '1', note: note.slice(0, 500) })),
    fulfillments: [{
      type: 'PICKUP', state: 'PROPOSED',
      pickup_details: { recipient: { display_name: title }, schedule_type: 'ASAP', prep_time_duration: 'PT1M', note: 'Cakes to post today' },
    }],
  };
}

/** Asks Square to check a ticket. Creates nothing. */
export const checkKitchenTicket = async (id: string, title: string, lines: string[]) =>
  (await call('POST', '/v2/orders/calculate', { order: order(id, title, lines) })).order;

/** Retry with the SAME id and lines after a failure: Square then never shows it twice. */
export async function sendKitchenTicket(id: string, title: string, lines: string[]): Promise<string> {
  const { order: o } = await call('POST', '/v2/orders', { idempotency_key: `kds-${id}-create`, order: order(id, title, lines) });
  if (o.total_money.amount !== 0) throw new Error(`Square order ${o.id} isn't £0, so it wasn't sent to the kitchen`);
  await call('POST', `/v2/orders/${o.id}/pay`, { idempotency_key: `kds-${id}-pay`, payment_ids: [] });
  return o.id;
}

/** Tidies the £0 order away in Square once the day is over. */
export async function closeKitchenTicket(squareOrderId: string): Promise<void> {
  const { order: o } = await call('GET', `/v2/orders/${squareOrderId}`);
  if (!o.reference_id?.startsWith(PREFIX)) throw new Error('Not a kitchen ticket, so it was left alone');
  if (o.state !== 'OPEN') return;
  await call('PUT', `/v2/orders/${o.id}`, {
    idempotency_key: `kds-close-${o.id}-${o.version}`.slice(0, 190),
    order: { location_id: o.location_id, version: o.version, state: 'COMPLETED', fulfillments: (o.fulfillments ?? []).map((f) => ({ uid: f.uid, state: 'COMPLETED' })) },
  });
}
