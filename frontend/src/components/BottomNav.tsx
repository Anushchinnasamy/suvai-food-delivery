import { createPortal } from 'react-dom';

export type NavTab = 'home' | 'search' | 'orders' | 'favourites' | 'profile';
const I = ({ d }: { d: string }) => (
  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mx-auto"><path d={d} /></svg>
);
const TABS: [NavTab, JSX.Element, string][] = [
  ['home', <I d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />, 'Home'],
  ['search', <I d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm10 17-4.3-4.3" />, 'Search'],
  ['orders', <I d="M6 2h12v20l-3-2-3 2-3-2-3 2Z M9 7h6M9 11h6" />, 'Orders'],
  ['favourites', <I d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z" />, 'Favourites'],
  ['profile', <I d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" />, 'Profile'],
];
/** Mobile bottom nav, heritage themed (light + dark).
 * Portalled to <body>: screens render inside .animate-screen, whose
 * transform animation would otherwise make `fixed` anchor to the
 * full page height, so the bar only appeared at scroll end. */
export function BottomNav({ active, onNavigate }: { active: NavTab | 'none'; onNavigate: (t: NavTab) => void }) {
  return createPortal(
    <nav aria-label="Primary" className="suvai-bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-suvai-border bg-suvai-cream/95 backdrop-blur md:hidden">
      <div className="grid grid-cols-5 text-center text-[11px] font-semibold">
        {TABS.map(([key, icon, label]) => (
          <button key={key} onClick={() => onNavigate(key)}
            className={`py-2.5 transition active:scale-95 ${active === key ? 'text-suvai-primary' : 'text-suvai-muted'}`}>
            {icon}
            <span className="mt-0.5 block">{label}</span>
          </button>
        ))}
      </div>
    </nav>,
    document.body,
  );
}