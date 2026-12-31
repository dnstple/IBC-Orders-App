'use client';

import type { QuickLine } from '@/lib/quick-view';
import { tickKey, useItemTicks } from '@/hooks/useItemTicks';

/**
 * An order's items with a "got it" tick box each, for walking the shop.
 * Ticks live on this device for the day and show on the tile and the sheet alike.
 */
export function QuickItems({ orderId, lines, label }: { orderId: string; lines: QuickLine[]; label: string }) {
  const { ticked, toggle } = useItemTicks();
  const got = lines.filter((l, i) => ticked(tickKey(orderId, i, l.title))).length;

  if (lines.length === 0) return <p className="text-sm text-stone-500">No items</p>;

  return (
    <div>
      <ul className="space-y-1" aria-label={label}>
        {lines.map((l, i) => {
          const key = tickKey(orderId, i, l.title);
          const done = ticked(key);
          return (
            <li key={key}>
              <label
                onClick={(e) => e.stopPropagation()}
                className={`flex min-h-10 cursor-pointer items-start gap-3 rounded-md px-1.5 py-1 text-sm hover:bg-white ${done ? 'text-stone-400' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={done}
                  onChange={() => toggle(key)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-cocoa-700"
                />
                <span className={`min-w-0 break-words ${done ? 'line-through' : ''}`}>
                  <span className={`font-semibold ${done ? '' : 'text-cocoa-900'}`}>{l.quantity} ×</span>{' '}
                  <span className="font-medium">{l.title}</span>
                  {l.variant && <span className={done ? '' : 'text-stone-600'}> — {l.variant}</span>}
                  {l.details.map((d, j) => (
                    <span key={j} className={`block text-xs ${done ? '' : 'text-stone-600'}`}>{d}</span>
                  ))}
                  {l.lists?.map((list) => (
                    <span key={list.name} className="mt-1 block">
                      {!/^gift box selection$/i.test(list.name.trim()) && <span className="block text-xs">{list.name}:</span>}
                      {list.entries.map((entry, j) => {
                        const [, n, name] = /^(\d+)\s*[×x]\s*(.+)$/.exec(entry) ?? [null, '', entry];
                        return (
                          <span key={j} className="flex gap-2 leading-6">
                            <span className={`w-8 shrink-0 text-right font-semibold ${done ? '' : 'text-cocoa-900'}`}>{n} ×</span>
                            <span className="min-w-0">{name}</span>
                          </span>
                        );
                      })}
                    </span>
                  ))}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className={`mt-1.5 px-1.5 text-xs font-semibold ${got === lines.length ? 'text-emerald-700' : 'text-stone-500'}`}>
        {got === lines.length ? '✓ Got everything' : `Got ${got} of ${lines.length}`}
      </p>
    </div>
  );
}
