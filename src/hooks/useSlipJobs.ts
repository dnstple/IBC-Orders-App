'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { AUTO_SLIPS_KEY, autoSlipsOn, type SlipJob } from '@/lib/auto-slips';

const COLUMNS = 'order_id, status, auto, items_key, warnings, error, created_at, finished_at';

/**
 * Slip prints for these orders, kept fresh while the screen is open. Reads the
 * database directly, so it uses none of the app server's allowance.
 */
export function useSlipJobs(orderIds: string[], everyMs = 60_000) {
  const [jobs, setJobs] = useState<SlipJob[] | null>(null);
  /** Automatic printing is on, and there's a shop printer to do it. */
  const [autoOn, setAutoOn] = useState(false);
  const ids = orderIds.join(',');

  const refresh = useCallback(async () => {
    if (!ids) { setJobs([]); return; }
    const { data, error } = await supabaseBrowser().from('print_jobs').select(COLUMNS)
      .eq('kind', 'slip').in('order_id', ids.split(',')).order('created_at', { ascending: false }).limit(1000);
    if (!error) setJobs((data ?? []) as SlipJob[]);
  }, [ids]);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => { if (!document.hidden) void refresh(); }, everyMs);
    return () => clearInterval(t);
  }, [refresh, everyMs]);

  useEffect(() => {
    const db = supabaseBrowser();
    void Promise.all([
      db.from('app_settings').select('value').eq('key', AUTO_SLIPS_KEY).maybeSingle(),
      db.from('print_stations').select('id').is('revoked_at', null).limit(1).maybeSingle(),
    ]).then(([setting, station]) => setAutoOn(Boolean(station.data) && autoSlipsOn(setting.data?.value)));
  }, []);

  const byOrder = useMemo(() => {
    const out: Record<string, SlipJob[]> = {};
    for (const j of jobs ?? []) if (j.order_id) (out[j.order_id] ??= []).push(j);
    return out;
  }, [jobs]);

  return { loaded: jobs !== null, byOrder, autoOn, refresh };
}
