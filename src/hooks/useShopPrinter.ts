'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';

export interface ShopStation { id: string; name: string; printer: string | null; last_seen_at: string | null }
export interface PrintProgress { tone: 'busy' | 'ok' | 'warn' | 'error'; text: string }

/** The Mac checks in every 10 seconds by day and every minute overnight. */
export const isStationOnline = (s: ShopStation, now = Date.now()) =>
  Boolean(s.last_seen_at) && now - new Date(s.last_seen_at!).getTime() < 150_000;

/**
 * The Mac in the shop that prints for every device, and the progress of a
 * job sent to it. Reads the database directly, so watching a job doesn't
 * use the app server.
 */
export function useShopPrinter() {
  const [station, setStation] = useState<ShopStation | null>(null);
  const [progress, setProgress] = useState<PrintProgress | null>(null);
  const run = useRef(0);

  const refresh = useCallback(async (): Promise<ShopStation | null> => {
    const { data } = await supabaseBrowser().from('print_stations')
      .select('id, name, printer, last_seen_at').is('revoked_at', null)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    const next = (data as ShopStation | null) ?? null;
    setStation(next);
    return next;
  }, []);

  useEffect(() => {
    void refresh();
    return () => { run.current += 1; }; // stop watching when the screen closes
  }, [refresh]);

  /** Sends a job through `url`, then follows it until it prints or fails. */
  const send = useCallback(async (url: string): Promise<string[]> => {
    const mine = ++run.current;
    const show = (p: PrintProgress) => { if (run.current === mine) setProgress(p); };
    show({ tone: 'busy', text: 'Sending to the shop…' });
    let jobId: string;
    let warnings: string[] = [];
    try {
      const res = await fetch(url, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.jobId) throw new Error(json.error ?? `Couldn't send it (${res.status})`);
      jobId = json.jobId;
      warnings = json.warnings ?? [];
    } catch (e) {
      show({ tone: 'error', text: e instanceof Error ? e.message : 'Couldn\'t send it' });
      return [];
    }

    void (async () => {
      const current = await refresh();
      const online = Boolean(current && isStationOnline(current));
      const waiting: PrintProgress = online
        ? { tone: 'busy', text: 'Waiting for the shop Mac…' }
        : { tone: 'warn', text: 'The shop Mac is off or offline. This will print when it\'s back on, unless that takes more than 12 hours.' };
      show(waiting);
      for (let i = 0; i < 60 && run.current === mine; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const { data } = await supabaseBrowser().from('print_jobs').select('status, error').eq('id', jobId).maybeSingle();
        if (!data) continue;
        if (data.status === 'printed') return show({ tone: 'ok', text: '✓ Printed in the shop' });
        if (['stuck', 'failed', 'expired'].includes(data.status)) return show({ tone: 'error', text: data.error ?? 'It didn\'t print.' });
        show(data.status === 'printing' ? { tone: 'busy', text: 'Printing in the shop…' } : waiting);
      }
      show({ tone: 'warn', text: 'Still waiting for the shop Mac. Check it\'s switched on. This will print once it answers.' });
    })();
    return warnings;
  }, [refresh]);

  /** Several prints, one after another so they come out in order. */
  const sendMany = useCallback(async (jobs: Array<{ name: string; url: string }>) => {
    const mine = ++run.current;
    const show = (p: PrintProgress) => { if (run.current === mine) setProgress(p); };
    const ids: string[] = [];
    const failed: string[] = [];
    const warnings: Array<{ order: string; text: string }> = [];
    for (const [i, j] of jobs.entries()) {
      show({ tone: 'busy', text: `Sending ${i + 1} of ${jobs.length} to the shop…` });
      try {
        const res = await fetch(j.url, { method: 'POST' });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.jobId) throw new Error();
        ids.push(json.jobId);
        for (const w of (json.warnings ?? []) as string[]) warnings.push({ order: j.name, text: w });
      } catch {
        failed.push(j.name);
      }
    }
    if (ids.length === 0) {
      show({ tone: 'error', text: 'Nothing was sent to the shop.' });
      return { failed, warnings };
    }
    void (async () => {
      const current = await refresh();
      const online = Boolean(current && isStationOnline(current));
      const offline = 'The shop Mac is off or offline. These will print when it\'s back on, unless that takes more than 12 hours.';
      for (let i = 0; i < 90 && run.current === mine; i++) {
        const { data } = await supabaseBrowser().from('print_jobs').select('status, error, order_number').in('id', ids);
        const rows = (data ?? []) as Array<{ status: string; error: string | null; order_number: string | null }>;
        const printed = rows.filter((r) => r.status === 'printed').length;
        const bad = rows.filter((r) => ['stuck', 'failed', 'expired'].includes(r.status));
        if (rows.length && printed + bad.length === rows.length) {
          return show(bad.length
            ? { tone: 'error', text: `Printed ${printed} of ${ids.length}. Check ${bad.map((b) => b.order_number).join(', ')}: ${bad[0].error ?? 'it didn\'t print.'}` }
            : { tone: 'ok', text: `✓ ${printed} printed in the shop` });
        }
        show(online ? { tone: 'busy', text: `Printing in the shop… ${printed} of ${ids.length}` } : { tone: 'warn', text: offline });
        await new Promise((r) => setTimeout(r, 2000));
      }
      show({ tone: 'warn', text: 'Still waiting for the shop Mac. Check it\'s switched on.' });
    })();
    return { failed, warnings };
  }, [refresh]);

  return { station, progress, send, sendMany, refresh };
}

export const PROGRESS_CLASS: Record<PrintProgress['tone'], string> = {
  busy: 'text-stone-600',
  ok: 'font-semibold text-emerald-700',
  warn: 'text-amber-800',
  error: 'text-red-700',
};
