'use client';

import type { OrderRow } from '@/types/db';
import { autoSlipDay, type SlipState } from '@/lib/auto-slips';
import { formatLondonDate, formatLondonTime, londonDateKey } from '@/lib/dates';
import { shipDayLabel } from '@/lib/ship-by';

/** "today at 07:01" / "Wed 30 Dec at 07:01" */
function when(iso: string) {
  const d = new Date(iso);
  return `${londonDateKey(d) === londonDateKey(new Date()) ? 'today' : formatLondonDate(d)} at ${formatLondonTime(d)}`;
}

/** The large banner above an order's buttons: has the slip come out yet? */
export function SlipBanner(p: { order: OrderRow; state: SlipState; autoOn: boolean }) {
  const check = p.state.kind === 'printed' && !p.state.changed ? p.state.warnings : [];
  return (
    <>
      <SlipStatusBox {...p} />
      {check.length > 0 && (
        <div role="alert" className="rounded-xl border-2 border-red-500 bg-red-50 px-5 py-4 text-red-900">
          <p className="text-lg font-bold">Check before packing</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-base">{check.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}
    </>
  );
}

function SlipStatusBox({ order, state, autoOn }: { order: OrderRow; state: SlipState; autoOn: boolean }) {
  const box = 'rounded-xl border-2 px-5 py-4';
  if (state.kind === 'printed' && state.changed) {
    return (
      <div role="status" className={`${box} border-amber-400 bg-amber-50 text-amber-950`}>
        <p className="text-lg font-bold">⚠ Order changed since the slip printed</p>
        <p className="text-base">Throw the old slip away and reprint it. It printed {when(state.at)}.</p>
      </div>
    );
  }
  if (state.kind === 'printed') {
    return (
      <div role="status" className={`${box} border-emerald-600 bg-emerald-50 text-emerald-900`}>
        <p className="text-lg font-bold">✓ Order slip already printed</p>
        <p className="text-base">Printed {state.auto ? 'automatically ' : ''}at the shop {when(state.at)}.</p>
      </div>
    );
  }
  if (state.kind === 'printing') {
    return (
      <div role="status" className={`${box} border-sky-300 bg-sky-50 text-sky-900`}>
        <p className="text-lg font-bold">Order slip is on its way to the shop printer</p>
      </div>
    );
  }
  const day = autoOn ? autoSlipDay(order) : null;
  if (state.kind === 'missed') {
    return (
      <div role="alert" className={`${box} border-red-500 bg-red-50 text-red-900`}>
        <p className="text-lg font-bold">Order slip didn&apos;t print</p>
        <p className="text-base">{state.error ?? 'The shop printer didn\'t answer.'}{day && ' The app will keep trying.'}</p>
      </div>
    );
  }
  if (!day) return null;
  const today = day === londonDateKey(new Date());
  return (
    <p className="rounded-xl bg-stone-100 px-5 py-3 text-base text-stone-700">
      {today && formatLondonTime(new Date()) >= '07:00'
        ? 'The order slip will print by itself in the next few minutes.'
        : <>The order slip will print by itself at <b>7am {today ? 'today' : `on ${shipDayLabel(day)}`}</b>.</>}
    </p>
  );
}

/** The same thing in a few words, for tiles and the day's sheet. */
export function SlipTag({ state }: { state: SlipState }) {
  if (state.kind === 'none') return null;
  const [text, colour] =
    state.kind === 'printed' && state.changed ? ['Order changed: reprint slip', 'bg-amber-100 text-amber-950 ring-amber-400']
      : state.kind === 'printed' && state.warnings.length > 0 ? ['Slip printed: check it', 'bg-red-50 text-red-900 ring-red-400']
      : state.kind === 'printed' ? ['✓ Slip printed', 'bg-emerald-50 text-emerald-800 ring-emerald-300']
      : state.kind === 'printing' ? ['Slip printing', 'bg-sky-50 text-sky-800 ring-sky-300']
        : ['Slip didn\'t print', 'bg-red-600 text-white ring-red-600'];
  return <span className={`inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 ${colour}`}>{text}</span>;
}
