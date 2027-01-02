'use client';

import { useState } from 'react';
import type { AllergenCheck, CheckKind } from '@/lib/allergen-checks';

const GROUPS: Array<{ kind: CheckKind; title: string; note: string; box: string }> = [
  { kind: 'untold', title: 'Check these first', note: 'The product says it contains something that customers aren\'t told about. One of the two lists is wrong.', box: 'border-red-300 bg-red-50' },
  { kind: 'product', title: 'Main list needs updating', note: 'Customers see the fuller list, but the product\'s main list is missing something.', box: 'border-amber-300 bg-amber-50' },
  { kind: 'option', title: 'Probably right', note: 'Only some options leave it out, as dark chocolate does with milk.', box: 'border-stone-200 bg-white' },
  { kind: 'none', title: 'No allergens listed', note: 'Fine for cups and clothing. Food and drink should have a list.', box: 'border-stone-200 bg-white' },
];

const small = 'min-h-11 shrink-0 rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium hover:border-cocoa-500 disabled:opacity-60';

export function AllergenChecks({ initial, orders }: { initial: AllergenCheck[] | null; orders: string[] }) {
  const [checks, setChecks] = useState(initial ?? []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function mark(c: AllergenCheck, reviewed: boolean) {
    setBusy(c.id);
    setError(null);
    const res = await fetch('/api/admin/allergens', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.id, fingerprint: reviewed ? c.fingerprint : null }),
    }).catch(() => null);
    if (res?.ok) setChecks((all) => all.map((x) => (x.id === c.id ? { ...x, reviewed } : x)));
    else setError((await res?.json().catch(() => null))?.error ?? 'Couldn\'t save that. Try again.');
    setBusy(null);
  }

  const row = (c: AllergenCheck, box: string) => (
    <li key={c.id} className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4 ${box}`}>
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-semibold">{c.title}</p>
        {c.notes.map((n) => <p key={n} className="mt-1 text-sm text-stone-700">{n}</p>)}
      </div>
      <button type="button" disabled={busy !== null} onClick={() => void mark(c, !c.reviewed)} className={small}>
        {c.reviewed ? 'Put back' : 'This is right'}
      </button>
    </li>
  );
  const open = checks.filter((c) => !c.reviewed);
  const done = checks.filter((c) => c.reviewed);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold">Allergen checks</h1>
        <p className="mt-1 text-sm text-stone-600">
          Read live from Shopify. Fix a wrong list in Shopify and it goes from here. If it&apos;s correct, press &ldquo;This is right&rdquo; and it stays away until the lists change.
        </p>
      </header>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!initial && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">Couldn&apos;t read the products from Shopify. Refresh the page to try again.</p>}
      {initial && open.length === 0 && <p className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">✓ Nothing to check.</p>}
      {GROUPS.map((g) => {
        const mine = open.filter((c) => c.kind === g.kind);
        return mine.length > 0 && (
          <section key={g.kind}>
            <h2 className="font-semibold">{g.title} ({mine.length})</h2>
            <p className="text-sm text-stone-600">{g.note}</p>
            <ul className="mt-3 space-y-2">{mine.map((c) => row(c, g.box))}</ul>
          </section>
        );
      })}
      {orders.length > 0 && (
        <section>
          <h2 className="font-semibold">Recent orders ({orders.length})</h2>
          <ul className="mt-3 space-y-2">{orders.map((o) => <li key={o} className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">{o}</li>)}</ul>
        </section>
      )}
      {done.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-stone-600">Marked as right ({done.length})</summary>
          <ul className="mt-2 space-y-2">{done.map((c) => row(c, 'border-stone-200 bg-white'))}</ul>
        </details>
      )}
    </div>
  );
}
