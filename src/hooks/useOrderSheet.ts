'use client';

import { useCallback, useEffect, useState } from 'react';
import { londonDateKey } from '@/lib/dates';

/**
 * "Today's sheet": the orders someone has added with + to see on one page.
 * Kept on this device only and starts empty each day (London time).
 */
const KEY = 'ibc-order-sheet';
const EVENT = 'ibc-order-sheet-change';

function read(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { day: string; ids: string[] } | null;
    return raw && raw.day === londonDateKey(new Date()) && Array.isArray(raw.ids) ? raw.ids : [];
  } catch {
    return [];
  }
}

function write(ids: string[]) {
  localStorage.setItem(KEY, JSON.stringify({ day: londonDateKey(new Date()), ids }));
  window.dispatchEvent(new Event(EVENT));
}

export function useOrderSheet() {
  const [ids, setIds] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => setIds(read());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggle = useCallback((id: string) => {
    const now = read();
    write(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  }, []);
  const addMany = useCallback((add: string[]) => {
    const now = read();
    write([...now, ...add.filter((id) => !now.includes(id))]);
  }, []);
  const remove = useCallback((id: string) => write(read().filter((x) => x !== id)), []);
  const clear = useCallback(() => write([]), []);

  return { ids, toggle, addMany, remove, clear };
}

/**
 * "Got it" ticks for items while walking the shop. Per device, cleared each day.
 * Key = order id + item position, so the same tick shows on the tile and the sheet.
 */
const TICKS = 'ibc-item-ticks';
const TICK_EVENT = 'ibc-item-ticks-change';

function readTicks(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(TICKS) ?? 'null') as { day: string; keys: string[] } | null;
    return raw && raw.day === londonDateKey(new Date()) && Array.isArray(raw.keys) ? raw.keys : [];
  } catch {
    return [];
  }
}

export const tickKey = (orderId: string, index: number, title: string) => `${orderId}:${index}:${title}`;

export function useItemTicks() {
  const [keys, setKeys] = useState<string[]>([]);
  useEffect(() => {
    const sync = () => setKeys(readTicks());
    sync();
    window.addEventListener(TICK_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(TICK_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const toggle = useCallback((key: string) => {
    const now = readTicks();
    const next = now.includes(key) ? now.filter((k) => k !== key) : [...now, key];
    localStorage.setItem(TICKS, JSON.stringify({ day: londonDateKey(new Date()), keys: next }));
    window.dispatchEvent(new Event(TICK_EVENT));
  }, []);
  return { ticked: (key: string) => keys.includes(key), toggle };
}
