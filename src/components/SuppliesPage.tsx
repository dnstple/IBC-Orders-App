'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { sanitizePackages, boxBadge, PACKAGES_SETTING_KEY, type SavedPackage } from '@/lib/packages';
import { BOX_TYPES, SUPPLIES_EVENT, SUPPLY_LABELS, supplyText, type SupplyKind, type SupplyRequestRow } from '@/lib/supplies';
import { formatLondonFull } from '@/lib/dates';
import { toast } from '@/components/Toaster';

const CHOICES: SupplyKind[] = ['paper', 'box', 'tape', 'custom'];

const EMPTY = { size: '', otherSize: '', type: '', note: '' };

/** Running low? Staff ask here, managers are notified, and anyone can tick it off when it arrives. */
export function SuppliesPage() {
  const [rows, setRows] = useState<SupplyRequestRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [boxes, setBoxes] = useState<SavedPackage[]>([]);
  const [kind, setKind] = useState<SupplyKind | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabaseBrowser().from('supply_requests').select('*')
      .order('created_at', { ascending: false }).limit(60);
    setFailed(Boolean(e));
    if (!e) setRows((data ?? []) as SupplyRequestRow[]);
  }, []);

  useEffect(() => {
    void load();
    supabaseBrowser().from('app_settings').select('value').eq('key', PACKAGES_SETTING_KEY).maybeSingle()
      .then(({ data }) => setBoxes(sanitizePackages(data?.value)));
    const onFocus = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => document.removeEventListener('visibilitychange', onFocus);
  }, [load]);

  function pick(k: SupplyKind) {
    setKind(kind === k ? null : k);
    setForm(EMPTY);
    setError(null);
  }

  async function send(method: 'POST' | 'PATCH', body: unknown): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/supplies', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'That didn\'t save. Try again.');
      await load();
      window.dispatchEvent(new Event(SUPPLIES_EVENT));
      return true;
    } catch (e) {
      const message = e instanceof TypeError ? 'No connection. Check the Wi‑Fi and try again.' : (e as Error).message;
      if (method === 'POST') setError(message); else toast(message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await send('POST', { kind, type: form.type, note: form.note, size: form.size === 'other' ? form.otherSize : form.size });
    if (ok) {
      toast('Request sent', 'success');
      setKind(null);
      setForm(EMPTY);
    }
  }

  const open = (rows ?? []).filter((r) => r.status === 'open');
  const done = (rows ?? []).filter((r) => r.status === 'done').slice(0, 15);
  const field = 'mt-1 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 text-base text-cocoa-900';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section>
        <h2 className="text-xl font-semibold text-cocoa-900">What do you need?</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {CHOICES.map((c) => (
            <button key={c} type="button" onClick={() => pick(c)} aria-pressed={kind === c}
              className={`min-h-16 rounded-xl border-2 px-3 py-3 text-base font-semibold text-cocoa-900 ${
                kind === c ? 'border-cocoa-700 bg-cocoa-50' : 'border-cocoa-100 bg-white hover:border-cocoa-500'}`}>
              {SUPPLY_LABELS[c]}
            </button>
          ))}
        </div>

        {kind && (
          <form onSubmit={submit} className="mt-3 space-y-4 rounded-xl border-2 border-cocoa-700 bg-white p-5">
            {kind === 'box' && (
              <>
                <fieldset>
                  <legend className="text-sm font-medium text-stone-700">Size</legend>
                  <div className="mt-1 grid gap-2 sm:grid-cols-2">
                    {boxes.map((b, i) => {
                      const { letter, colour } = boxBadge(i);
                      const value = `${letter} ${b.name} (${b.lengthCm} × ${b.widthCm} × ${b.heightCm} cm)`;
                      return (
                        <button key={i} type="button" aria-pressed={form.size === value} onClick={() => setForm({ ...form, size: value })}
                          className={`flex min-h-14 items-center gap-3 rounded-xl border-2 px-3 py-2 text-left ${form.size === value ? 'border-cocoa-700 bg-cocoa-50' : 'border-stone-200 hover:border-cocoa-500'}`}>
                          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xl font-bold text-white ${colour}`}>{letter}</span>
                          <span className="min-w-0">
                            <span className="block text-base font-semibold text-cocoa-900">{b.name}</span>
                            <span className="block text-sm text-stone-600">{b.lengthCm} × {b.widthCm} × {b.heightCm} cm</span>
                          </span>
                        </button>
                      );
                    })}
                    <button type="button" aria-pressed={form.size === 'other'} onClick={() => setForm({ ...form, size: 'other' })}
                      className={`min-h-14 rounded-xl border-2 border-dashed px-3 py-2 text-left text-base font-semibold text-cocoa-900 ${form.size === 'other' ? 'border-cocoa-700 bg-cocoa-50' : 'border-stone-300 hover:border-cocoa-500'}`}>
                      A different size
                    </button>
                  </div>
                  {form.size === 'other' && (
                    <input aria-label="Box size" placeholder="e.g. 40 × 30 × 20 cm" value={form.otherSize} autoFocus maxLength={80}
                      onChange={(e) => setForm({ ...form, otherSize: e.target.value })} className={field} />
                  )}
                </fieldset>
                <fieldset>
                  <legend className="text-sm font-medium text-stone-700">Type</legend>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {BOX_TYPES.map((t) => (
                      <button key={t} type="button" aria-pressed={form.type === t} onClick={() => setForm({ ...form, type: t })}
                        className={`min-h-11 rounded-lg border-2 px-4 py-2 text-base font-medium ${form.type === t ? 'border-cocoa-700 bg-cocoa-700 text-white' : 'border-stone-200 text-stone-800 hover:border-cocoa-500'}`}>
                        {t}
                      </button>
                    ))}
                  </div>
                </fieldset>
              </>
            )}
            <label className="block">
              <span className="text-sm font-medium text-stone-700">{kind === 'custom' ? 'What do you need?' : 'Note (optional)'}</span>
              <input value={form.note} maxLength={200} autoFocus={kind === 'custom'}
                placeholder={kind === 'custom' ? 'e.g. Ribbon, printer labels' : 'e.g. One roll left'}
                onChange={(e) => setForm({ ...form, note: e.target.value })} className={field} />
            </label>
            {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
            <button type="submit" disabled={busy}
              className="min-h-12 w-full rounded-xl bg-cocoa-700 px-5 py-3 text-base font-semibold text-white hover:bg-cocoa-600 disabled:opacity-60">
              {busy ? 'Sending…' : `Request ${kind === 'custom' ? 'it' : SUPPLY_LABELS[kind].toLowerCase()}`}
            </button>
          </form>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold text-cocoa-900">Still needed {open.length > 0 && <span className="font-normal text-stone-500">· {open.length}</span>}</h2>
        {failed ? (
          <p role="alert" className="mt-2 text-sm text-red-700">Couldn&apos;t load the list. <button onClick={() => void load()} className="font-semibold underline">Try again</button></p>
        ) : rows === null ? <div className="skeleton mt-2 h-16 w-full" aria-busy="true" />
          : open.length === 0 ? <p className="mt-2 rounded-xl border border-cocoa-100 bg-white p-5 text-stone-600">Nothing needed right now.</p>
          : (
            <ul className="mt-2 space-y-2">
              {open.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-amber-300 bg-white p-4">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-base font-semibold text-cocoa-900">{supplyText(r)}</p>
                    <p className="text-sm text-stone-600">{r.requested_by_name ?? 'Staff'}, {formatLondonFull(new Date(r.created_at))}</p>
                  </div>
                  <button onClick={() => void send('PATCH', { id: r.id, done: true })} disabled={busy}
                    className="min-h-11 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
                    ✓ We have it now
                  </button>
                </li>
              ))}
            </ul>
          )}
      </section>

      {done.length > 0 && (
        <details className="rounded-xl border border-cocoa-100 bg-white">
          <summary className="flex min-h-12 cursor-pointer items-center px-5 py-3 text-base font-semibold text-cocoa-900">Sorted recently</summary>
          <ul className="divide-y divide-stone-100 px-5 pb-3 text-sm">
            {done.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1 break-words text-stone-700">{supplyText(r)}</span>
                <button onClick={() => void send('PATCH', { id: r.id, done: false })} disabled={busy} className="min-h-11 text-sm font-medium text-cocoa-700 underline">Undo</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
