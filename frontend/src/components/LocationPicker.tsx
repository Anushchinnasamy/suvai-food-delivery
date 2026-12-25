import { useEffect, useRef, useState } from 'react';

/**
 * Polished custom location dropdown (replaces native <select>):
 * pin + area + chevron pill, panel with check-marked selected area,
 * hover states, outside-click / Escape to close, arrow-key navigation.
 */
export function LocationPicker({ area, areas, onChange }: {
  area: string;
  areas: string[];
  onChange: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const list = areas;

  useEffect(() => {
    if (!open) return;
    setHighlight(Math.max(0, list.indexOf(area)));
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function pick(name: string) {
    onChange(name);
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="relative ml-1">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={area ? `Delivery location: ${area}. Change location` : 'Select delivery location'}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) { setOpen(true); return; }
            setHighlight((h) => (h + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length);
          } else if (open && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            pick(list[highlight]);
          }
        }}
        className={`group flex items-center gap-2 rounded-full border border-suvai-border bg-suvai-surface py-1.5 pl-2.5 pr-2 shadow-card backdrop-blur transition hover:bg-suvai-accentSoft outline-none transition focus-visible:ring-2 focus-visible:ring-suvai-primary/40 ${
          open ? 'border-suvai-primary/70 ring-2 ring-suvai-primary/25' : 'hover:border-suvai-primary/50'
        }`}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-suvai-primary/15 text-suvai-primary">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
          </svg>
        </span>
        <span className="max-w-28 truncate text-left leading-tight sm:max-w-36">
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-suvai-muted">Deliver to</span>
          <span className={`block truncate text-sm font-extrabold ${area ? 'text-suvai-ink' : 'text-suvai-primary'}`}>{area || 'Select location'}</span>
        </span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden
          className={`shrink-0 text-suvai-primary transition-transform duration-200 ${open ? 'rotate-180' : ''}`}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Choose delivery location"
          className="animate-fade-up absolute left-0 top-[calc(100%+8px)] z-50 w-64 overflow-hidden rounded-2xl border border-suvai-border bg-suvai-surface shadow-[0_24px_50px_rgba(0,0,0,0.6)]"
        >
          <div className="border-b border-suvai-border bg-suvai-cream px-4 py-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-suvai-muted">Delivery location</div>
            <div className="text-xs text-suvai-muted">Chennai · {list.length} areas served</div>
          </div>
          <ul className="max-h-72 overflow-y-auto py-1.5">
            {list.map((name, i) => {
              const selected = name === area;
              return (
                <li key={name}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => pick(name)}
                    className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition ${
                      selected
                        ? 'bg-suvai-accentSoft font-extrabold text-suvai-ink'
                        : i === highlight
                          ? 'bg-suvai-cream font-semibold'
                          : 'font-medium text-suvai-ink'
                    }`}
                  >
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                      selected ? 'bg-suvai-accent text-white' : 'bg-suvai-accentSoft text-suvai-primary'
                    }`}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                        <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
                      </svg>
                    </span>
                    <span className="flex-1">
                      {name}
                      {selected && <span className="block text-[11px] font-semibold text-suvai-accent">Currently delivering here</span>}
                    </span>
                    {selected && (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
                        strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-suvai-accent" aria-hidden>
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {area && (
            <div className="border-t border-suvai-border p-2">
              <button type="button" onClick={() => pick('')}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-suvai-border bg-suvai-cream px-4 py-2.5 text-sm font-bold text-suvai-primary transition hover:border-suvai-primary">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="M18 6 6 18M6 6l12 12" /></svg>
                Clear location
              </button>
              <p className="px-2 pb-1 pt-2 text-center text-[11px] text-suvai-muted">Back to “Select location” — showing all of Chennai</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
