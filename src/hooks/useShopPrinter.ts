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

  return { station, progress, send, refresh };
}

export const PROGRESS_CLASS: Record<PrintProgress['tone'], string> = {
  busy: 'text-stone-600',
  ok: 'font-semibold text-emerald-700',
  warn: 'text-amber-800',
  error: 'text-red-700',
};
