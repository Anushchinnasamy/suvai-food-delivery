import { useCallback, useEffect, useState } from 'react';
import { localImage } from '../utils/images';
import { addressKey, deliveryTimeLabel } from '../utils/format';
import { api, ApiClientError, type UserView } from '../api/client';
import type {
  AddressView, FavouriteView, HelpView, LoyaltyView, NotificationView, OrderView, PaymentMethodView,
  ProfileCouponView, ProfileView, ReferralView, SettingsView, WalletView,
} from '../api/types';
import { BottomNav, type NavTab } from '../components/BottomNav';
import { PageLoader, SmartImage, SuvaiSpinner } from '../components/Spinner';
import { useAutoDismiss } from '../hooks/useAutoDismiss';

export type ProfileSection = 'main' | 'addresses' | 'favourites' | 'wallet' | 'coupons'
  | 'refer' | 'notifications' | 'payments' | 'settings' | 'help' | 'edit';

const inputCls = 'w-full rounded-xl border border-suvai-border bg-suvai-surface px-3.5 py-2.5 outline-none focus:border-suvai-primary';

/** Premium Lucide-style line icons (inline SVG, consistent 1.8 stroke). */
type IconName = 'receipt' | 'heart' | 'ticket' | 'wallet' | 'pin' | 'bell' | 'card' | 'gift'
  | 'gear' | 'user' | 'help' | 'logout' | 'crown' | 'leaf' | 'star' | 'pencil' | 'shield'
  | 'home' | 'briefcase' | 'scooter' | 'sparkles' | 'phone' | 'copy' | 'check'
  | 'arrowRight' | 'chevronRight' | 'trendingUp' | 'arrowDown' | 'arrowUp';

const ICON_PATHS: Record<IconName, React.ReactNode> = {
  receipt: (<><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" /><path d="M8 7h8M8 11h8M8 15h5" /></>),
  heart: <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />,
  ticket: (<><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" /><path d="M13 5v2M13 11v2M13 17v2" /></>),
  wallet: (<><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" /><path d="M3 5v14a2 2 0 0 0 2 2h16v-5" /><path d="M18 12a2 2 0 0 0 0 4h4v-4Z" /></>),
  pin: (<><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></>),
  bell: (<><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>),
  card: (<><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></>),
  gift: (<><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13" /><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" /><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" /></>),
  gear: (<><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></>),
  user: (<><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>),
  help: (<><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" /></>),
  logout: (<><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></>),
  crown: (<><path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7Z" /><path d="M5 20h14" /></>),
  leaf: (<><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" /><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" /></>),
  star: <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z" />,
  pencil: (<><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /><path d="m15 5 4 4" /></>),
  shield: (<><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" /><path d="m9 12 2 2 4-4" /></>),
  home: (<><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></>),
  briefcase: (<><rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" /></>),
  scooter: (<><circle cx="5" cy="17" r="3" /><circle cx="19" cy="17" r="3" /><path d="M5 17h6l2-6h4" /><path d="M15 5h2l2 6" /></>),
  sparkles: (<><path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2Z" /><path d="M19 15l.9 2.6L22.5 18.5l-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9Z" /></>),
  phone: (<><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M12 18h.01" /></>),
  copy: (<><rect x="8" y="8" width="14" height="14" rx="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></>),
  check: <path d="M20 6 9 17l-5-5" />,
  arrowRight: (<><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>),
  chevronRight: <path d="m9 18 6-6-6-6" />,
  trendingUp: (<><path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></>),
  arrowDown: (<><path d="M12 5v14" /><path d="m19 12-7 7-7-7" /></>),
  arrowUp: (<><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></>),
};

function Icon({ name, size = 20, className = '', filled = false }: {
  name: IconName; size?: number; className?: string; filled?: boolean;
}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      className={`shrink-0 ${className}`} aria-hidden>
      {ICON_PATHS[name]}
    </svg>
  );
}

/** Profile Design A: deep-green sidebar + heritage dashboard (Model 2). */
export function ProfileScreen({ user, initialSection = 'main', onNavigate, onLogout, onOpenRestaurant, onUnreadChange, onSectionChange, onOpenDashboard }: {
  user: UserView;
  initialSection?: ProfileSection;
  onNavigate: (t: NavTab) => void;
  onLogout: () => void;
  onOpenRestaurant: (id: number) => void;
  onUnreadChange?: () => void;
  onSectionChange?: (s: ProfileSection) => void;
  onOpenDashboard?: (kind: 'admin' | 'restaurant' | 'delivery') => void;
}) {
  const [section, setSectionState] = useState<ProfileSection>(initialSection);
  // Section changes are real navigation: App pushes them on the
  // history stack so back returns to the previous section/screen.
  const setSection = (s: ProfileSection) => { if (onSectionChange) onSectionChange(s); else setSectionState(s); };
  const [profile, setProfile] = useState<ProfileView | null>(null);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [favCount, setFavCount] = useState<number | null>(null);
  const [unread, setUnread] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const showToast = useCallback((m: string) => setToast(m), []);
  const loadProfile = useCallback(() => {
    api.get<ProfileView>('/api/v1/profile').then(setProfile).catch(() => {});
  }, []);
  useEffect(loadProfile, [loadProfile, section]);
  useEffect(() => {
    api.get<OrderView[]>('/api/v1/orders').then(setOrders).catch(() => {});
    api.get<FavouriteView[]>('/api/v1/profile/favourites').then((l) => setFavCount(l.length)).catch(() => {});
    api.get<{ unread: number }>('/api/v1/notifications/unread-count').then((r) => setUnread(r.unread)).catch(() => {});
  }, [section]);
  const toastFading = useAutoDismiss(toast, () => setToast(null));
  useEffect(() => { window.scrollTo(0, 0); }, [section]);

  const name = profile?.name ?? user.name;
  const initials = name.split(' ').map((w) => w.charAt(0)).slice(0, 2).join('').toUpperCase();
  const titles: Record<ProfileSection, string> = {
    main: 'My Profile', addresses: 'Saved addresses', favourites: 'Favourites', wallet: 'Suvai wallet',
    coupons: 'Offers & coupons', refer: 'Refer & earn', notifications: 'Notifications',
    payments: 'Payment methods', settings: 'Settings', help: 'Help & support', edit: 'Edit profile',
  };
  const now = new Date();
  const ordersThisMonth = orders.filter((o) => {
    const d = new Date(o.createdAt);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
  const savings = orders.reduce((a, o) => a + (o.couponDiscount ?? 0)
    + (o.deliveryFee === 0 && o.itemSubtotal >= 299 ? 29 : 0), 0);

  type MenuItem = { icon: IconName; label: string; target?: ProfileSection; action?: () => void; badge?: string };
  const menu: MenuItem[] = [
    { icon: 'receipt', label: 'My Orders', action: () => onNavigate('orders'), badge: orders.length ? String(orders.length) : undefined },
    { icon: 'heart', label: 'Favourites', target: 'favourites', badge: favCount ? String(favCount) : undefined },
    { icon: 'ticket', label: 'Offers', target: 'coupons' },
    { icon: 'wallet', label: 'Wallet', target: 'wallet' },
    { icon: 'pin', label: 'Addresses', target: 'addresses' },
    { icon: 'bell', label: 'Notifications', target: 'notifications', badge: unread ? String(unread) : undefined },
    { icon: 'card', label: 'Payments', target: 'payments' },
    { icon: 'gift', label: 'Refer & Earn', target: 'refer' },
    { icon: 'gear', label: 'Settings', target: 'settings' },
    { icon: 'user', label: 'Profile', target: 'main' },
    ...(onOpenDashboard ? [
      { icon: 'shield' as IconName, label: 'Admin Dashboard', action: () => onOpenDashboard('admin') },
      { icon: 'briefcase' as IconName, label: 'Restaurant Dashboard', action: () => onOpenDashboard('restaurant') },
      { icon: 'scooter' as IconName, label: 'Delivery Dashboard', action: () => onOpenDashboard('delivery') },
    ] : []),
  ];
  const isActive = (m: MenuItem) => m.target === section || (section === 'edit' && m.target === 'main');
  const go = (m: MenuItem) => (m.action ? m.action() : setSection(m.target ?? 'main'));

  const stats: { icon: IconName; bg: string; value: string; label: string; sub: string; action?: () => void }[] = [
    { icon: 'receipt', bg: '#124A2A', value: String(orders.length), label: 'Total Orders',
      sub: ordersThisMonth ? `${ordersThisMonth} this month` : 'Your order history', action: () => onNavigate('orders') },
    { icon: 'wallet', bg: '#D9A441', value: `₹${profile?.walletBalance ?? 0}`, label: 'Wallet Balance',
      sub: `${profile?.loyaltyPoints ?? 0} loyalty points`, action: () => setSection('wallet') },
    { icon: 'heart', bg: '#B5441A', value: String(favCount ?? 0), label: 'Favourites',
      sub: 'Saved restaurants', action: () => setSection('favourites') },
    { icon: 'leaf', bg: '#176B34', value: `₹${savings}`, label: 'Total Savings',
      sub: 'Coupons + free delivery', action: () => setSection('coupons') },
  ];

  return (
    <div className="min-h-dvh w-full bg-suvai-cream text-suvai-ink">
      <div className="flex w-full items-stretch">
        {/* ---- Deep-green sidebar (desktop) ---- */}
        <aside className="sticky top-[65px] hidden h-[calc(100dvh-65px)] w-72 shrink-0 flex-col overflow-y-auto p-5 text-[#FFF3E2] lg:flex"
          style={{ background: 'linear-gradient(180deg,#124A2A 0%,#0E3A21 55%,#0B3520 100%)' }}>
          <div className="flex items-center gap-3">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full font-display text-xl font-extrabold text-[#2A1B05] ring-2 ring-[#D9A441]"
              style={{ background: 'linear-gradient(135deg,#EBCB8B,#D9A441)' }}>{initials}</span>
            <div className="min-w-0">
              <div className="truncate font-display font-extrabold">{name}</div>
              <div className="truncate text-xs text-[#FFF3E2]/75">{profile?.email ?? user.email}</div>
              <span className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[#D9A441]/20 px-2 py-0.5 text-[11px] font-extrabold text-[#EBCB8B]"><Icon name="crown" size={13} /> Gold Member</span>
            </div>
          </div>
          <nav className="mt-6 space-y-1" aria-label="Profile">
            {menu.map((m) => (
              <button key={m.label} onClick={() => go(m)} aria-current={isActive(m) ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left font-display text-sm font-semibold transition active:scale-[0.98] ${
                  isActive(m) ? 'bg-[#FFF3E2] text-[#124A2A] shadow-card' : 'text-[#FFF3E2]/90 hover:bg-white/10'}`}>
                <span className={`flex w-6 items-center justify-center ${isActive(m) ? 'text-[#124A2A]' : 'text-[#EBCB8B]'}`}><Icon name={m.icon} size={19} /></span>
                <span className="flex-1">{m.label}</span>
                {m.badge && <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${isActive(m) ? 'bg-[#124A2A] text-[#FFF3E2]' : 'bg-[#D9A441] text-[#2A1B05]'}`}>{m.badge}</span>}
              </button>
            ))}
          </nav>
          <div className="mt-6 rounded-card border border-[#D9A441]/40 bg-white/5 p-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#D9A441]/20 text-[#EBCB8B]"><Icon name="gift" size={22} /></div>
            <div className="mt-1 font-display font-extrabold">Get ₹100 OFF</div>
            <p className="text-xs text-[#FFF3E2]/80">on your next order above ₹299 · FIRST100</p>
            <button onClick={() => onNavigate('home')}
              className="mt-3 rounded-full bg-[#D9A441] px-4 py-1.5 font-display text-sm font-bold text-[#2A1B05] transition active:scale-95">
              <span className="inline-flex items-center gap-1.5">Order Now <Icon name="arrowRight" size={15} /></span>
            </button>
          </div>
          <div className="mt-auto space-y-1 pt-6">
            <button onClick={() => setSection('help')}
              className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left font-display text-sm font-semibold transition ${section === 'help' ? 'bg-[#FFF3E2] text-[#124A2A]' : 'text-[#FFF3E2]/90 hover:bg-white/10'}`}>
              <span className={`flex w-6 items-center justify-center ${section === 'help' ? 'text-[#124A2A]' : 'text-[#EBCB8B]'}`}><Icon name="help" size={19} /></span> Help &amp; Support
            </button>
            <button onClick={onLogout}
              className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left font-display text-sm font-semibold text-[#FFF3E2]/90 transition hover:bg-white/10">
              <span className="flex w-6 items-center justify-center text-[#EBCB8B]"><Icon name="logout" size={19} /></span> Log Out
            </button>
          </div>
        </aside>

        {/* ---- Main ---- */}
        <main key={section} className="animate-fade-up min-w-0 flex-1 px-4 pb-24 pt-5 sm:px-6 lg:px-8 lg:pb-12">
          {/* Mobile chips */}
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:hidden" aria-label="Profile sections">
            {menu.map((m) => (
              <button key={m.label} onClick={() => go(m)}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 font-display text-sm font-semibold transition active:scale-95 ${
                  isActive(m) ? 'border-transparent text-[#FFF3E2]' : 'border-suvai-border bg-suvai-surface text-suvai-ink'}`}
                style={isActive(m) ? { background: '#124A2A' } : undefined}>
                <span className="inline-flex items-center gap-1.5"><Icon name={m.icon} size={15} className={isActive(m) ? 'text-[#EBCB8B]' : 'text-suvai-accent'} />{m.label}{m.badge ? ` (${m.badge})` : ''}</span>
              </button>
            ))}
            <button onClick={onLogout} className="shrink-0 rounded-full border border-suvai-border bg-suvai-surface px-3.5 py-1.5 font-display text-sm font-semibold"><span className="inline-flex items-center gap-1.5"><Icon name="logout" size={15} className="text-suvai-accent" />Log Out</span></button>
          </div>

          <div className="mt-2 text-sm text-suvai-muted">Home / <span className="font-semibold text-suvai-ink">{titles[section]}</span></div>
          <h1 className="mt-1 font-display text-3xl font-extrabold sm:text-4xl" style={{ color: 'rgb(var(--suvai-ink))' }}>
            {titles[section]} {section === 'main' && <span className="font-script text-2xl font-normal text-suvai-primary sm:text-3xl">taste of home</span>}
          </h1>
          {section === 'main' && <p className="mt-1 text-suvai-muted">Manage your personal details, addresses and favourites.</p>}

          <div className="mt-5 space-y-5">
            {section === 'main' && (
              <>
                <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                  {stats.map((st, i) => (
                    <button key={st.label} onClick={st.action} style={{ animationDelay: `${i * 60}ms` }}
                      className="animate-fade-up flex items-center gap-3 rounded-card border border-suvai-border bg-suvai-surface p-4 text-left shadow-card transition active:scale-[0.98]">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white shadow-card ring-2 ring-white/40" style={{ background: st.bg }}><Icon name={st.icon} size={22} /></span>
                      <span className="min-w-0">
                        <span className="block truncate font-display text-2xl font-extrabold">{st.value}</span>
                        <span className="block text-sm font-semibold">{st.label}</span>
                        <span className="flex items-center gap-1 truncate text-xs text-suvai-muted">{st.label === 'Total Orders' && ordersThisMonth > 0 && <Icon name="trendingUp" size={13} className="text-suvai-accent" />}{st.sub}</span>
                      </span>
                    </button>
                  ))}
                </section>
                <div className="grid items-start gap-5 xl:grid-cols-[1.35fr_1fr]">
                  <EditProfile name={name} user={user} profile={profile} toast={showToast} done={loadProfile} />
                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="font-display text-lg font-extrabold">Saved Addresses</h2>
                      <button onClick={() => setSection('addresses')} className="font-display text-sm font-bold text-suvai-accent">Manage</button>
                    </div>
                    <div className="space-y-4"><Addresses toast={showToast} compact /></div>
                  </div>
                </div>
                <section className="rounded-card border border-suvai-border bg-suvai-surface p-5 shadow-card">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="font-display text-lg font-extrabold">Favourite Restaurants</h2>
                    <button onClick={() => setSection('favourites')} className="font-display text-sm font-bold text-suvai-accent"><span className="inline-flex items-center gap-0.5">View All <Icon name="chevronRight" size={15} /></span></button>
                  </div>
                  <Favourites toast={showToast} onOpenRestaurant={onOpenRestaurant} row />
                </section>
              </>
            )}
            {section === 'edit' && <EditProfile name={name} user={user} profile={profile} toast={showToast} done={loadProfile} />}
            {section === 'addresses' && <Addresses toast={showToast} />}
            {section === 'favourites' && <Favourites toast={showToast} onOpenRestaurant={onOpenRestaurant} />}
            {section === 'wallet' && <Wallet toast={showToast} />}
            {section === 'coupons' && <Coupons toast={showToast} />}
            {section === 'refer' && <Refer toast={showToast} />}
            {section === 'notifications' && <Notifications toast={showToast} onUnreadChange={() => { onUnreadChange?.(); setUnread(0); }} />}
            {section === 'payments' && <Payments toast={showToast} />}
            {section === 'settings' && <Settings toast={showToast} />}
            {section === 'help' && <Help toast={showToast} />}
          </div>
        </main>
      </div>
      {toast && (
        <button onClick={() => setToast(null)}
          className={`animate-fade-up fixed inset-x-4 bottom-24 z-[60] mx-auto max-w-md rounded-xl bg-suvai-deep border border-suvai-border px-4 py-3 text-sm font-semibold text-white shadow-card md:bottom-6 ${toastFading ? 'toast-fading' : ''}`}>
          {toast}
        </button>
      )}
      <BottomNav active={section === 'favourites' ? 'favourites' : 'profile'} onNavigate={onNavigate} />
    </div>
  );
}

function err(e: unknown, fallback: string) {
  return e instanceof ApiClientError ? e.message : fallback;
}
function Card({ children }: { children: React.ReactNode }) {
  return <section className="animate-fade-up rounded-card border border-suvai-border bg-suvai-surface p-5 shadow-card">{children}</section>;
}
function Empty({ icon, text }: { icon: IconName; text: string }) {
  return (
    <div className="py-8 text-center text-suvai-muted">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-suvai-accentSoft text-suvai-accent"><Icon name={icon} size={26} /></div>
      <p className="mt-2 text-sm font-semibold">{text}</p>
    </div>
  );
}

function EditProfile({ name, user, profile, toast, done }: {
  name: string; user: UserView; profile: ProfileView | null; toast: (m: string) => void; done: () => void;
}) {
  const savedName = name;
  const savedEmail = profile?.email ?? user.email ?? '';
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(savedName);
  const [email, setEmail] = useState(savedEmail);
  const [busy, setBusy] = useState(false);
  // Keep fields in sync with the backend profile while not editing.
  useEffect(() => { if (!editing) { setValue(savedName); setEmail(savedEmail); } }, [savedName, savedEmail, editing]);
  const unchanged = value.trim() === savedName.trim()
    && email.trim().toLowerCase() === savedEmail.trim().toLowerCase();
  const emailValid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  function cancel() { setValue(savedName); setEmail(savedEmail); setEditing(false); }
  async function save() {
    if (!value.trim()) { toast('Name is required'); return; }
    if (!emailValid) { toast('Enter a valid email address'); return; }
    setBusy(true);
    try {
      // Backend-linked: profile-service updates display name and forwards
      // the email change to auth-service (validated + unique there).
      await api.put('/api/v1/profile', { name: value.trim(), email: email.trim().toLowerCase() });
      toast('Profile updated');
      setEditing(false);
      done();
    } catch (e) { toast(err(e, 'Could not update profile')); }
    finally { setBusy(false); }
  }
  const fieldCls = (editable: boolean) => `${inputCls} mt-1 ${editable ? '' : 'bg-suvai-cream text-suvai-muted'}`;
  return (
    <section className="animate-fade-up rounded-card border border-suvai-border bg-suvai-surface p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold">Personal Details</h2>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-suvai-accentSoft px-3 py-1 text-xs font-extrabold text-suvai-accent"><Icon name="crown" size={13} /> Gold Member</span>
          {!editing && (
            <button onClick={() => setEditing(true)}
              className="rounded-full px-4 py-1.5 font-display text-sm font-bold text-[#FFF3E2] shadow-card transition active:scale-95"
              style={{ background: '#124A2A' }}>
              <span className="inline-flex items-center gap-1.5"><Icon name="pencil" size={14} /> Edit Profile</span>
            </button>
          )}
        </div>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label className="text-sm text-suvai-muted" htmlFor="profile-name">Full Name</label>
          <input id="profile-name" className={fieldCls(editing)} value={value} disabled={!editing}
            onChange={(e) => setValue(e.target.value)} placeholder="Your name" />
        </div>
        <div>
          <label className="text-sm text-suvai-muted" htmlFor="profile-email">Email Address</label>
          <input id="profile-email" type="email" className={fieldCls(editing)} value={email} disabled={!editing}
            onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          {editing && email.trim() && !emailValid && (
            <p className="mt-1 text-xs font-semibold text-red-500">Enter a valid email address</p>
          )}
        </div>
        <div>
          <label className="text-sm text-suvai-muted">Phone Number</label>
          <input className={fieldCls(false)} value={profile?.mobile ?? user.mobile ?? ''} disabled />
          <p className="mt-1 text-xs text-suvai-muted">Mobile is your login ID — change requires OTP verification.</p>
        </div>
        <div>
          <label className="text-sm text-suvai-muted">Referral Code</label>
          <input className={fieldCls(false)} value={profile?.referralCode ?? user.referralCode ?? ''} disabled />
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-xs text-suvai-muted"><Icon name="shield" size={15} className="text-suvai-accent" /> Your information is safe and encrypted.</span>
        {editing ? (
          <div className="flex gap-2">
            <button onClick={cancel} disabled={busy}
              className="rounded-full border border-suvai-border px-5 py-2.5 font-display font-bold transition active:scale-95 disabled:opacity-50">
              Cancel
            </button>
            <button onClick={save} disabled={busy || unchanged || !value.trim() || !emailValid}
              className="rounded-full px-6 py-2.5 font-display font-bold text-[#FFF3E2] shadow-card transition active:scale-95 disabled:opacity-50"
              style={{ background: '#124A2A' }}>
              {busy ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="cream" />Saving…</span> : unchanged ? 'No changes' : 'Save Changes'}
            </button>
          </div>
        ) : (
          <span className="text-xs font-semibold text-suvai-muted">Tap Edit Profile to change your name or email.</span>
        )}
      </div>
    </section>
  );
}

function Addresses({ toast, compact = false }: { toast: (m: string) => void; compact?: boolean }) {
  const [list, setList] = useState<AddressView[]>([]);
  const [editing, setEditing] = useState<AddressView | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ label: 'Home', flat: '', street: '', landmark: '', city: 'Chennai', pinCode: '', receiverName: '', receiverPhone: '', isDefault: false });
  const load = useCallback(() => {
    api.getFresh<AddressView[]>('/api/v1/profile/addresses').then(setList).catch((e) => toast(err(e, 'Could not load addresses')));
  }, [toast]);
  useEffect(load, [load]);
  function startEdit(a?: AddressView) {
    setEditing(a ?? null);
    setForm(a ? { label: a.label, flat: a.flat, street: a.street, landmark: a.landmark ?? '', city: a.city,
      pinCode: a.pinCode ?? '', receiverName: a.receiverName ?? '', receiverPhone: a.receiverPhone ?? '', isDefault: a.isDefault }
      : { label: 'Home', flat: '', street: '', landmark: '', city: 'Chennai', pinCode: '', receiverName: '', receiverPhone: '', isDefault: false });
    setShowForm(true);
  }
  const [saving, setSaving] = useState(false);
  const alreadySaved = list.some((a) => addressKey(a) === addressKey(form)
    && (!form.isDefault || a.isDefault) && a.id !== editing?.id)
    || (!!editing && addressKey(editing) === addressKey(form) && editing.isDefault === form.isDefault);
  async function save() {
    if (!form.flat.trim() || !form.street.trim() || !form.city.trim()) {
      toast('Please fill flat, street and city'); return;
    }
    if (form.pinCode && !/^\d{6}$/.test(form.pinCode.trim())) {
      toast('Please enter a valid 6-digit PIN code'); return;
    }
    if (form.receiverPhone && !/^[6-9]\d{9}$/.test(form.receiverPhone.replace(/\D/g, '').slice(-10))) {
      toast('Please enter a valid 10-digit receiver phone'); return;
    }
    if (saving || alreadySaved) { if (alreadySaved) toast('Already saved'); return; }
    setSaving(true);
    try {
      if (editing) await api.put(`/api/v1/profile/addresses/${editing.id}`, form);
      else await api.post('/api/v1/profile/addresses', form);
      setShowForm(false); load(); toast('Address saved');
    } catch (e) { toast(err(e, 'Could not save address')); }
    finally { setSaving(false); }
  }
  return (
    <>
      {list.length === 0 && !showForm && <Card><Empty icon="pin" text="No saved addresses yet." /></Card>}
      {(compact ? list.slice(0, 2) : list).map((a) => (
        <Card key={a.id}>
          <div className="flex items-start gap-2">
            <div className="flex-1">
              <span className="mr-2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-white" style={{ background: a.label === 'Work' ? '#D9A441' : '#124A2A' }}><Icon name={a.label === 'Work' ? 'briefcase' : a.label === 'Home' ? 'home' : 'pin'} size={18} /></span><span className="font-display font-extrabold">{a.label}</span>
              {a.isDefault && <span className="ml-2 rounded-full bg-suvai-accentSoft px-2 py-0.5 text-xs font-extrabold text-suvai-accent">DEFAULT</span>}
              <div className="mt-1 text-sm text-suvai-muted">
                {[a.flat, a.street, a.landmark, a.city, a.pinCode].filter(Boolean).join(', ')}
              </div>
              {a.receiverName && <div className="text-sm text-suvai-muted">{a.receiverName} · {a.receiverPhone}</div>}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {!a.isDefault && (
              <button onClick={async () => { await api.put(`/api/v1/profile/addresses/${a.id}/default`); load(); toast(`${a.label} is now your default`); }}
                className="rounded-xl bg-suvai-accent px-4 py-2 text-sm font-semibold text-white">Set default</button>
            )}
            <button onClick={() => startEdit(a)}
              className="rounded-xl border border-suvai-border px-4 py-2 text-sm font-semibold">Edit</button>
            <button onClick={async () => { await api.delete(`/api/v1/profile/addresses/${a.id}`); load(); toast('Address deleted'); }}
              className="rounded-xl border border-red-900 px-4 py-2 text-sm font-semibold">Delete</button>
          </div>
        </Card>
      ))}
      {showForm ? (
        <Card>
          <h2 className="font-extrabold">{editing ? 'Edit address' : 'Add address'}</h2>
          <div className="mt-3 flex gap-2">
            {['Home', 'Work', 'Other'].map((l) => (
              <button key={l} onClick={() => setForm({ ...form, label: l })}
                className={`rounded-full border px-4 py-1.5 text-sm font-bold ${form.label === l ? 'border-suvai-primary bg-suvai-primary text-white' : 'border-suvai-border'}`}>
                {l}
              </button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input className={inputCls} placeholder="Flat / house no. *" value={form.flat} onChange={(e) => setForm({ ...form, flat: e.target.value })} />
            <input className={inputCls} placeholder="Street / area *" value={form.street} onChange={(e) => setForm({ ...form, street: e.target.value })} />
            <input className={inputCls} placeholder="Landmark" value={form.landmark} onChange={(e) => setForm({ ...form, landmark: e.target.value })} />
            <div className="flex gap-3">
              <input className={inputCls} placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
              <input className={inputCls} placeholder="PIN" inputMode="numeric" value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} />
            </div>
            <input className={inputCls} placeholder="Receiver name" value={form.receiverName} onChange={(e) => setForm({ ...form, receiverName: e.target.value })} />
            <input className={inputCls} placeholder="Receiver phone" inputMode="tel" value={form.receiverPhone} onChange={(e) => setForm({ ...form, receiverPhone: e.target.value })} />
          </div>
          <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={form.isDefault}
              onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} className="h-4 w-4 accent-[#124A2A]" />
            Set as default address (auto-filled at checkout)
          </label>
          <div className="mt-4 flex gap-2">
            <button onClick={save} disabled={saving || alreadySaved}
              className="flex-1 rounded-xl bg-suvai-primary py-3 font-semibold text-white disabled:opacity-60">
              {saving ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="cream" />Saving…</span> : alreadySaved ? <span className="inline-flex items-center gap-1.5"><Icon name="check" size={16} /> Already saved</span> : 'Save address'}</button>
            <button onClick={() => setShowForm(false)} className="rounded-xl border border-suvai-border px-5 py-3 font-semibold">Cancel</button>
          </div>
        </Card>
      ) : (
        <button onClick={() => startEdit()}
          className="w-full rounded-xl bg-suvai-primary py-3.5 font-extrabold text-white shadow-card transition active:scale-[0.99]">
          + Add New Address
        </button>
      )}
    </>
  );
}

function Favourites({ toast, onOpenRestaurant, row = false }: {
  toast: (m: string) => void; onOpenRestaurant: (id: number) => void; row?: boolean;
}) {
  const [list, setList] = useState<FavouriteView[] | null>(null);
  const load = useCallback(() => {
    api.get<FavouriteView[]>('/api/v1/profile/favourites').then(setList)
      .catch((e) => { setList([]); toast(err(e, 'Could not load favourites')); });
  }, [toast]);
  useEffect(load, [load]);
  if (list === null) return <Card><PageLoader compact label="Loading favourites…" /></Card>;
  if (list.length === 0) return row ? <Empty icon="heart" text="No favourites yet — tap a heart on any restaurant." /> : <Card><Empty icon="heart" text="No favourites yet — tap a heart on any restaurant." /></Card>;
  return (
    <div className={row ? "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" : "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"}>
      {(row ? list.slice(0, 4) : list).map((r) => (
        <article key={r.restaurantId} className="animate-fade-up overflow-hidden rounded-card border border-suvai-border bg-suvai-surface shadow-card">
          {r.imageUrl && (
            <div className="relative cursor-pointer" onClick={() => onOpenRestaurant(r.restaurantId)}>
              <div className="h-36"><SmartImage src={localImage(r.imageUrl, r.name ?? '')} alt={r.name ?? ''} className="h-full w-full object-cover" /></div>
              {r.offerText && <span className="absolute bottom-2 left-2 rounded-md bg-suvai-primary px-2 py-1 text-xs font-extrabold text-white">{r.offerText}</span>}
            </div>
          )}
          <div className="p-4">
            <div className="flex items-start justify-between gap-2">
              <button onClick={() => onOpenRestaurant(r.restaurantId)} className="text-left font-semibold leading-tight">
                {r.name ?? `Restaurant #${r.restaurantId}`}
              </button>
              <button aria-label="Remove favourite"
                onClick={async () => { await api.delete(`/api/v1/profile/favourites/${r.restaurantId}`); load(); toast('Removed from favourites'); }}
                className="text-red-500 transition active:scale-125"><Icon name="heart" size={20} filled /></button>
            </div>
            {r.rating != null && (
              <div className="mt-1 flex items-center gap-2 text-sm">
                <span className="inline-flex items-center gap-1 rounded-md bg-suvai-accent px-1.5 py-0.5 text-xs font-bold text-white"><Icon name="star" size={11} filled /> {r.rating}</span>
                <span>· {deliveryTimeLabel(r.deliveryTime)}</span>
                <span className="text-suvai-muted">· {r.distanceKm} km</span>
              </div>
            )}
            {r.cuisines && <div className="mt-1 truncate text-sm text-suvai-muted">{r.cuisines}</div>}
            <button onClick={() => onOpenRestaurant(r.restaurantId)}
              className="mt-3 w-full rounded-xl bg-suvai-primary py-2.5 font-extrabold text-white transition active:scale-[0.99]">
              View menu
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

function Wallet({ toast }: { toast: (m: string) => void }) {
  const [wallet, setWallet] = useState<WalletView | null>(null);
  const [loyalty, setLoyalty] = useState<LoyaltyView | null>(null);
  const [amount, setAmount] = useState(200);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.get<WalletView>('/api/v1/wallet').then(setWallet).catch((e) => toast(err(e, 'Could not load wallet')));
    api.get<LoyaltyView>('/api/v1/profile/loyalty').then(setLoyalty).catch(() => {});
  }, [toast]);
  useEffect(load, [load]);
  return (
    <>
      <section className="animate-fade-up rounded-card bg-gradient-to-r from-suvai-accent to-[#0E3A21] p-5 text-white shadow-card">
        <div className="text-sm font-bold text-white/85">Suvai wallet balance</div>
        <div key={wallet?.balance} className="animate-pop mt-1 text-4xl font-extrabold">₹{wallet?.balance ?? 0}</div>
        <div className="mt-1 flex items-center gap-1.5 text-sm text-white/85"><Icon name="star" size={15} filled className="text-[#EBCB8B]" /> {loyalty?.points ?? 0} loyalty points · 1 point per ₹10 delivered</div>
        <div className="mt-4 flex flex-wrap gap-2">
          {[100, 200, 500, 1000].map((a) => (
            <button key={a} onClick={() => setAmount(a)}
              className={`rounded-full px-4 py-1.5 text-sm font-extrabold transition ${amount === a ? 'bg-suvai-surface text-suvai-accent' : 'bg-white/20 text-white'}`}>
              ₹{a}
            </button>
          ))}
          <input type="number" min={10} max={10000} value={amount}
            onChange={(e) => setAmount(Number(e.target.value) || 0)}
            className="w-24 rounded-full bg-white/20 px-3 py-1.5 text-sm font-extrabold text-white outline-none placeholder:text-white/70"
            placeholder="Custom" />
        </div>
        <button disabled={busy} onClick={async () => {
            setBusy(true);
            try {
              setWallet(await api.post<WalletView>('/api/v1/wallet/topup',
                { amount, idempotencyKey: crypto.randomUUID() }));
              toast(`₹${amount} added to your wallet`);
            } catch (e) { toast(err(e, 'Could not add money')); }
            finally { setBusy(false); }
          }}
          className="mt-4 w-full rounded-xl bg-suvai-surface py-3 font-extrabold text-suvai-accent transition active:scale-[0.99] disabled:opacity-60">
          {busy ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="gold" />Adding money…</span> : 'Add money (simulated)'}
        </button>
      </section>
      <Card>
        <h2 className="font-extrabold">Transactions</h2>
        {!wallet || wallet.transactions.length === 0
          ? <Empty icon="wallet" text="No wallet transactions yet." />
          : (
            <div className="mt-2 divide-y divide-suvai-border">
              {wallet.transactions.map((t, i) => (
                <div key={t.id} style={{ animationDelay: `${i * 40}ms` }}
                  className="animate-fade-up flex items-center gap-3 py-3">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-extrabold ${
                    t.amount >= 0 ? 'bg-suvai-accentSoft text-suvai-accent' : 'tone-danger'}`}>
                    <Icon name={t.amount >= 0 ? 'arrowDown' : 'arrowUp'} size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold">{t.reason}</div>
                    <div className="text-xs text-suvai-muted">
                      {new Date(t.createdAt).toLocaleString()}{t.orderId ? ` · ${t.orderId}` : ''} · Balance ₹{t.balanceAfter}
                    </div>
                  </div>
                  <span className={`font-extrabold ${t.amount >= 0 ? 'text-suvai-accent' : 'text-red-400'}`}>
                    {t.amount >= 0 ? '+' : '−'}₹{Math.abs(t.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
      </Card>
    </>
  );
}

function Coupons({ toast }: { toast: (m: string) => void }) {
  const [list, setList] = useState<ProfileCouponView[]>([]);
  useEffect(() => {
    api.get<ProfileCouponView[]>('/api/v1/profile/coupons').then(setList)
      .catch((e) => toast(err(e, 'Could not load coupons')));
  }, [toast]);
  return (
    <>
      {list.map((c) => (
        <div key={c.code} className="animate-fade-up flex items-center justify-between rounded-card border-2 border-dashed border-suvai-border bg-suvai-surface px-5 py-4 shadow-card">
          <div>
            <span className="font-extrabold text-suvai-primary">{c.code}</span>
            <span className="ml-2 rounded-full bg-suvai-accentSoft px-2 py-0.5 text-xs font-extrabold text-suvai-accent">{c.status}</span>
            <div className="mt-1 text-sm text-suvai-muted">{c.description}</div>
          </div>
          <button onClick={async () => {
              try { await navigator.clipboard.writeText(c.code); toast(`${c.code} copied`); }
              catch { toast(c.code); }
            }}
            className="shrink-0 rounded-xl bg-suvai-primary px-4 py-2 text-sm font-extrabold text-white transition active:scale-95">
            Copy
          </button>
        </div>
      ))}
      <p className="text-center text-xs text-suvai-muted">Apply coupons at checkout. Conditions apply per coupon.</p>
    </>
  );
}

function Refer({ toast }: { toast: (m: string) => void }) {
  const [data, setData] = useState<ReferralView | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    api.get<ReferralView>('/api/v1/referrals').then(setData)
      .catch((e) => toast(err(e, 'Could not load referrals')));
  }, [toast]);
  const code = data?.referralCode ?? '…';
  async function copy() {
    try { await navigator.clipboard.writeText(code); setCopied(true); toast('Referral code copied'); }
    catch { toast(code); }
  }
  async function share() {
    const text = `Order tasty food on Suvai with my referral code ${code} and we both win!`;
    if (navigator.share) { try { await navigator.share({ title: 'Suvai', text }); } catch { /* dismissed */ } }
    else copy();
  }
  return (
    <>
      <section className="animate-fade-up rounded-card bg-gradient-to-r from-suvai-deep to-[#0E3A21] p-5 text-center text-white shadow-card">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#D9A441]/20 text-[#EBCB8B]"><Icon name="gift" size={27} /></div>
        <h2 className="mt-2 text-xl font-extrabold">Refer friends, earn ₹{data?.rewardPerReferral ?? 100}</h2>
        <p className="mx-auto mt-1 max-w-sm text-sm text-white/85">
          When your friend signs up with your code and their first order is delivered,
          ₹{data?.rewardPerReferral ?? 100} is credited to your Suvai wallet.
        </p>
        <button onClick={copy}
          className="animate-pop mx-auto mt-4 block rounded-xl border-2 border-dashed border-white/60 bg-white/10 px-6 py-3 text-xl font-semibold tracking-widest transition active:scale-95">
          <span className="inline-flex items-center gap-2.5">{code}<Icon name={copied ? 'check' : 'copy'} size={18} /></span>
        </button>
        <div className="mt-4 flex gap-2">
          <button onClick={copy} className="flex-1 rounded-xl bg-suvai-surface py-3 font-semibold text-suvai-primary transition active:scale-[0.99]">Copy code</button>
          <button onClick={share} className="flex-1 rounded-xl bg-white/20 py-3 font-semibold text-white transition active:scale-[0.99]">Share</button>
        </div>
        <div className="mt-4 text-sm font-bold text-white/90">Total earned so far: ₹{data?.totalEarned ?? 0}</div>
      </section>
      <Card>
        <h2 className="font-extrabold">Rewards</h2>
        {!data || data.rewards.length === 0
          ? <Empty icon="gift" text="No referral rewards yet. Share your code to start earning!" />
          : data.rewards.map((r, i) => (
            <div key={i} className="flex items-center justify-between border-b border-suvai-border py-3 last:border-0">
              <div>
                <div className="text-sm font-bold">Friend's first delivered order</div>
                <div className="text-xs text-suvai-muted">{r.orderId} · {new Date(r.createdAt).toLocaleDateString()}</div>
              </div>
              <span className="font-extrabold text-suvai-accent">+₹{r.amount} · {r.status}</span>
            </div>
          ))}
      </Card>
    </>
  );
}

function Notifications({ toast, onUnreadChange }: {
  toast: (m: string) => void; onUnreadChange?: () => void;
}) {
  const [list, setList] = useState<NotificationView[]>([]);
  const load = useCallback(() => {
    api.get<NotificationView[]>('/api/v1/notifications').then(setList)
      .catch((e) => toast(err(e, 'Could not load notifications')));
  }, [toast]);
  useEffect(load, [load]);
  const unread = list.filter((n) => !n.read).length;
  return (
    <>
      {unread > 0 && (
        <button onClick={async () => {
            await api.put('/api/v1/notifications/read-all'); load(); onUnreadChange?.();
          }}
          className="w-full rounded-xl bg-suvai-primary py-3 font-extrabold text-white shadow-card transition active:scale-[0.99]">
          Mark all as read ({unread})
        </button>
      )}
      {list.length === 0 && <Card><Empty icon="bell" text="No notifications yet." /></Card>}
      {list.map((n, i) => (
        <button key={n.id} style={{ animationDelay: `${i * 40}ms` }}
          onClick={async () => {
            if (!n.read) { await api.put(`/api/v1/notifications/${n.id}/read`); load(); onUnreadChange?.(); }
          }}
          className={`animate-fade-up w-full rounded-card p-4 text-left shadow-card transition active:scale-[0.99] ${
            n.read ? 'bg-suvai-surface' : 'border border-suvai-primary/30 bg-suvai-accentSoft'}`}>
          <div className="flex items-start gap-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-suvai-accentSoft text-suvai-accent"><Icon name={n.type === 'ORDER' ? 'scooter' : n.type === 'WELCOME' ? 'sparkles' : 'bell'} size={19} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-extrabold">{n.title}</span>
                {!n.read && <span className="h-2 w-2 shrink-0 rounded-full bg-suvai-primary" />}
              </div>
              <div className="text-sm text-suvai-muted">{n.body}</div>
              <div className="mt-1 text-xs text-suvai-muted">
                {new Date(n.createdAt).toLocaleString()}{n.orderId ? ` · ${n.orderId}` : ''}
              </div>
            </div>
          </div>
        </button>
      ))}
    </>
  );
}

function maskDetail(type: string, detail: string): string {
  if (type === 'CARD') { const d = detail.replace(/[^0-9]/g, '');
    return d.length >= 4 ? `Card •••• ${d.slice(-4)}` : 'Card'; }
  return detail.trim().replace(/(?<=.).(?=[^@]*@)/g, '*');
}

function Payments({ toast }: { toast: (m: string) => void }) {
  const [list, setList] = useState<PaymentMethodView[]>([]);
  const [type, setType] = useState('UPI');
  const [detail, setDetail] = useState('');
  const [label, setLabel] = useState('');
  const [makeDefault, setMakeDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const alreadySaved = detail.trim() !== '' && list.some((x) => x.type === type
    && x.detailMasked.toLowerCase() === maskDetail(type, detail).toLowerCase()
    && (!makeDefault || x.isDefault));
  const load = useCallback(() => {
    api.get<PaymentMethodView[]>('/api/v1/profile/payment-methods').then(setList)
      .catch((e) => toast(err(e, 'Could not load payment methods')));
  }, [toast]);
  useEffect(load, [load]);
  return (
    <>
      {list.length === 0 && <Card><Empty icon="card" text="No saved payment methods. Add a UPI ID or card below." /></Card>}
      {list.map((p) => (
        <Card key={p.id}>
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-suvai-accentSoft text-suvai-accent"><Icon name={p.type === 'UPI' ? 'phone' : 'card'} size={21} /></span>
            <div className="flex-1">
              <div className="font-extrabold">{p.label}
                {p.isDefault && <span className="ml-2 rounded-full bg-suvai-accentSoft px-2 py-0.5 text-[11px] font-bold text-suvai-accent">DEFAULT · used at checkout</span>}
              </div>
              <div className="text-sm text-suvai-muted">{p.detailMasked}</div>
            </div>
            {!p.isDefault && (
              <button onClick={async () => { await api.put(`/api/v1/profile/payment-methods/${p.id}/default`); load(); toast('Default payment method updated'); }}
                className="rounded-xl border border-suvai-border px-4 py-2 text-sm font-semibold">Set as default</button>
            )}
            <button onClick={async () => { await api.delete(`/api/v1/profile/payment-methods/${p.id}`); load(); toast('Payment method removed'); }}
              className="rounded-xl border border-red-900 px-4 py-2 text-sm font-semibold">Remove</button>
          </div>
        </Card>
      ))}
      <Card>
        <h2 className="font-extrabold">Add payment method</h2>
        <div className="mt-3 flex gap-2">
          {['UPI', 'CARD'].map((t) => (
            <button key={t} onClick={() => setType(t)}
              className={`rounded-full border px-4 py-1.5 text-sm font-bold ${type === t ? 'border-suvai-primary bg-suvai-primary text-white' : 'border-suvai-border'}`}>
              <span className="inline-flex items-center gap-1.5"><Icon name={t === 'UPI' ? 'phone' : 'card'} size={15} />{t === 'UPI' ? 'UPI' : 'Card'}</span>
            </button>
          ))}
        </div>
        <input className={`${inputCls} mt-3`} placeholder={type === 'UPI' ? 'yourname@okbank' : 'Card number'}
          inputMode={type === 'CARD' ? 'numeric' : undefined}
          value={detail} onChange={(e) => setDetail(e.target.value)} />
        <input className={`${inputCls} mt-3`} placeholder="Label (e.g. My UPI, HDFC card)"
          value={label} onChange={(e) => setLabel(e.target.value)} />
        <p className="mt-2 text-xs text-suvai-muted">Only a masked version is stored — full details never leave this form. Saved methods appear at checkout; the default is preselected.</p>
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} className="h-4 w-4 accent-[#124A2A]" />
          Set as default (preselected at checkout)
        </label>
        <button disabled={saving || alreadySaved || !detail.trim()} onClick={async () => {
            setSaving(true);
            try {
              await api.post('/api/v1/profile/payment-methods', { type, label, detail, isDefault: makeDefault });
              setDetail(''); setLabel(''); setMakeDefault(false); load(); toast('Payment method saved — it will show at checkout');
            } catch (e) { toast(err(e, 'Could not save payment method')); }
            finally { setSaving(false); }
          }}
          className="mt-4 w-full rounded-xl bg-suvai-primary py-3 font-extrabold text-white shadow-card transition active:scale-[0.99] disabled:opacity-60">
          {saving ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="cream" />Saving…</span> : alreadySaved ? 'Already saved ✓' : 'Save payment method'}
        </button>
      </Card>
    </>
  );
}

function Settings({ toast }: { toast: (m: string) => void }) {
  const [settings, setSettings] = useState<SettingsView | null>(null);
  useEffect(() => {
    api.get<SettingsView>('/api/v1/profile/settings').then(setSettings)
      .catch((e) => toast(err(e, 'Could not load settings')));
  }, [toast]);
  async function update(patch: Partial<SettingsView>) {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSettings(next);
    try { setSettings(await api.put<SettingsView>('/api/v1/profile/settings', next)); }
    catch (e) { toast(err(e, 'Could not save settings')); }
  }
  if (!settings) return <Card><PageLoader compact label="Loading settings…" /></Card>;
  const Toggle = ({ label, sub, value, onChange }: {
    label: string; sub: string; value: boolean; onChange: (v: boolean) => void;
  }) => (
    <div className="flex items-center justify-between gap-3 border-b border-suvai-border py-4 last:border-0">
      <div>
        <div className="font-bold">{label}</div>
        <div className="text-sm text-suvai-muted">{sub}</div>
      </div>
      <button role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)}
        className={`h-6 w-11 shrink-0 rounded-full p-0.5 transition ${value ? 'bg-suvai-accent' : 'bg-suvai-border'}`}>
        <span className={`block h-5 w-5 rounded-full bg-white transition-transform ${value ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  );
  return (
    <Card>
      <Toggle label="Notifications" sub="Order updates, offers and account alerts"
        value={settings.notificationsEnabled}
        onChange={(v) => update({ notificationsEnabled: v })} />
      <Toggle label="Veg-only preference" sub="Highlight pure-veg restaurants and dishes"
        value={settings.vegOnly} onChange={(v) => update({ vegOnly: v })} />
      <div className="flex items-center justify-between gap-3 py-4">
        <div>
          <div className="font-bold">Language</div>
          <div className="text-sm text-suvai-muted">App display language</div>
        </div>
        <select value={settings.language} onChange={(e) => update({ language: e.target.value })}
          className="rounded-xl border border-suvai-border bg-suvai-surface px-3 py-2 font-bold outline-none">
          <option value="en">English</option>
          <option value="ta">தமிழ்</option>
          <option value="hi">हिन्दी</option>
        </select>
      </div>
      <p className="text-xs text-suvai-muted">
        Theme: use the sun/moon toggle in the top navbar. Privacy & terms are available on request from Help & support.
      </p>
    </Card>
  );
}

function Help({ toast }: { toast: (m: string) => void }) {
  const [faqs, setFaqs] = useState<{ question: string; answer: string }[]>([]);
  const [requests, setRequests] = useState<HelpView[]>([]);
  const [open, setOpen] = useState<number | null>(0);
  const [category, setCategory] = useState('Order issue');
  const [message, setMessage] = useState('');
  const load = useCallback(() => {
    api.get<{ question: string; answer: string }[]>('/api/v1/profile/help/faqs').then(setFaqs).catch(() => {});
    api.get<HelpView[]>('/api/v1/profile/help/requests').then(setRequests).catch(() => {});
  }, []);
  useEffect(load, [load]);
  return (
    <>
      <Card>
        <h2 className="font-extrabold">Frequently asked questions</h2>
        <div className="mt-2 divide-y divide-suvai-border">
          {faqs.map((f, i) => (
            <div key={f.question}>
              <button onClick={() => setOpen(open === i ? null : i)}
                className="flex w-full items-center justify-between gap-2 py-3 text-left font-bold">
                {f.question}<span className="text-suvai-muted">{open === i ? '−' : '+'}</span>
              </button>
              {open === i && <p className="animate-fade-up pb-3 text-sm text-suvai-muted">{f.answer}</p>}
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <h2 className="font-extrabold">Report an issue</h2>
        <select value={category} onChange={(e) => setCategory(e.target.value)}
          className={`${inputCls} mt-3`}>
          {['Order issue', 'Payment / refund', 'Delivery partner', 'App issue', 'Other'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4}
          placeholder="Describe your issue…"
          className={`${inputCls} mt-3 resize-none`} />
        <button onClick={async () => {
            try {
              await api.post('/api/v1/profile/help/requests', { category, message });
              setMessage(''); load(); toast('Help request submitted — we will get back soon');
            } catch (e) { toast(err(e, 'Could not submit help request')); }
          }}
          className="mt-3 w-full rounded-xl bg-suvai-primary py-3 font-extrabold text-white shadow-card transition active:scale-[0.99]">
          Submit request
        </button>
      </Card>
      {requests.length > 0 && (
        <Card>
          <h2 className="font-extrabold">Your help requests</h2>
          <div className="mt-2 divide-y divide-suvai-border">
            {requests.map((r) => (
              <div key={r.id} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">{r.category}</span>
                  <span className="rounded-full bg-suvai-accentSoft px-2 py-0.5 text-xs font-extrabold text-suvai-accent">{r.status}</span>
                </div>
                <div className="text-sm text-suvai-muted">{r.message}</div>
                <div className="text-xs text-suvai-muted">{new Date(r.createdAt).toLocaleString()}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}
