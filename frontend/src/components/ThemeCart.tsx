import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'suvai.theme';

export function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* private mode */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme: Theme, animate = true) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add('theme-anim');
    window.setTimeout(() => root.classList.remove('theme-anim'), 500);
  }
  root.dataset.theme = theme;
  try { localStorage.setItem(KEY, theme); } catch { /* ignore */ }
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#102018' : '#FAF3E6');
}

/** Sun/moon heritage theme toggle for the navbar. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() =>
    (document.documentElement.dataset.theme as Theme) || initialTheme());
  useEffect(() => { applyTheme(theme, false); }, []); // eslint-disable-line
  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next);
  };
  return (
    <button onClick={toggle} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
      className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-suvai-border bg-suvai-surface text-suvai-gold shadow-card transition hover:border-suvai-gold active:scale-90">
      <span key={theme} className="animate-pop flex">
        {theme === 'dark' ? (
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </svg>
        ) : (
          <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
          </svg>
        )}
      </span>
    </button>
  );
}

/** Navbar cart button with live item-count badge. */
export function CartButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label={count > 0 ? `Open cart, ${count} items` : 'Open cart'}
      title="Cart"
      className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-suvai-border bg-suvai-surface text-suvai-ink shadow-card transition hover:border-suvai-gold hover:text-suvai-primary active:scale-90">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="9" cy="21" r="1" fill="currentColor" /><circle cx="20" cy="21" r="1" fill="currentColor" />
        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
      </svg>
      {count > 0 && (
        <span key={count} className="animate-badge-pop absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-suvai-primary px-1 text-[11px] font-extrabold text-white shadow">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  );
}
