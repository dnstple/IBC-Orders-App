'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import type { NotificationPrefs } from '@/types/db';
import { SignOutButton } from '@/components/SignOutButton';
import { sanitizePackages, boxBadge, PACKAGES_SETTING_KEY } from '@/lib/packages';
import { AUTO_SLIPS_KEY, autoSlipsOn } from '@/lib/auto-slips';
import { passwordProblem } from '@/lib/password-rules';
import { KITCHEN_KEY, kitchenOn } from '@/lib/kitchen-ticket';
import { supabaseBrowser } from '@/lib/supabase/client';
import { isStationOnline, PROGRESS_CLASS, useShopPrinter } from '@/hooks/useShopPrinter';

interface Setting { key: string; value: Record<string, unknown> }

/**
 * Settings: sync status/interval, per-user notification preferences,
 * staff access approval (admin), alert timings (manager+), and the
 * Shopify write-error log (admin). All actions are re-checked server-side.
 */
export function SettingsPanel({ role, settings, myPrefs }: {
  role: 'staff' | 'manager' | 'admin';
  settings: Setting[];
  myPrefs: Partial<NotificationPrefs>;
}) {
  return (
    <div className="space-y-6">
      <SyncSection role={role} settings={settings} />
      <NotificationPrefsSection myPrefs={myPrefs} />
      {role === 'admin' && <StaffAccessSection />}
      {role !== 'staff' && <AlertTimingsSection settings={settings} />}
      {role !== 'staff' && <PackagesSection settings={settings} />}
      {role !== 'staff' && <ShopPrinterSection isAdmin={role === 'admin'} />}
      {role !== 'staff' && <KitchenSection />}
      {role === 'admin' && (
        <section className="rounded-xl border border-cocoa-100 bg-white p-5">
          <h2 className="font-semibold">Allergen checks</h2>
          <p className="mt-1 text-xs text-stone-500">Products whose allergen lists on the website don&apos;t agree. Only admins see these. They no longer show on orders.</p>
          <Link href="/allergens" className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-stone-200 px-4 py-2 text-sm font-medium hover:border-cocoa-500">Review allergens</Link>
        </section>
      )}
      {role === 'admin' && <WriteErrorsSection />}
      <section className="rounded-xl border border-cocoa-100 bg-white p-5">
        <h2 className="font-semibold">Account</h2>
        <p className="mt-1 text-xs text-stone-500">Sign out of IBC Orders on this device.</p>
        <div className="mt-3">
          <SignOutButton />
        </div>
      </section>
    </div>
  );
}

/* ── Sync ──────────────────────────────────────────────────────────────── */
function SyncSection({ role, settings }: { role: string; settings: Setting[] }) {
  const sync = (settings.find((s) => s.key === 'sync_state')?.value ?? {}) as {
    running?: boolean; last_success?: string | null; last_error?: string | null; interval_minutes?: number;
  };
  const [interval, setIntervalMin] = useState(Number(sync.interval_minutes ?? 3));
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    const res = await fetch('/api/settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sync_interval_minutes: interval }),
    });
    setMsg(res.ok ? 'Saved.' : 'Save failed.');
  }

  return (
    <section className="rounded-xl border border-cocoa-100 bg-white p-5">
      <h2 className="font-semibold">Shopify sync</h2>
      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-stone-500">Last successful sync</dt>
          <dd className="font-medium">{sync.last_success ? new Date(sync.last_success).toLocaleString('en-GB', { timeZone: 'Europe/London' }) : 'never'}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Currently running</dt>
          <dd className="font-medium">{sync.running ? 'Yes' : 'No'}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Last error</dt>
          <dd className={`font-medium ${sync.last_error ? 'text-red-700' : ''}`}>{sync.last_error ?? 'none'}</dd>
        </div>
      </dl>
      {role !== 'staff' && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="block text-sm">
            Auto-resync interval (minutes)
            <input type="number" min={1} max={60} value={interval}
              onChange={(e) => setIntervalMin(Number(e.target.value))}
              className="mt-1 block w-32 rounded-lg border border-stone-300 px-3 py-2" />
          </label>
          <button onClick={save} className="min-h-11 rounded-lg bg-cocoa-600 px-4 py-2 text-sm font-medium text-white hover:bg-cocoa-700">
            Save
          </button>
          {msg && <span className="pb-2.5 text-sm text-stone-500">{msg}</span>}
        </div>
      )}
    </section>
  );
}

/* ── Per-user notification preferences ────────────────────────────────── */
const PREF_LABELS: Array<{ key: keyof NotificationPrefs; label: string; adminOnly?: boolean }> = [
  { key: 'new_pickup', label: 'New pickup orders' },
  { key: 'new_delivery', label: 'New delivery orders' },
  { key: 'pickup_reminders', label: 'Pickup approaching collection time' },
  { key: 'status_changes', label: 'Important Shopify status changes' },
  { key: 'sync_errors', label: 'Sync/integration failures (admins)', adminOnly: true },
];

function NotificationPrefsSection({ myPrefs }: { myPrefs: Partial<NotificationPrefs> }) {
  const [prefs, setPrefs] = useState<Record<string, boolean>>(() => {
    const p: Record<string, boolean> = {};
    for (const { key } of PREF_LABELS) p[key] = myPrefs[key] !== false;
    return p;
  });
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    const res = await fetch('/api/me/prefs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(prefs),
    });
    setMsg(res.ok ? 'Preferences saved.' : 'Save failed.');
  }

  return (
    <section className="rounded-xl border border-cocoa-100 bg-white p-5">
      <h2 className="font-semibold">My notifications</h2>
      <p className="mt-1 text-xs text-stone-500">
        Applies to this account on every device where you&apos;ve enabled notifications (🔔 button).
      </p>
      <div className="mt-3 space-y-2">
        {PREF_LABELS.map(({ key, label }) => (
          <label key={key} className="flex min-h-10 items-center gap-3 text-sm">
            <input type="checkbox" checked={prefs[key]}
              onChange={(e) => setPrefs({ ...prefs, [key]: e.target.checked })} />
            {label}
          </label>
        ))}
      </div>
      <button onClick={save} className="mt-3 min-h-11 rounded-lg bg-cocoa-600 px-4 py-2 text-sm font-medium text-white hover:bg-cocoa-700">
        Save preferences
      </button>
      {msg && <span className="ml-3 text-sm text-stone-500">{msg}</span>}
    </section>
  );
}

/* ── Staff access (admin) ─────────────────────────────────────────────── */
interface StaffRow {
  id: string; full_name: string; email: string; role: string;
  is_active: boolean; requested_at: string;
}

function StaffAccessSection() {
  const [staff, setStaff] = useState<StaffRow[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [passwordFor, setPasswordFor] = useState<string | null>(null);
  const [changed, setChanged] = useState<string | null>(null);

  async function load() {
    const res = await fetch('/api/admin/staff');
    if (res.ok) setStaff((await res.json()).staff);
    else setError('Could not load staff list.');
  }
  useEffect(() => { void load(); }, []);

  async function act(userId: string, action: string) {
    setBusyId(userId);
    setError(null);
    const res = await fetch('/api/admin/staff', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, action }),
    });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? 'Action failed');
    setBusyId(null);
    void load();
  }

  const pending = (staff ?? []).filter((s) => s.role === 'pending');
  const others = (staff ?? []).filter((s) => s.role !== 'pending');
  const btn = 'min-h-9 rounded-md px-3 py-1.5 text-xs font-medium disabled:opacity-50';

  return (
    <section className="rounded-xl border border-cocoa-100 bg-white p-5">
      <h2 className="font-semibold">Staff access (admin)</h2>

      {pending.length > 0 && (
        <div className="mt-3">
          <h3 className="text-sm font-semibold text-amber-800">Pending requests · {pending.length}</h3>
          <ul className="mt-2 space-y-2">
            {pending.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 p-3 ring-1 ring-amber-200">
                <div className="text-sm">
                  <div className="font-medium">{s.full_name}</div>
                  <div className="text-stone-500">{s.email} · requested {new Date(s.requested_at).toLocaleDateString('en-GB')}</div>
                </div>
                <div className="flex gap-2">
                  <button disabled={busyId === s.id} onClick={() => act(s.id, 'approve')}
                    className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>Approve</button>
                  <button disabled={busyId === s.id} onClick={() => act(s.id, 'reject')}
                    className={`${btn} border border-red-200 text-red-700 hover:bg-red-50`}>Reject</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {staff && pending.length === 0 && <p className="mt-2 text-sm text-stone-500">No pending requests.</p>}

      <h3 className="mt-4 text-sm font-semibold text-stone-600">All users</h3>
      <ul className="mt-2 divide-y divide-stone-100">
        {others.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
            <div>
              <span className="font-medium">{s.full_name}</span>{' '}
              <span className="text-stone-500">· {s.email} · {s.role}{s.is_active ? '' : ' · inactive'}</span>
            </div>
            <div className="flex gap-2">
              {passwordFor !== s.id && (
                <button onClick={() => { setPasswordFor(s.id); setChanged(null); }}
                  className={`${btn} border border-stone-200 text-stone-600 hover:border-cocoa-500`}>Change password</button>
              )}
              {s.role === 'suspended' ? (
                <button disabled={busyId === s.id} onClick={() => act(s.id, 'restore')}
                  className={`${btn} border border-emerald-300 text-emerald-700 hover:bg-emerald-50`}>Restore access</button>
              ) : (
                <button disabled={busyId === s.id} onClick={() => act(s.id, 'suspend')}
                  className={`${btn} border border-stone-200 text-stone-600 hover:border-red-300 hover:text-red-700`}>Suspend</button>
              )}
            </div>
            {passwordFor === s.id && (
              <ChangePassword person={s} onCancel={() => setPasswordFor(null)}
                onSaved={() => { setPasswordFor(null); setChanged(s.id); }} />
            )}
            {changed === s.id && (
              <p role="status" className="w-full rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
                ✓ Password changed for {s.full_name}. Use the new one next time you log in to that account.
              </p>
            )}
          </li>
        ))}
        {staff === null && <li className="py-3 text-sm text-stone-400">Loading…</li>}
      </ul>
      {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}

function ChangePassword({ person, onCancel, onSaved }: { person: StaffRow; onCancel: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError(null);
    const res = await fetch('/api/admin/staff', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: person.id, action: 'set_password', password }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) { onSaved(); return; }
    setError(res ? (await res.json().catch(() => ({}))).error ?? 'The password wasn\'t changed. Try again.'
      : 'Couldn\'t reach the app, so check whether the new password works before trying again.');
  }

  return (
    <form onSubmit={save} className="w-full rounded-lg bg-stone-50 p-3 ring-1 ring-stone-200">
      <label className="block">
        <span className="font-medium">New password for {person.full_name}</span>
        <input type="text" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} disabled={busy} autoFocus
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          className="mt-1.5 min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 text-base" />
      </label>
      <p className="mt-1.5 text-xs text-stone-500">
        At least 8 characters. Note it down now, as you can&apos;t see it again. Devices already logged in stay logged in.
      </p>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-700">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-cocoa-700 px-4 text-sm font-semibold text-white disabled:opacity-60">
          {busy ? 'Saving…' : 'Save new password'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="min-h-11 rounded-lg border border-stone-200 bg-white px-4 text-sm text-stone-600">Cancel</button>
      </div>
    </form>
  );
}

/* ── Alert timings (manager+) ─────────────────────────────────────────── */
function AlertTimingsSection({ settings }: { settings: Setting[] }) {
  const escalation = (settings.find((s) => s.key === 'escalation')?.value ?? {}) as Record<string, unknown>;
  const reminders = (settings.find((s) => s.key === 'reminders')?.value ?? {}) as Record<string, unknown>;
  const [form, setForm] = useState({
    dashboard_repeat_minutes: Number(escalation.dashboard_repeat_minutes ?? 2),
    push_repeat_minutes: Number(escalation.push_repeat_minutes ?? 5),
    manager_escalation_minutes: Number(escalation.manager_escalation_minutes ?? 15),
    manager_escalation_enabled: Boolean(escalation.manager_escalation_enabled ?? false),
    working_start_hour: Number(escalation.working_start_hour ?? 9),
    working_end_hour: Number(escalation.working_end_hour ?? 22),
    pickup_lead_minutes: Number(reminders.pickup_lead_minutes ?? 60),
    delivery_lead_minutes: Number(reminders.delivery_lead_minutes ?? 60),
  });
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    const res = await fetch('/api/settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    setMsg(res.ok ? 'Saved.' : 'Save failed.');
  }

  const num = (key: keyof typeof form, label: string) => (
    <label className="block text-sm">
      {label}
      <input type="number" min={1} value={Number(form[key])}
        onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })}
        className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2" />
    </label>
  );

  return (
    <section className="rounded-xl border border-cocoa-100 bg-white p-5">
      <h2 className="font-semibold">Alerts & reminders</h2>
      <p className="mt-1 text-xs text-stone-500">Pickup reminder default is 60 minutes before the collection slot.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {num('pickup_lead_minutes', 'Pickup reminder lead (min before slot)')}
        {num('delivery_lead_minutes', 'Delivery reminder lead (min)')}
        {num('dashboard_repeat_minutes', 'Dashboard alarm repeat (min)')}
        {num('push_repeat_minutes', 'Push escalation repeat (min)')}
        {num('manager_escalation_minutes', 'Manager escalation after (min)')}
        {num('working_start_hour', 'Alerts from (hour, 0–23)')}
        {num('working_end_hour', 'Alerts until (hour, 0–23)')}
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" checked={form.manager_escalation_enabled}
            onChange={(e) => setForm({ ...form, manager_escalation_enabled: e.target.checked })} />
          Manager/admin escalation enabled
        </label>
      </div>
      <button onClick={save} className="mt-4 min-h-11 rounded-lg bg-cocoa-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-cocoa-700">
        Save settings
      </button>
      {msg && <span className="ml-3 text-sm text-stone-500">{msg}</span>}
    </section>
  );
}

/* ── Box sizes for the label screen (manager+) ─────────────────────────── */
function PackagesSection({ settings }: { settings: Setting[] }) {
  type Row = { name: string; lengthCm: string; widthCm: string; heightCm: string };
  const saved = sanitizePackages(settings.find((s) => s.key === PACKAGES_SETTING_KEY)?.value);
  const [rows, setRows] = useState<Row[]>(() =>
    saved.map((p) => ({ name: p.name, lengthCm: String(p.lengthCm), widthCm: String(p.widthCm), heightCm: String(p.heightCm) }))
  );
  const [msg, setMsg] = useState<string | null>(null);

  const update = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function save() {
    const res = await fetch('/api/settings/packages', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ packages: rows }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg('Save failed.');
    const kept = (json.packages ?? []).length;
    setMsg(kept < rows.length ? `Saved ${kept} — rows missing a name or a size (1–100 cm) were skipped.` : 'Saved.');
  }

  const cell = 'min-h-10 w-full rounded-lg border border-stone-300 px-2 py-1.5 text-sm';
  return (
    <section className="rounded-xl border border-cocoa-100 bg-white p-5">
      <h2 className="font-semibold">Box sizes</h2>
      <p className="mt-1 text-xs text-stone-500">
        Shown as lettered buttons when buying a shipping label. The letter goes by the order below, so write it on
        the shelf or the box, and add new boxes at the end. Keep it the same as Shopify → Settings → Shipping and
        delivery → Packages (Shopify doesn&apos;t let apps read that list). Outside sizes, in cm.
      </p>
      <div className="mt-3 space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[2.5rem_minmax(0,1fr)_3.25rem_3.25rem_3.25rem_auto] items-center gap-2">
            <span aria-hidden className={`flex h-10 w-10 items-center justify-center rounded-lg text-lg font-bold text-white ${boxBadge(i).colour}`}>{boxBadge(i).letter}</span>
            <input aria-label="Box name" placeholder="Name" value={r.name} onChange={(e) => update(i, { name: e.target.value })} className={cell} />
            <input aria-label="Length cm" placeholder="L" inputMode="decimal" value={r.lengthCm} onChange={(e) => update(i, { lengthCm: e.target.value })} className={cell} />
            <input aria-label="Width cm" placeholder="W" inputMode="decimal" value={r.widthCm} onChange={(e) => update(i, { widthCm: e.target.value })} className={cell} />
            <input aria-label="Height cm" placeholder="H" inputMode="decimal" value={r.heightCm} onChange={(e) => update(i, { heightCm: e.target.value })} className={cell} />
            <button onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Remove ${r.name || 'box'}`}
              className="min-h-10 rounded-lg px-2 text-sm text-red-700 hover:bg-red-50">✕</button>
          </div>
        ))}
        {rows.length === 0 && <p className="text-sm text-stone-400">No boxes yet — staff will type sizes by hand.</p>}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button onClick={() => setRows([...rows, { name: '', lengthCm: '', widthCm: '', heightCm: '' }])}
          className="min-h-11 rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium hover:border-cocoa-500">
          + Add box
        </button>
        <button onClick={save} className="min-h-11 rounded-lg bg-cocoa-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-cocoa-700">
          Save box sizes
        </button>
        {msg && <span className="text-sm text-stone-500">{msg}</span>}
      </div>
    </section>
  );
}

/* ── Shopify write errors (admin) ─────────────────────────────────────── */
function WriteErrorsSection() {
  const [writeErrors, setWriteErrors] = useState<Array<{ id: string; action: string; created_at: string; user_errors: unknown }> | null>(null);

  async function loadErrors() {
    const res = await fetch('/api/admin/write-errors');
    if (res.ok) setWriteErrors((await res.json()).errors);
  }
  async function retry(errorId: string) {
    await fetch('/api/admin/write-errors', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ errorId, resolution: 'retry_sync' }),
    });
    void loadErrors();
  }

  return (
    <section className="rounded-xl border border-cocoa-100 bg-white p-5">
      <h2 className="font-semibold">Shopify write errors (admin)</h2>
      <button onClick={loadErrors} className="mt-2 min-h-10 rounded-lg border border-stone-200 px-4 py-2 text-sm hover:border-cocoa-500">
        Load open errors
      </button>
      {writeErrors && writeErrors.length === 0 && <p className="mt-3 text-sm text-stone-500">No open write errors. ✓</p>}
      {writeErrors?.map((e) => (
        <div key={e.id} className="mt-3 rounded-lg border border-red-100 bg-red-50 p-3 text-sm">
          <div className="flex items-center justify-between">
            <span className="font-medium">{e.action}</span>
            <span className="text-xs text-stone-500">{new Date(e.created_at).toLocaleString('en-GB')}</span>
          </div>
          <pre className="mt-1 overflow-x-auto text-xs text-red-800">{JSON.stringify(e.user_errors, null, 2)}</pre>
          <button onClick={() => retry(e.id)} className="mt-2 min-h-9 rounded-md bg-red-700 px-3 py-1.5 text-xs text-white">
            Re-sync order & mark resolved
          </button>
        </div>
      ))}
    </section>
  );
}

function AutoSlipsSwitch() {
  return (
    <SettingSwitch storeKey={AUTO_SLIPS_KEY} field="auto_slips_enabled" read={autoSlipsOn} label="Print order slips automatically">
      Slips for everything being posted that day print from 7am. Orders that come in before the 10am cut-off print within a few minutes.
    </SettingSwitch>
  );
}

function KitchenSection() {
  return (
    <section className="rounded-xl border border-cocoa-100 bg-white p-5">
      <h2 className="font-semibold">Kitchen screen</h2>
      <SettingSwitch storeKey={KITCHEN_KEY} field="kitchen_ticket_enabled" read={kitchenOn} label="Send online cake orders to the Fitzrovia kitchen screen">
        At 7am: cakes to post that day, and pickups and couriers ordered the day before or overnight. Ordered further ahead, or for later the same day: its own ticket 2 hours before, with the time it must be ready.
      </SettingSwitch>
    </section>
  );
}

function SettingSwitch({ storeKey, field, read, label, children }: {
  storeKey: string; field: string; read: (value: unknown) => boolean; label: ReactNode; children: ReactNode;
}) {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    supabaseBrowser().from('app_settings').select('value').eq('key', storeKey).maybeSingle()
      .then(({ data }) => setOn(read(data?.value)));
  }, [storeKey, read]);
  async function change(next: boolean) {
    setError(null);
    setOn(next);
    const res = await fetch('/api/settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [field]: next }),
    }).catch(() => null);
    if (!res?.ok) {
      setOn(!next);
      setError((await res?.json().catch(() => null))?.error ?? 'Couldn\'t save that. Try again.');
    }
  }
  if (on === null) return null;
  return (
    <div className="mt-4 border-t border-stone-100 pt-4">
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-cocoa-700" checked={on} onChange={(e) => void change(e.target.checked)} />
        <span>
          <span className="block font-medium">{label}</span>
          <span className="block text-xs text-stone-500">{children}</span>
        </span>
      </label>
      {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}

/* ── Shop printer: the Mac that prints slips for every device ─────────── */
function ShopPrinterSection({ isAdmin }: { isAdmin: boolean }) {
  const { station, progress, send, refresh } = useShopPrinter();
  const [command, setCommand] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  async function setUp() {
    if (station && !confirm('This makes a new command. The Mac set up now will stop printing until you run it. Carry on?')) return;
    setMsg(null);
    setCopied(false);
    const res = await fetch('/api/print-station', { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.command) return setMsg(json.error ?? 'Couldn\'t set it up.');
    setCommand(json.command);
    void refresh();
  }

  async function turnOff() {
    if (!confirm('Stop the shop Mac printing slips?')) return;
    const res = await fetch('/api/print-station', { method: 'DELETE' });
    setCommand(null);
    setMsg(res.ok ? 'Turned off.' : 'Couldn\'t turn it off.');
    void refresh();
  }

  async function copy() {
    if (!command) return;
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      setMsg('Select the command and copy it by hand.');
    }
  }

  const online = station ? isStationOnline(station) : false;
  const status = !station ? 'Not set up'
    : online ? `Ready${station.printer ? ` · ${station.printer}` : ''}`
      : station.last_seen_at ? `Offline since ${new Date(station.last_seen_at).toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' })}`
        : 'Waiting for the Mac to connect';
  const button = 'min-h-11 rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium hover:border-cocoa-500 disabled:opacity-60';

  return (
    <section className="rounded-xl border border-cocoa-100 bg-white p-5">
      <h2 className="font-semibold">Shop printer</h2>
      <p className="mt-1 text-xs text-stone-500">
        Lets any phone or computer print order slips on the label printer in the shop, through the Mac it&apos;s plugged into.
      </p>
      <p className={`mt-3 text-sm font-medium ${online ? 'text-emerald-700' : 'text-stone-600'}`}>{status}</p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {station && (
          <button className={button} disabled={progress?.tone === 'busy'} onClick={() => void send('/api/print-station/test')}>Print a test slip</button>
        )}
        {isAdmin && <button className={button} onClick={setUp}>{station ? 'Set up again' : 'Set up the Mac'}</button>}
        {isAdmin && station && <button className={`${button} text-red-700`} onClick={turnOff}>Turn off</button>}
        {msg && <span className="text-sm text-stone-500">{msg}</span>}
      </div>
      {progress && <p role="status" className={`mt-2 text-sm ${PROGRESS_CLASS[progress.tone]}`}>{progress.text}</p>}
      {station && <AutoSlipsSwitch />}

      {command && (
        <div className="mt-4 rounded-lg bg-stone-50 p-4 ring-1 ring-stone-200">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-stone-700">
            <li>On the shop Mac, open this page and press <b>Copy</b>.</li>
            <li>Press <b>Cmd + Space</b>, type <b>Terminal</b> and press Return.</li>
            <li>Paste with <b>Cmd + V</b>, then press Return. Wait for <b>DONE</b>.</li>
          </ol>
          <code className="mt-3 block select-all break-all rounded bg-white p-3 text-xs ring-1 ring-stone-200">{command}</code>
          <button className={`${button} mt-3 bg-white`} onClick={copy}>{copied ? '✓ Copied' : 'Copy'}</button>
          <p className="mt-2 text-xs text-stone-500">The command works like a password for the printer. It&apos;s only shown now, so don&apos;t share it.</p>
        </div>
      )}
    </section>
  );
}
