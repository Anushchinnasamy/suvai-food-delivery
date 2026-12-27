import { useEffect, useRef, useState } from 'react';
import type { AddressView } from '../api/types';

/**
 * Navbar "Deliver to" picker with two distinct fields:
 *  1. Saved addresses — this user's backend-saved addresses; the
 *     selected one is used at checkout.
 *  2. Select location — the browsing/delivery area (separate from
 *     saved addresses; only filters restaurants).
 */
export function LocationPicker({ area, areas, onChange, savedAddresses = [],
  selectedAddressId = null, onSelectAddress, loggedIn = false, onLogin }: {
  area: string;
  areas: string[];
  onChange: (name: string) => void;
  savedAddresses?: AddressView[];
  selectedAddressId?: number | null;
  onSelectAddress?: (id: number | null) => void;
  loggedIn?: boolean;
  onLogin?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = savedAddresses.find((a) => a.id === selectedAddressId) ?? null;
  const headline = selected ? `${selected.label} — ${selected.flat}, ${selected.street}`
    : area || 'Select location';

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pin = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
    </svg>
  );
  const check = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
      strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-suvai-accent" aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );

  return (
    <div ref={rootRef} className="relative ml-1">
      <button type="button" aria-haspopup="dialog" aria-expanded={open}
        aria-label={selected ? `Deliver to ${headline}. Change delivery address or location`
          : 'Deliver to — select a saved address or location'}
        onClick={() => setOpen((o) => !o)}
        className={`group flex items-center gap-2 rounded-full border border-suvai-border bg-suvai-surface py-1.5 pl-2.5 pr-2 shadow-card backdrop-blur transition hover:bg-suvai-accentSoft outline-none focus-visible:ring-2 focus-visible:ring-suvai-primary/40 ${
          open ? 'border-suvai-primary/70 ring-2 ring-suvai-primary/25' : 'hover:border-suvai-primary/50'}`}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-suvai-primary/15 text-suvai-primary">{pin}</span>
        <span className="max-w-28 truncate text-left leading-tight sm:max-w-40">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-suvai-muted">Deliver to</span>
          <span className={`block truncate text-sm font-extrabold ${selected || area ? 'text-suvai-ink' : 'text-suvai-primary'}`}>{headline}</span>
        </span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden
          className={`shrink-0 text-suvai-primary transition-transform duration-200 ${open ? 'rotate-180' : ''}`}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div role="dialog" aria-label="Delivery address and location"
          className="animate-fade-up absolute left-0 top-[calc(100%+8px)] z-50 max-h-[80dvh] w-72 overflow-y-auto rounded-2xl border border-suvai-border bg-suvai-surface shadow-[0_24px_50px_rgba(0,0,0,0.6)]">
          {/* Field 1: saved addresses (used at checkout) */}
          <div className="border-b border-suvai-border bg-suvai-cream px-4 py-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-suvai-muted">Deliver to — saved addresses</div>
            <div className="text-xs text-suvai-muted">Used for your order at checkout</div>
          </div>
          {!loggedIn ? (
            <div className="px-4 py-3">
              <p className="text-sm text-suvai-muted">Login to see and select your saved addresses.</p>
              {onLogin && (
                <button type="button" onClick={() => { setOpen(false); onLogin(); }}
                  className="btn-deep mt-2 rounded-full px-4 py-1.5 text-sm">Login</button>
              )}
            </div>
          ) : savedAddresses.length === 0 ? (
            <p className="px-4 py-3 text-sm text-suvai-muted">
              No saved addresses yet. Add one in Profile → Addresses, or at checkout.
            </p>
          ) : (
            <ul className="py-1.5" aria-label="Saved addresses">
              {savedAddresses.map((a) => {
                const isSel = a.id === selectedAddressId;
                return (
                  <li key={a.id}>
                    <button type="button" aria-pressed={isSel}
                      onClick={() => { onSelectAddress?.(a.id); setOpen(false); }}
                      className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition ${
                        isSel ? 'bg-suvai-accentSoft font-extrabold text-suvai-ink' : 'font-medium text-suvai-ink hover:bg-suvai-cream'}`}>
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                        isSel ? 'bg-suvai-accent text-white' : 'bg-suvai-accentSoft text-suvai-primary'}`}>{pin}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{a.label}{a.isDefault ? ' · Default' : ''}</span>
                        <span className="block truncate text-[11px] font-semibold text-suvai-muted">
                          {a.flat}, {a.street}, {a.city}{a.pinCode ? ` — ${a.pinCode}` : ''}
                        </span>
                        {isSel && <span className="block text-[11px] font-semibold text-suvai-accent">Delivering here</span>}
                      </span>
                      {isSel && check}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Field 2: select location / area (separate) */}
          <div className="border-y border-suvai-border bg-suvai-cream px-4 py-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-suvai-muted">Select location</div>
            <div className="text-xs text-suvai-muted">Area for browsing restaurants · Chennai · {areas.length} areas served</div>
          </div>
          <ul className="max-h-56 overflow-y-auto py-1.5" aria-label="Select location">
            {areas.map((name) => {
              const isSel = name === area;
              return (
                <li key={name}>
                  <button type="button" aria-pressed={isSel}
                    onClick={() => { onChange(name); setOpen(false); }}
                    className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition ${
                      isSel ? 'bg-suvai-accentSoft font-extrabold text-suvai-ink' : 'font-medium text-suvai-ink hover:bg-suvai-cream'}`}>
                    <span className="flex-1">{name}</span>
                    {isSel && check}
                  </button>
                </li>
              );
            })}
          </ul>
          {area && (
            <div className="border-t border-suvai-border p-2">
              <button type="button" onClick={() => { onChange(''); setOpen(false); }}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-suvai-border bg-suvai-cream px-4 py-2.5 text-sm font-bold text-suvai-primary transition hover:border-suvai-primary">
                Clear location — show all of Chennai
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
