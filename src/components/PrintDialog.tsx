'use client';

import { useEffect, useRef } from 'react';
import { isStationOnline, PROGRESS_CLASS, type PrintProgress, type ShopStation } from '@/hooks/useShopPrinter';

/**
 * "Where should it print?" The same question for every print in the app:
 * on the label printer in the shop (from any device, anywhere), or on a
 * printer plugged into the computer in front of you.
 */
export function PrintDialog({ title, note, station, shopProgress, onShop, onComputer, computerBusy, children, onClose }: {
  title: string;
  note?: React.ReactNode;
  station: ShopStation | null;
  shopProgress: PrintProgress | null;
  onShop: () => void;
  onComputer: () => void;
  /** What the computer button says while it gets ready, or null. */
  computerBusy: string | null;
  /** Errors and allergen warnings. */
  children?: React.ReactNode;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    // Capture, so Escape closes this and not the label screen underneath.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
  }, [onClose]);

  const online = Boolean(station && isStationOnline(station));
  const choice = 'block w-full rounded-xl border-2 px-4 py-4 text-left disabled:opacity-50';

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 text-left shadow-xl outline-none"
      >
        <h3 className="text-lg font-semibold text-cocoa-900">{title}</h3>
        <p className="mt-0.5 text-sm text-stone-600">Where should it print?</p>

        <div className="mt-4 space-y-3">
          <button type="button" onClick={onShop} disabled={!station || shopProgress?.tone === 'busy'}
            className={`${choice} border-cocoa-700 bg-cocoa-700 text-white hover:bg-cocoa-600`}>
            <span className="block text-base font-semibold">🏪 At the shop</span>
            <span className="mt-0.5 block text-sm text-white/80">
              {!station ? 'Not set up yet. A manager can do it in Settings.'
                : online ? 'Label printer is on. Works from any phone, iPad or computer.'
                : 'The shop Mac is off. It will print when it’s back on.'}
            </span>
          </button>
          <button type="button" onClick={onComputer} disabled={computerBusy !== null}
            className={`${choice} border-stone-300 bg-white text-cocoa-900 hover:border-cocoa-500`}>
            <span className="block text-base font-semibold">💻 {computerBusy ?? 'On this computer'}</span>
            <span className="mt-0.5 block text-sm text-stone-600">Needs a label printer plugged into this computer.</span>
          </button>
        </div>

        {shopProgress && (
          <p role="status" className={`mt-3 text-base ${PROGRESS_CLASS[shopProgress.tone]}`}>{shopProgress.text}</p>
        )}
        {children}
        {note && <p className="mt-3 text-sm text-stone-600">{note}</p>}

        <button type="button" onClick={onClose}
          className="mt-4 min-h-11 w-full rounded-lg border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 hover:border-cocoa-500">
          Close
        </button>
      </div>
    </div>
  );
}
