import type { UserView } from '../api/client';
import type { NavTab } from './BottomNav';
import type { AddressView } from '../api/types';
import { LocationPicker } from './LocationPicker';
import { CartButton, ThemeToggle } from './ThemeCart';

const UsersIcon = () => (<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>);
const BellIcon = () => (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>);

/**
 * Shared sticky top navbar used on every screen (Home, Menu,
 * Checkout, Orders, Tracking, Profile) so navigation, location,
 * theme and cart are always in the same place. Height is fixed by
 * the py-3 row (64px + border); sticky elements below it offset by
 * top-[65px] (see MenuScreen search bar / rails).
 */
export function AppHeader({ user, active, onNavigate, onLogin, onNotifications, unread = 0,
  area, areas, onAreaChange, cartCount = 0, onCart, onGroupOrder,
  savedAddresses = [], selectedAddressId = null, onSelectAddress }: {
  user: UserView | null;
  active: 'home' | 'orders' | 'favourites' | 'group' | 'none';
  onNavigate: (t: NavTab) => void;
  onLogin: () => void;
  onNotifications?: () => void;
  unread?: number;
  area: string;
  areas: string[];
  onAreaChange: (name: string) => void;
  cartCount?: number;
  onCart?: () => void;
  onGroupOrder?: () => void;
  savedAddresses?: AddressView[];
  selectedAddressId?: number | null;
  onSelectAddress?: (id: number | null) => void;
}) {
  const navBtn = (tab: 'home' | 'orders' | 'favourites', label: string) => (
    <button onClick={() => onNavigate(tab)}
      className={`relative pb-1 transition hover:text-suvai-primary ${active === tab ? 'text-suvai-ink' : 'text-suvai-muted'}`}>
      {label}
      {active === tab && <span className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-gradient-to-r from-suvai-gold to-suvai-primary" />}
    </button>
  );

  return (
    <header className="sticky top-0 z-50 border-b border-suvai-border shadow-card backdrop-blur-xl" style={{ background: 'var(--suvai-header)' }}>
      <div className="relative mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6">
        <button onClick={() => onNavigate('home')} className="flex items-center gap-2.5 text-left" aria-label="Suvai home">
          <img src="/suvai-icon.webp" alt="" aria-hidden width={40} height={40}
            className="h-10 w-10 shrink-0 rounded-xl object-cover shadow-card ring-1 ring-suvai-gold/60" />
          <span className="leading-none">
            <span className="relative block font-logo text-[26px] font-extrabold tracking-tight text-suvai-ink">
              Suvai
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className="absolute -right-4 top-0 h-3.5 w-3.5 rotate-12 text-suvai-accent">
                <path d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16Z" />
              </svg>
            </span>
            <span className="mt-0.5 hidden text-[10px] font-medium tracking-wide text-suvai-muted sm:block">Taste • Freshness • Happiness</span>
          </span>
        </button>

        <nav className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 text-[15px] lg:flex">
          {navBtn('home', 'Home')}
          {navBtn('orders', 'Orders')}
          {navBtn('favourites', 'Favourites')}
          {onGroupOrder && (
            <button onClick={onGroupOrder}
              className={`relative pb-1 transition hover:text-suvai-primary ${active === 'group' ? 'text-suvai-ink' : 'text-suvai-muted'}`}>
              Group order
              {active === 'group' && <span className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-gradient-to-r from-suvai-gold to-suvai-primary" />}
            </button>
          )}
        </nav>

        <div className="ml-auto flex items-center gap-2.5">
          <LocationPicker area={area} areas={areas} onChange={onAreaChange}
            savedAddresses={savedAddresses} selectedAddressId={selectedAddressId}
            onSelectAddress={onSelectAddress} loggedIn={!!user} onLogin={onLogin} />
          {onGroupOrder && (
            <button onClick={onGroupOrder} aria-label="Group order" title="Group order"
              className={`flex h-10 w-10 items-center justify-center rounded-full border bg-suvai-surface shadow-card transition hover:border-suvai-gold active:scale-95 lg:hidden ${
                active === 'group' ? 'border-suvai-gold text-suvai-primary' : 'border-suvai-border text-suvai-ink'}`}>
              <UsersIcon />
            </button>
          )}
          <ThemeToggle />
          <CartButton count={cartCount} onClick={() => onCart?.()} />
          {user ? (
            <>
              <button onClick={() => (onNotifications ? onNotifications() : onNavigate('profile'))} aria-label="Notifications"
                className="relative flex h-10 w-10 items-center justify-center rounded-full border border-suvai-border bg-suvai-surface text-suvai-ink shadow-card transition hover:border-suvai-gold active:scale-95">
                <BellIcon />
                {unread > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-extrabold text-white">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>
              <button onClick={() => onNavigate('profile')} aria-label="Profile"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#D9A441] to-[#B07C1E] font-display font-bold text-[#2A1B05] shadow-glow ring-2 ring-suvai-gold/50 transition active:scale-95">
                {user.name.charAt(0).toUpperCase()}
              </button>
            </>
          ) : (
            <button onClick={onLogin}
              className="btn-deep rounded-full px-5 py-2 text-sm shadow-glow transition hover:brightness-125 active:scale-95">
              Login
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
