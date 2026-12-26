/**
 * Admin management dashboard — isolated admin shell only.
 *
 * Every tab is backend-connected: users (auth-service), restaurants +
 * menu items (catalog-service), delivery partners + orders +
 * assignment (order-service), partner accounts (auth-service). Each
 * create / edit / deactivate / assign calls the real admin API,
 * persists in PostgreSQL, and reloads the list from the backend.
 * Nothing here is stored in localStorage or invented locally; the
 * server role-checks every admin endpoint.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  api, apiUrl, API_BASE, saveSession, updateStoredUser,
  type AuthTokens, type PartnerAccount, type UserView,
} from '../../api/client';
import { ACTIVE_STATUSES, statusLabel, type AdminOrderDetail, type AreaView, type OrderView, type RestaurantView } from '../../api/types';
import {
  DashboardShell, StatGrid, StatCard, Section, EmptyState, LoadingRows,
  OrderCard, Notice, RefreshButton, ActionButton,
  money, isToday, timeLabel, errText, isAdminRole, type DashboardKind,
} from './shared';

/* ---------------- backend contract types ---------------- */

interface AdminUser {
  id: number; name: string; email: string | null; mobile: string | null;
  role: string; username: string | null; restaurantId: number | null;
  riderId: string | null; enabled: boolean; verified: boolean;
  mustChangePassword: boolean; createdAt: string; lastLoginAt: string | null;
  deliveryProfileCreated?: boolean;
}
interface AdminRestaurant {
  id: number; name: string; areaId: number; area: string; cuisines: string;
  rating: number; ratingCount: number; deliveryTimeMin: number; deliveryTimeMax: number;
  costForTwo: number; offerText: string | null; offerPercent: number;
  pureVeg: boolean; openNow: boolean; active: boolean; distanceKm: number;
  imageUrl: string; dishCount: number;
}
interface AdminDish {
  id: number; restaurantId: number; restaurantName: string; area: string;
  category: string; name: string; description: string | null; price: number;
  veg: boolean; bestseller: boolean; rating: number | null; imageUrl: string | null;
  mealTags: string; spiceLevel: string | null; available: boolean;
}
interface DeliveryPartner {
  id: number; name: string; phone: string; area: string; vehicle: string | null;
  online: boolean; active: boolean; linkedUserId: number | null;
  rating: number; trips: number; activeOrderCount: number;
  createdAt: string; updatedAt: string;
}
interface CatalogStats {
  restaurants: number; activeRestaurants: number; dishes: number;
  availableDishes: number; areas: number;
  restaurantsByArea?: { area: string; restaurants: number }[];
  dishesByMeal?: { meal: string; dishes: number }[];
  vegSplit?: { label: string; dishes: number }[];
}
interface OrderStats {
  orders: number; ordersToday: number; activeOrders: number;
  deliveredOrders: number; cancelledOrders: number; revenue: number;
  deliveredRevenueToday: number; unassignedActiveOrders: number;
  deliveryPartners: number; onlineDeliveryPartners: number;
  trend?: { date: string; orders: number; revenue: number }[];
  ordersByStatus?: { status: string; count: number }[];
  topRestaurants?: { restaurantId: number; restaurantName: string; orders: number; revenue: number }[];
  ordersByCity?: { city: string; orders: number }[];
  partnerWorkload?: { partnerId: number; name: string; activeOrders: number; deliveredOrders: number; online: boolean }[];
  vegSplit?: { label: string; items: number }[];
}

type TabKey = 'overview' | 'users' | 'restaurants' | 'delivery' | 'menu'
  | 'orders' | 'partners' | 'health' | 'profile';
const TABS: { id: TabKey; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'users', label: 'Users' },
  { id: 'restaurants', label: 'Restaurants' },
  { id: 'delivery', label: 'Delivery Partners' },
  { id: 'menu', label: 'Menu Items' },
  { id: 'orders', label: 'Orders' },
  { id: 'partners', label: 'Partner Accounts' },
  { id: 'health', label: 'System Health' },
  { id: 'profile', label: 'Profile' },
];

const ORDER_FLOW = ['PLACED', 'ACCEPTED', 'PREPARING', 'WAITING_PARTNER_ASSIGNMENT', 'PARTNER_ASSIGNED',
  'PICKED_UP', 'ON_THE_WAY', 'NEARBY', 'DELIVERED'];
const ROLES = ['CUSTOMER', 'RESTAURANT', 'DELIVERY', 'ADMIN'];
const MEAL_TAGS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACKS', 'DESSERTS', 'ALL_DAY'];

const SERVICE_HEALTH_LINKS: { name: string; url: string }[] = [
  { name: 'Auth service', url: 'https://suvai-auth.onrender.com/actuator/health' },
  { name: 'Catalog service', url: 'https://suvai-catalog.onrender.com/actuator/health' },
  { name: 'Cart service', url: 'https://suvai-cart.onrender.com/actuator/health' },
  { name: 'Order service', url: 'https://suvai-order.onrender.com/actuator/health' },
  { name: 'Payment service', url: 'https://suvai-payment.onrender.com/actuator/health' },
  { name: 'Tracking service', url: 'https://suvai-tracking.onrender.com/actuator/health' },
  { name: 'Notification service', url: 'https://suvai-notification.onrender.com/actuator/health' },
  { name: 'Profile service', url: 'https://suvai-profile.onrender.com/actuator/health' },
];

/* ---------------- generic form modal ---------------- */

type FieldType = 'text' | 'number' | 'select' | 'checkbox' | 'textarea' | 'password' | 'email' | 'tel';
interface Field {
  key: string; label: string; type?: FieldType; required?: boolean;
  options?: { value: string; label: string }[]; placeholder?: string;
  step?: string; hint?: string; showWhen?: (v: FormValues) => boolean;
}
type FormValues = Record<string, string | boolean>;

const inputCls = 'w-full rounded-card border border-suvai-border bg-suvai-surface px-3.5 py-2.5 text-base outline-none transition focus:border-suvai-gold sm:text-sm';
const labelCls = 'mb-1 block text-sm font-semibold';

function FormModal({ title, fields, initial, submitLabel, busy, error, onSubmit, onClose }: {
  title: string; fields: Field[]; initial: FormValues; submitLabel: string;
  busy: boolean; error: string | null;
  onSubmit: (values: FormValues) => void; onClose: () => void;
}) {
  const [values, setValues] = useState<FormValues>(initial);
  const set = (key: string, value: string | boolean) =>
    setValues((prev) => ({ ...prev, [key]: value }));
  /* Portalled to <body>: the dashboard renders inside .animate-screen,
   * whose retained transform makes `fixed` anchor to the full page
   * height — the backdrop dimmed the screen while the form sat
   * offscreen at the page end. Same fix as BottomNav. */
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
      role="dialog" aria-modal="true" aria-label={title}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form
        className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-3xl bg-suvai-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-suvai-ink shadow-card sm:rounded-card sm:pb-5"
        onSubmit={(e) => { e.preventDefault(); onSubmit(values); }}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-xl font-extrabold">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close"
            className="rounded-full border border-suvai-border px-3 py-1.5 font-display text-sm font-bold active:scale-95">
            ✕
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-3 rounded-card border border-[#E5B7AE] bg-[#FDF1EF] px-4 py-3 text-sm font-semibold text-[#9C2B1B]">
            {error}
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {fields.filter((f) => !f.showWhen || f.showWhen(values)).map((f) => (
            <label key={f.key} className={`block ${f.type === 'textarea' ? 'sm:col-span-2' : ''}`}>
              <span className={labelCls}>{f.label}{f.required ? ' *' : ''}</span>
              {f.type === 'checkbox' ? (
                <span className="flex items-center gap-2 rounded-card border border-suvai-border bg-suvai-cream/60 px-3.5 py-2.5">
                  <input type="checkbox" checked={values[f.key] === true}
                    onChange={(e) => set(f.key, e.target.checked)} className="h-5 w-5 accent-[#124A2A]" />
                  <span className="text-sm font-semibold">{values[f.key] === true ? 'Yes' : 'No'}</span>
                </span>
              ) : f.type === 'select' ? (
                <select value={String(values[f.key] ?? '')} required={f.required}
                  onChange={(e) => set(f.key, e.target.value)} className={inputCls}>
                  {(f.options ?? []).map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              ) : f.type === 'textarea' ? (
                <textarea value={String(values[f.key] ?? '')} required={f.required} rows={3}
                  placeholder={f.placeholder}
                  onChange={(e) => set(f.key, e.target.value)} className={inputCls} />
              ) : (
                <input type={f.type ?? 'text'} value={String(values[f.key] ?? '')}
                  required={f.required} placeholder={f.placeholder} step={f.step}
                  autoComplete={f.type === 'password' ? 'new-password' : 'off'}
                  onChange={(e) => set(f.key, e.target.value)} className={inputCls} />
              )}
              {f.hint && <span className="mt-1 block text-xs text-suvai-muted">{f.hint}</span>}
            </label>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <ActionButton busy={busy} onClick={() => onSubmit(values)}>{submitLabel}</ActionButton>
          <ActionButton tone="ghost" onClick={onClose}>Cancel</ActionButton>
        </div>
      </form>
    </div>,
    document.body,
  );
}

const str = (v: FormValues, k: string) => String(v[k] ?? '').trim();
const num = (v: FormValues, k: string, fallback = 0) => {
  const n = Number(v[k]); return Number.isFinite(n) ? n : fallback;
};
const optStr = (v: FormValues, k: string) => str(v, k) || null;

function SearchBar({ value, onChange, placeholder, label }: {
  value: string; onChange: (v: string) => void; placeholder: string; label: string;
}) {
  return (
    <>
      <label className="sr-only" htmlFor={label}>{label}</label>
      <input id={label} type="search" value={value} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-full border border-suvai-border bg-suvai-cream px-4 py-2.5 text-base outline-none transition focus:border-suvai-gold sm:text-sm" />
    </>
  );
}

function Pill({ tone, children }: { tone: 'green' | 'red' | 'amber' | 'blue' | 'grey'; children: ReactNode }) {
  const cls = {
    green: 'bg-[#E4F2E4] text-[#176B34]', red: 'bg-[#F6E3E0] text-[#9C2B1B]',
    amber: 'bg-[#FFF3E2] text-[#8A5A00]', blue: 'bg-[#E7EEFB] text-[#274B8F]',
    grey: 'bg-suvai-cream text-suvai-muted',
  }[tone];
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold ${cls}`}>
      {children}
    </span>
  );
}

/* ---------------- main dashboard ---------------- */

export function AdminDashboard({ user, onBack, onSwitch, onLogin, onLogout }: {
  user: UserView | null;
  onBack: () => void;
  onSwitch: (k: DashboardKind) => void;
  onLogin: () => void;
  onLogout?: () => void;
  onOpenRestaurant?: (id: number) => void;
}) {
  const admin = isAdminRole(user?.role);
  const [tab, setTab] = useState<TabKey>('overview');
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeKind, setNoticeKind] = useState<'success' | 'error'>('success');
  const [noticeSeq, setNoticeSeq] = useState(0);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const showSuccessNotice = useCallback((text: string | null) => {
    setNoticeKind('success'); setNoticeSeq((n) => n + 1); setNotice(text);
  }, []);
  const changeTab = useCallback((next: TabKey) => {
    setNotice(null); setTab(next);
  }, []);
  const [modal, setModal] = useState<{
    title: string; fields: Field[]; initial: FormValues; submitLabel: string;
    submit: (v: FormValues) => Promise<void>;
  } | null>(null);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [restaurants, setRestaurants] = useState<AdminRestaurant[]>([]);
  const [areas, setAreas] = useState<AreaView[]>([]);
  const [dishes, setDishes] = useState<AdminDish[]>([]);
  const [partners, setPartners] = useState<DeliveryPartner[]>([]);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [catalogStats, setCatalogStats] = useState<CatalogStats | null>(null);
  const [orderStats, setOrderStats] = useState<OrderStats | null>(null);
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});

  const [userSearch, setUserSearch] = useState('');
  const [userRole, setUserRole] = useState('');
  const [restaurantSearch, setRestaurantSearch] = useState('');
  const [partnerSearch, setPartnerSearch] = useState('');
  const [dishSearch, setDishSearch] = useState('');
  const [dishRestaurant, setDishRestaurant] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const searchTimer = useRef<number | undefined>(undefined);

  const load = useCallback(async <T,>(key: string, path: string, apply: (d: T) => void) => {
    setLoading((p) => ({ ...p, [key]: true }));
    try {
      apply(await api.getFresh<T>(path));
      setErrors((p) => ({ ...p, [key]: null }));
    } catch (e) {
      setErrors((p) => ({ ...p, [key]: errText(e, `Could not load ${key}. Please try again.`) }));
    } finally {
      setLoading((p) => ({ ...p, [key]: false }));
    }
  }, []);

  const loadUsers = useCallback((search = userSearch, role = userRole) => {
    const q = new URLSearchParams();
    if (search.trim()) q.set('search', search.trim());
    if (role) q.set('role', role);
    return load<AdminUser[]>('users', `/api/v1/auth/admin/users?${q}`, setUsers);
  }, [load, userSearch, userRole]);
  const loadRestaurants = useCallback((search = restaurantSearch) => {
    const q = new URLSearchParams();
    if (search.trim()) q.set('search', search.trim());
    return load<AdminRestaurant[]>('restaurants', `/api/v1/catalog/admin/restaurants?${q}`, setRestaurants);
  }, [load, restaurantSearch]);
  const loadDishes = useCallback((search = dishSearch, restaurantId = dishRestaurant) => {
    const q = new URLSearchParams();
    if (search.trim()) q.set('search', search.trim());
    if (restaurantId) q.set('restaurantId', restaurantId);
    return load<AdminDish[]>('dishes', `/api/v1/catalog/admin/dishes?${q}`, setDishes);
  }, [load, dishSearch, dishRestaurant]);
  const loadPartners = useCallback((search = partnerSearch) => {
    const q = new URLSearchParams();
    if (search.trim()) q.set('search', search.trim());
    return load<DeliveryPartner[]>('partners', `/api/v1/orders/admin/delivery-partners?${q}`, setPartners);
  }, [load, partnerSearch]);
  const loadOrders = useCallback((search = orderSearch, status = orderStatus) => {
    const q = new URLSearchParams();
    if (search.trim()) q.set('search', search.trim());
    if (status) q.set('status', status);
    return load<OrderView[]>('orders', `/api/v1/orders/admin/orders?${q}`, setOrders);
  }, [load, orderSearch, orderStatus]);
  const loadStats = useCallback(async () => {
    await Promise.all([
      load<CatalogStats>('catalogStats', '/api/v1/catalog/admin/stats', setCatalogStats),
      load<OrderStats>('orderStats', '/api/v1/orders/admin/stats', setOrderStats),
      load<AreaView[]>('areas', '/api/v1/catalog/areas', setAreas),
    ]);
  }, [load]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadUsers(), loadRestaurants(),
      loadPartners(), loadOrders(), loadStats()]);
  }, [loadUsers, loadRestaurants, loadPartners, loadOrders, loadStats]);

  useEffect(() => { if (admin) void refreshAll(); }, [admin]); // eslint-disable-line react-hooks/exhaustive-deps
  const dishesLoaded = useRef(false);
  useEffect(() => {
    if (admin && tab === 'menu' && !dishesLoaded.current) {
      dishesLoaded.current = true;
      void loadDishes();
    }
  }, [admin, tab, loadDishes]);

  const debounce = (fn: () => void) => {
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(fn, 400);
  };

  /** Run a backend mutation, then reload affected lists from the API. */
  const mutate = useCallback(async (
    key: string, run: () => Promise<unknown>, done: string,
    reload: () => Promise<unknown>,
  ) => {
    setBusyKey(key); setNotice(null); setFormError(null);
    try {
      await run();
      await reload();
      setNoticeKind('success'); setNoticeSeq((n) => n + 1); setNotice(done);
      setModal(null);
      return true;
    } catch (e) {
      const msg = errText(e, 'That change could not be saved. Please try again.');
      setFormError(msg); setNoticeKind('error'); setNoticeSeq((n) => n + 1); setNotice(msg);
      return false;
    } finally { setBusyKey(null); }
  }, []);

  const confirmDeactivate = (label: string) => window.confirm(
    `Deactivate ${label}? It will be hidden/disabled but kept in the database for order history. You can re-enable it by editing.`,
  );

  const activeOrders = useMemo(
    () => orders.filter((o) => ACTIVE_STATUSES.includes(o.status)), [orders]);
  const unassigned = useMemo(
    () => activeOrders.filter((o) => !o.deliveryPartner), [activeOrders]);
  const onlinePartners = useMemo(
    () => partners.filter((p) => p.active && p.online), [partners]);

  if (!admin) {
    return (
      <DashboardShell kind="admin" title="Admin dashboard" script="Suvai control room"
        subtitle="Manage users, restaurants, delivery partners, menu items and orders."
        user={user} requiredRole="ADMIN" onBack={onBack} onSwitch={onSwitch}
        onLogin={onLogin} onLogout={onLogout}>
        <EmptyState title="Admin sign-in required"
          body="This dashboard manages the complete Suvai platform and is available only to admin accounts. Sign in with your admin username and password." />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell kind="admin" title="Admin dashboard" script="Suvai control room"
      subtitle="Complete platform management — users, restaurants, delivery partners, menu items, orders and assignment. Every change is saved to the backend."
      user={user} requiredRole="ADMIN" onBack={onBack} onSwitch={onSwitch}
      onLogin={onLogin} onLogout={onLogout}
      sections={TABS} activeSection={tab}
      onSectionSelect={(id) => changeTab(id as TabKey)}>
      <Notice key={noticeSeq} text={notice} onClose={clearNotice} timeoutMs={noticeKind === 'error' ? 6000 : 3500} />

      {tab === 'overview' && (
        <OverviewTab
          users={users} catalogStats={catalogStats} orderStats={orderStats}
          partners={partners} orders={orders} restaurants={restaurants} loading={loading} errors={errors}
          onRefresh={() => { void refreshAll(); }} onTab={changeTab}
        />
      )}
      {tab === 'users' && (
        <UsersTab
          users={users} restaurants={restaurants} partners={partners}
          search={userSearch} role={userRole} loading={!!loading.users}
          error={errors.users ?? null} busyKey={busyKey} currentUserId={user?.id}
          onSearch={(v) => { setUserSearch(v); debounce(() => { void loadUsers(v, userRole); }); }}
          onRole={(v) => { setUserRole(v); void loadUsers(userSearch, v); }}
          onRefresh={() => { void loadUsers(); }}
          openModal={(m) => { setFormError(null); setModal(m); }}
          mutate={mutate} reload={() => Promise.all([loadUsers(), loadStats()])}
          confirmDeactivate={confirmDeactivate}
        />
      )}
      {tab === 'restaurants' && (
        <RestaurantsTab
          restaurants={restaurants} areas={areas} search={restaurantSearch}
          loading={!!loading.restaurants} error={errors.restaurants ?? null}
          busyKey={busyKey}
          onSearch={(v) => { setRestaurantSearch(v); debounce(() => { void loadRestaurants(v); }); }}
          onRefresh={() => { void loadRestaurants(); }}
          openModal={(m) => { setFormError(null); setModal(m); }}
          mutate={mutate}
          reload={() => Promise.all([loadRestaurants(), loadDishes(), loadStats()])}
          confirmDeactivate={confirmDeactivate}
          onMenu={(id) => { setDishRestaurant(String(id)); changeTab('menu'); void loadDishes(dishSearch, String(id)); }}
        />
      )}
      {tab === 'delivery' && (
        <DeliveryTab
          partners={partners} users={users} search={partnerSearch}
          loading={!!loading.partners} error={errors.partners ?? null}
          busyKey={busyKey}
          onSearch={(v) => { setPartnerSearch(v); debounce(() => { void loadPartners(v); }); }}
          onRefresh={() => { void loadPartners(); }}
          openModal={(m) => { setFormError(null); setModal(m); }}
          mutate={mutate} reload={() => Promise.all([loadPartners(), loadOrders(), loadStats()])}
          confirmDeactivate={confirmDeactivate}
        />
      )}
      {tab === 'menu' && (
        <MenuTab
          dishes={dishes} restaurants={restaurants} search={dishSearch}
          restaurantId={dishRestaurant} loading={!!loading.dishes}
          error={errors.dishes ?? null} busyKey={busyKey}
          onSearch={(v) => { setDishSearch(v); debounce(() => { void loadDishes(v, dishRestaurant); }); }}
          onRestaurant={(v) => { setDishRestaurant(v); void loadDishes(dishSearch, v); }}
          onRefresh={() => { void loadDishes(); }}
          openModal={(m) => { setFormError(null); setModal(m); }}
          mutate={mutate} reload={() => Promise.all([loadDishes(), loadRestaurants(), loadStats()])}
          confirmDeactivate={confirmDeactivate}
        />
      )}
      {tab === 'orders' && (
        <OrdersTab
          orders={orders} partners={partners} search={orderSearch} status={orderStatus}
          loading={!!loading.orders} error={errors.orders ?? null} busyKey={busyKey}
          onSearch={(v) => { setOrderSearch(v); debounce(() => { void loadOrders(v, orderStatus); }); }}
          onStatus={(v) => { setOrderStatus(v); void loadOrders(orderSearch, v); }}
          onRefresh={() => { void loadOrders(); }}
          mutate={mutate} reload={() => Promise.all([loadOrders(), loadPartners(), loadStats()])}
        />
      )}
      {tab === 'partners' && (
        <PartnerAccountsSection partners={partners} restaurants={restaurants.map((r): RestaurantView => ({
          id: r.id, name: r.name, area: r.area, cuisines: r.cuisines, rating: r.rating,
          ratingCount: r.ratingCount, deliveryTime: `${r.deliveryTimeMin}-${r.deliveryTimeMax} mins`,
          deliveryTimeMin: r.deliveryTimeMin, costForTwo: r.costForTwo,
          offerText: r.offerText, offerPercent: r.offerPercent, pureVeg: r.pureVeg,
          openNow: r.openNow, distanceKm: r.distanceKm, imageUrl: r.imageUrl,
        }))} />
      )}
      {tab === 'health' && <HealthTab onRefreshAll={() => { void refreshAll(); }} />}
      {tab === 'profile' && user && (
        <ProfileTab user={user} onLogout={onLogout} setNotice={showSuccessNotice} />
      )}

      {modal && (
        <FormModal title={modal.title} fields={modal.fields} initial={modal.initial}
          submitLabel={modal.submitLabel} busy={busyKey === 'modal'} error={formError}
          onClose={() => setModal(null)}
          onSubmit={(v) => { void modal.submit(v); }} />
      )}
      <span className="hidden">{activeOrders.length}{unassigned.length}{onlinePartners.length}</span>
    </DashboardShell>
  );
}

type OpenModal = (m: {
  title: string; fields: Field[]; initial: FormValues; submitLabel: string;
  submit: (v: FormValues) => Promise<void>;
}) => void;
type Mutate = (key: string, run: () => Promise<unknown>, done: string,
  reload: () => Promise<unknown>) => Promise<boolean>;


/* ---------------- real-data charts (custom SVG/CSS) ---------------- */

const CHART_COLORS = ['#124A2A', '#B5441A', '#C48A1A', '#274B8F', '#176B34',
  '#8A5A00', '#5B4A8A', '#9C2B1B', '#2E7D6B', '#D97B29'];

function ChartCard({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section className="suvai-chart-card rounded-card border border-suvai-border bg-suvai-surface p-4 shadow-card sm:p-5">
      <h3 className="font-display text-base font-extrabold">{title}</h3>
      <p className="mb-3 text-xs text-suvai-muted">{sub}</p>
      {children}
    </section>
  );
}

function TrendChart({ trend }: { trend: { date: string; orders: number; revenue: number }[] }) {
  const W = 720; const H = 220; const PAD = 34;
  const maxOrders = Math.max(1, ...trend.map((t) => t.orders));
  const maxRevenue = Math.max(1, ...trend.map((t) => t.revenue));
  const x = (i: number) => PAD + (i * (W - PAD * 2)) / Math.max(1, trend.length - 1);
  const yO = (v: number) => H - PAD - (v / maxOrders) * (H - PAD * 2);
  const yR = (v: number) => H - PAD - (v / maxRevenue) * (H - PAD * 2);
  const line = (pts: string[]) => pts.join(' ');
  const orderPts = trend.map((t, i) => `${x(i)},${yO(t.orders)}`);
  const revenuePts = trend.map((t, i) => `${x(i)},${yR(t.revenue)}`);
  const area = `${PAD},${H - PAD} ${line(orderPts)} ${x(trend.length - 1)},${H - PAD}`;
  const totalOrders = trend.reduce((a, t) => a + t.orders, 0);
  const totalRevenue = trend.reduce((a, t) => a + t.revenue, 0);
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-4 text-xs font-bold">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#124A2A]" />
          Orders · {totalOrders}</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#C48A1A]" />
          Revenue · {money(totalRevenue)}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img"
        aria-label={`Orders and revenue trend, ${totalOrders} orders, ${money(totalRevenue)} revenue`}>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={PAD} x2={W - PAD} y1={H - PAD - f * (H - PAD * 2)}
            y2={H - PAD - f * (H - PAD * 2)} stroke="currentColor" opacity="0.12" />
        ))}
        <polygon points={area} fill="#124A2A" opacity="0.14" className="suvai-chart-fade" />
        <polyline points={line(revenuePts)} fill="none" stroke="#C48A1A" strokeWidth="3"
          strokeLinejoin="round" strokeLinecap="round" className="suvai-chart-line" />
        <polyline points={line(orderPts)} fill="none" stroke="#124A2A" strokeWidth="3.5"
          strokeLinejoin="round" strokeLinecap="round" className="suvai-chart-line" />
        {trend.map((t, i) => (
          <g key={t.date}>
            <circle cx={x(i)} cy={yO(t.orders)} r="4" fill="#124A2A">
              <title>{t.date}: {t.orders} orders, {money(t.revenue)}</title>
            </circle>
            {(i % 2 === 0 || i === trend.length - 1) && (
              <text x={x(i)} y={H - 10} textAnchor="middle" fontSize="11" fill="currentColor" opacity="0.65">
                {t.date.slice(5)}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

function DonutChart({ slices }: { slices: { label: string; value: number }[] }) {
  const total = slices.reduce((a, s) => a + s.value, 0);
  if (total === 0) return <EmptyState title="No orders yet" body="Status split appears once orders are placed." />;
  const R = 70; const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg viewBox="0 0 180 180" className="h-40 w-40 shrink-0 -rotate-90" role="img"
        aria-label={`Orders by status, ${total} total`}>
        <circle cx="90" cy="90" r={R} fill="none" stroke="currentColor" opacity="0.08" strokeWidth="24" />
        {slices.map((s, i) => {
          const frac = s.value / total;
          const el = (
            <circle key={s.label} cx="90" cy="90" r={R} fill="none"
              stroke={CHART_COLORS[i % CHART_COLORS.length]} strokeWidth="24"
              strokeDasharray={`${Math.max(0, frac * C - 2)} ${C}`}
              strokeDashoffset={-offset * C} className="suvai-chart-fade">
              <title>{s.label}: {s.value}</title>
            </circle>
          );
          offset += frac;
          return el;
        })}
      </svg>
      <ul className="min-w-44 flex-1 space-y-1.5 text-sm">
        {slices.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
            <span className="min-w-0 flex-1 truncate font-semibold">{s.label}</span>
            <span className="font-display font-extrabold">{s.value}</span>
            <span className="w-12 text-right text-xs text-suvai-muted">
              {Math.round((s.value / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BarList({ rows, format }: {
  rows: { label: string; value: number; sub?: string }[];
  format?: (v: number) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) {
    return <p className="py-6 text-center text-sm text-suvai-muted">No data yet.</p>;
  }
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={`${r.label}-${i}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-semibold">{r.label}
              {r.sub && <span className="font-normal text-suvai-muted"> · {r.sub}</span>}</span>
            <span className="shrink-0 font-display font-extrabold">
              {format ? format(r.value) : r.value.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-suvai-cream">
            <div className="suvai-chart-bar h-full rounded-full"
              style={{
                width: `${Math.max(3, (r.value / max) * 100)}%`,
                background: `linear-gradient(90deg, ${CHART_COLORS[i % CHART_COLORS.length]}, #C48A1A)`,
                animationDelay: `${i * 70}ms`,
              }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ---------------- Overview ---------------- */

function OverviewTab({ users, catalogStats, orderStats, partners, orders, restaurants, loading, errors, onRefresh, onTab }: {
  users: AdminUser[]; catalogStats: CatalogStats | null; orderStats: OrderStats | null;
  partners: DeliveryPartner[]; orders: OrderView[]; restaurants: AdminRestaurant[];
  loading: Record<string, boolean>; errors: Record<string, string | null>;
  onRefresh: () => void; onTab: (t: TabKey) => void;
}) {
  const ordersToday = orders.filter((o) => isToday(o.createdAt)).length;
  const cards: { value: string; label: string; sub: string; bg: string; tab: TabKey }[] = [
    { value: String(users.length), label: 'Users', sub: `${users.filter((u) => u.role === 'CUSTOMER').length} customers`, bg: '#274B8F', tab: 'users' },
    { value: catalogStats ? String(catalogStats.restaurants) : '…', label: 'Restaurants', sub: catalogStats ? `${catalogStats.activeRestaurants} active` : 'loading', bg: '#124A2A', tab: 'restaurants' },
    { value: String(partners.length), label: 'Delivery partners', sub: `${partners.filter((p) => p.active && p.online).length} online now`, bg: '#B5441A', tab: 'delivery' },
    { value: catalogStats ? String(catalogStats.dishes) : '…', label: 'Menu items', sub: catalogStats ? `${catalogStats.availableDishes} available` : 'loading', bg: '#C48A1A', tab: 'menu' },
    { value: orderStats ? String(orderStats.orders) : String(orders.length), label: 'Orders', sub: `${orderStats?.ordersToday ?? ordersToday} today`, bg: '#8A5A00', tab: 'orders' },
    { value: orderStats ? String(orderStats.activeOrders) : '…', label: 'Active orders', sub: orderStats ? `${orderStats.unassignedActiveOrders} unassigned` : 'loading', bg: '#9C2B1B', tab: 'orders' },
    { value: orderStats ? money(orderStats.revenue) : '…', label: 'Revenue', sub: orderStats ? `${money(orderStats.deliveredRevenueToday)} delivered today` : 'loading', bg: '#176B34', tab: 'orders' },
    { value: catalogStats ? String(catalogStats.areas) : '…', label: 'Areas', sub: 'delivery areas served', bg: '#5B4A8A', tab: 'restaurants' },
  ];
  const anyError = Object.values(errors).find(Boolean);

  /* Chart data: backend aggregations first; fallbacks computed from
     the same real backend lists already loaded (never invented). */
  const trend = useMemo(() => {
    if (orderStats?.trend?.length) return orderStats.trend;
    const days: { date: string; orders: number; revenue: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const day = orders.filter((o) => o.createdAt.slice(0, 10) === key && o.status !== 'CANCELLED');
      days.push({ date: key, orders: day.length, revenue: day.reduce((a, o) => a + o.total, 0) });
    }
    return days;
  }, [orderStats, orders]);
  const statusSlices = useMemo(() => {
    const rows = orderStats?.ordersByStatus?.length
      ? orderStats.ordersByStatus
      : [...new Set(orders.map((o) => o.status))].map((status) => ({
          status, count: orders.filter((o) => o.status === status).length }));
    return rows.filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count)
      .map((r) => ({ label: r.status.replace(/_/g, ' '), value: r.count }));
  }, [orderStats, orders]);
  const topRestaurants = useMemo(() => {
    if (orderStats?.topRestaurants?.length) {
      return orderStats.topRestaurants.map((r) => ({
        label: r.restaurantName, value: r.orders, sub: money(r.revenue) }));
    }
    const by = new Map<string, { orders: number; revenue: number }>();
    orders.filter((o) => o.status !== 'CANCELLED').forEach((o) => {
      const cur = by.get(o.restaurantName) ?? { orders: 0, revenue: 0 };
      cur.orders++; cur.revenue += o.total; by.set(o.restaurantName, cur);
    });
    return [...by.entries()].sort((a, b) => b[1].orders - a[1].orders).slice(0, 6)
      .map(([label, v]) => ({ label, value: v.orders, sub: money(v.revenue) }));
  }, [orderStats, orders]);
  const areaOrders = useMemo(() => {
    if (orderStats?.ordersByCity?.length) {
      return orderStats.ordersByCity.map((r) => ({ label: r.city, value: r.orders }));
    }
    const areaOf = new Map(restaurants.map((r) => [r.id, r.area]));
    const by = new Map<string, number>();
    orders.forEach((o) => {
      const area = areaOf.get(o.restaurantId) ?? 'Chennai';
      by.set(area, (by.get(area) ?? 0) + 1);
    });
    return [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([label, value]) => ({ label, value }));
  }, [orderStats, orders, restaurants]);
  const mealRows = (catalogStats?.dishesByMeal ?? [])
    .map((m) => ({ label: m.meal.replace(/_/g, ' '), value: m.dishes }));
  const vegRows = useMemo(() => {
    if (orderStats?.vegSplit?.length) {
      return orderStats.vegSplit.map((v) => ({ label: `${v.label} items ordered`, value: v.items }));
    }
    if (catalogStats?.vegSplit?.length) {
      return catalogStats.vegSplit.map((v) => ({ label: `${v.label} dishes`, value: v.dishes }));
    }
    let veg = 0; let nonVeg = 0;
    orders.forEach((o) => o.items.forEach((i) => { if (i.veg) veg += i.quantity; else nonVeg += i.quantity; }));
    return [{ label: 'Veg items ordered', value: veg }, { label: 'Non-veg items ordered', value: nonVeg }];
  }, [orderStats, catalogStats, orders]);
  const workload = useMemo(() => {
    if (orderStats?.partnerWorkload?.length) {
      return orderStats.partnerWorkload.map((p) => ({
        label: p.name, value: p.activeOrders,
        sub: `${p.deliveredOrders} delivered · ${p.online ? 'online' : 'offline'}` }));
    }
    return partners.filter((p) => p.active).map((p) => ({
      label: p.name, value: p.activeOrderCount,
      sub: `${orders.filter((o) => o.status === 'DELIVERED' && o.deliveryPartner?.id === p.id).length} delivered · ${p.online ? 'online' : 'offline'}`,
    })).sort((a, b) => b.value - a.value);
  }, [orderStats, partners, orders]);
  const restaurantsByArea = (catalogStats?.restaurantsByArea ?? []).slice(0, 8)
    .map((r) => ({ label: r.area, value: r.restaurants }));

  return (
    <>
      <Section title="Overview" action={<RefreshButton onClick={onRefresh} busy={Object.values(loading).some(Boolean)} />}>
        {anyError && <p role="alert" className="mb-3 text-sm font-semibold text-[#9C2B1B]">{anyError}</p>}
        <StatGrid>
          {cards.map((c) => (
            <button key={c.label} type="button" onClick={() => onTab(c.tab)}
              className="suvai-stat-btn text-left">
              <StatCard value={c.value} label={c.label} sub={c.sub} bg={c.bg} />
            </button>
          ))}
        </StatGrid>
        <p className="mt-4 text-sm text-suvai-muted">
          Tap a card to manage that area. Every figure and chart is loaded live from the backend.
        </p>
      </Section>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <ChartCard title="Orders & revenue trend" sub="Last 14 days · real orders from the backend">
            <TrendChart trend={trend} />
          </ChartCard>
        </div>
        <ChartCard title="Orders by status" sub="Live order pipeline">
          <DonutChart slices={statusSlices} />
        </ChartCard>
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <ChartCard title="Top restaurants" sub="By orders · revenue shown">
          <BarList rows={topRestaurants} />
        </ChartCard>
        <ChartCard title="Orders by area" sub="Where demand comes from">
          <BarList rows={areaOrders} />
        </ChartCard>
        <ChartCard title="Delivery partner workload" sub="Active orders per partner">
          <BarList rows={workload} />
        </ChartCard>
        <ChartCard title="Veg vs non-veg" sub="From real order items / menu">
          <BarList rows={vegRows} />
        </ChartCard>
        <ChartCard title="Menu by meal" sub="Available dishes per meal tag">
          <BarList rows={mealRows} />
        </ChartCard>
        <ChartCard title="Restaurants by area" sub="Catalog coverage across Chennai">
          <BarList rows={restaurantsByArea} />
        </ChartCard>
      </div>

      <Section title="Latest orders">
        {orders.length === 0 ? (
          <EmptyState title="No orders yet" body="Orders placed by customers will appear here." />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {orders.slice(0, 4).map((o) => (
              <OrderCard key={o.orderCode} order={o} footer={
                <p className="mt-2 text-xs text-suvai-muted">
                  {o.deliveryPartner
                    ? `Delivery partner: ${o.deliveryPartner.name} · ${o.deliveryPartner.phone}`
                    : 'No delivery partner assigned yet'}
                </p>
              } />
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

/* ---------------- Users CRUD ---------------- */

function userFields(restaurants: AdminRestaurant[], partners: DeliveryPartner[], creating: boolean): Field[] {
  return [
    { key: 'name', label: 'Name', required: true },
    { key: 'role', label: 'Role', type: 'select', required: true,
      options: ROLES.map((r) => ({ value: r, label: r.charAt(0) + r.slice(1).toLowerCase() })) },
    { key: 'email', label: 'Email', type: 'email' },
    { key: 'mobile', label: 'Mobile', type: 'tel' },
    { key: 'username', label: 'Username (partner login)', showWhen: (v) => v.role !== 'CUSTOMER',
      hint: 'Lowercase letters, numbers, dots, underscores or hyphens.' },
    ...(creating ? [{
      key: 'temporaryPassword', label: 'Temporary password', type: 'password' as FieldType,
      showWhen: (v: FormValues) => v.role !== 'CUSTOMER',
      hint: 'Partner must change it at first sign-in. Expires in 48 hours.',
    }] : []),
    { key: 'restaurantId', label: 'Linked restaurant', type: 'select',
      showWhen: (v) => v.role === 'RESTAURANT',
      options: [{ value: '', label: 'Choose a restaurant…' },
        ...restaurants.map((r) => ({ value: String(r.id), label: `${r.name} · ${r.area}` }))] },
    { key: 'riderId', label: 'Linked delivery partner', type: 'select',
      showWhen: (v) => v.role === 'DELIVERY',
      hint: 'Auto-create makes a new rider profile for this login and links it.',
      options: [{ value: '', label: 'Auto-create new profile' },
        ...partners.map((p) => ({ value: String(p.id), label: `${p.name} · ${p.area}` }))] },
    { key: 'deliveryPhone', label: 'Delivery phone (optional)', type: 'tel',
      showWhen: (v) => v.role === 'DELIVERY' && !str(v, 'riderId'),
      hint: 'Defaults to the mobile number above.' },
    { key: 'deliveryArea', label: 'Delivery area (optional)',
      showWhen: (v) => v.role === 'DELIVERY' && !str(v, 'riderId'),
      hint: 'Defaults to Chennai.' },
    { key: 'deliveryVehicle', label: 'Vehicle (optional)',
      showWhen: (v) => v.role === 'DELIVERY' && !str(v, 'riderId'),
      hint: 'Defaults to Bike.' },
    { key: 'enabled', label: 'Enabled', type: 'checkbox' },
  ];
}

function userPayload(v: FormValues, creating: boolean) {
  const role = str(v, 'role') || 'CUSTOMER';
  return {
    name: str(v, 'name'), role,
    email: optStr(v, 'email'), mobile: optStr(v, 'mobile'),
    username: role === 'CUSTOMER' ? null : optStr(v, 'username'),
    restaurantId: role === 'RESTAURANT' && str(v, 'restaurantId') ? Number(str(v, 'restaurantId')) : null,
    riderId: role === 'DELIVERY' ? optStr(v, 'riderId') : null,
    deliveryPhone: role === 'DELIVERY' ? optStr(v, 'deliveryPhone') : null,
    deliveryArea: role === 'DELIVERY' ? optStr(v, 'deliveryArea') : null,
    deliveryVehicle: role === 'DELIVERY' ? optStr(v, 'deliveryVehicle') : null,
    enabled: v.enabled === true,
    ...(creating && role !== 'CUSTOMER'
      ? { temporaryPassword: str(v, 'temporaryPassword') } : {}),
  };
}

function UsersTab({ users, restaurants, partners, search, role, loading, error, busyKey,
  currentUserId, onSearch, onRole, onRefresh, openModal, mutate, reload, confirmDeactivate }: {
  users: AdminUser[]; restaurants: AdminRestaurant[]; partners: DeliveryPartner[];
  search: string; role: string; loading: boolean; error: string | null;
  busyKey: string | null; currentUserId?: number;
  onSearch: (v: string) => void; onRole: (v: string) => void; onRefresh: () => void;
  openModal: OpenModal; mutate: Mutate; reload: () => Promise<unknown>;
  confirmDeactivate: (label: string) => boolean;
}) {
  const create = () => openModal({
    title: 'Create user', fields: userFields(restaurants, partners, true),
    initial: { name: '', role: 'CUSTOMER', email: '', mobile: '', username: '',
      temporaryPassword: '', restaurantId: '', riderId: '', deliveryPhone: '',
      deliveryArea: '', deliveryVehicle: '', enabled: true },
    submitLabel: 'Create user',
    submit: async (v) => {
      await mutate('modal', () => api.post('/api/v1/auth/admin/users', userPayload(v, true)),
        str(v, 'role') === 'DELIVERY' && !str(v, 'riderId')
          ? `Delivery user ${str(v, 'name')} created — rider profile auto-created and linked.`
          : `User ${str(v, 'name')} created and saved to the backend.`, reload);
    },
  });
  const edit = (u: AdminUser) => openModal({
    title: `Edit ${u.name}`, fields: userFields(restaurants, partners, false),
    initial: { name: u.name, role: u.role, email: u.email ?? '', mobile: u.mobile ?? '',
      username: u.username ?? '', restaurantId: u.restaurantId ? String(u.restaurantId) : '',
      riderId: u.riderId ?? '', deliveryPhone: '', deliveryArea: '',
      deliveryVehicle: '', enabled: u.enabled },
    submitLabel: 'Save changes',
    submit: async (v) => {
      await mutate('modal', () => api.put(`/api/v1/auth/admin/users/${u.id}`, userPayload(v, false)),
        `${u.name} updated.`, reload);
    },
  });
  const reset = (u: AdminUser) => openModal({
    title: `Reset password — ${u.name}`,
    fields: [{ key: 'temporaryPassword', label: 'New temporary password', type: 'password',
      required: true, hint: 'At least 8 characters. The user must change it at next sign-in.' }],
    initial: { temporaryPassword: '' }, submitLabel: 'Reset password',
    submit: async (v) => {
      await mutate('modal',
        () => api.post(`/api/v1/auth/admin/users/${u.id}/reset-password`,
          { temporaryPassword: str(v, 'temporaryPassword') }),
        `Password reset for ${u.name}. Share the temporary password with them.`, reload);
    },
  });
  return (
    <Section title="Users" action={(
      <span className="flex gap-2">
        <RefreshButton onClick={onRefresh} busy={loading} />
        <ActionButton onClick={create}>+ Create user</ActionButton>
      </span>
    )}>
      <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
        <SearchBar label="admin-user-search" value={search} onChange={onSearch}
          placeholder="Search name, email, mobile or username…" />
        <select aria-label="Filter by role" value={role} onChange={(e) => onRole(e.target.value)}
          className="rounded-full border border-suvai-border bg-suvai-cream px-4 py-2.5 text-base outline-none sm:text-sm">
          <option value="">All roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>)}
        </select>
      </div>
      {loading && users.length === 0 ? <div className="mt-4"><LoadingRows label="Loading users" /></div>
        : error && users.length === 0 ? <div className="mt-4"><EmptyState title="Users could not be loaded" body={error} /></div>
        : users.length === 0 ? <div className="mt-4"><EmptyState title="No users match" body="Try another search, or create a user." /></div>
        : (
          <>
            <p className="mt-3 text-xs text-suvai-muted">{users.length} user{users.length === 1 ? '' : 's'} from the backend</p>
            <ul className="mt-3 grid gap-3 lg:grid-cols-2">
              {users.map((u) => (
                <li key={u.id} className="rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-display font-extrabold">{u.name}
                        {u.id === currentUserId && <span className="text-suvai-muted"> (you)</span>}</p>
                      <p className="truncate text-sm text-suvai-muted">
                        {[u.username ? `@${u.username}` : null, u.email, u.mobile].filter(Boolean).join(' · ') || 'No contact details'}
                      </p>
                    </div>
                    <span className="flex shrink-0 flex-wrap gap-1.5">
                      <Pill tone="blue">{u.role}</Pill>
                      <Pill tone={u.enabled ? 'green' : 'red'}>{u.enabled ? 'Enabled' : 'Disabled'}</Pill>
                      {u.mustChangePassword && <Pill tone="amber">Password change pending</Pill>}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-suvai-muted">
                    #{u.id} · joined {timeLabel(u.createdAt)}
                    {u.lastLoginAt ? ` · last sign-in ${timeLabel(u.lastLoginAt)}` : ' · never signed in'}
                    {u.restaurantId ? ` · restaurant #${u.restaurantId}` : ''}
                    {u.riderId ? ` · rider #${u.riderId}` : ''}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ActionButton tone="ghost" onClick={() => edit(u)}>Edit</ActionButton>
                    <ActionButton tone="ghost" onClick={() => reset(u)}>Reset password</ActionButton>
                    {u.enabled && u.id !== currentUserId && (
                      <ActionButton tone="danger" busy={busyKey === `del-user-${u.id}`}
                        onClick={() => {
                          if (!confirmDeactivate(u.name)) return;
                          void mutate(`del-user-${u.id}`,
                            () => api.delete(`/api/v1/auth/admin/users/${u.id}`),
                            `${u.name} deactivated.`, reload);
                        }}>
                        Deactivate
                      </ActionButton>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
    </Section>
  );
}

/* ---------------- Restaurants CRUD ---------------- */

function restaurantFields(areas: AreaView[]): Field[] {
  return [
    { key: 'name', label: 'Name', required: true },
    { key: 'areaId', label: 'Area', type: 'select', required: true,
      options: [{ value: '', label: 'Choose an area…' },
        ...areas.map((a) => ({ value: String(a.id), label: a.name }))] },
    { key: 'cuisines', label: 'Cuisines', required: true, placeholder: 'South Indian, Dosa, Idli' },
    { key: 'imageUrl', label: 'Image URL', required: true, placeholder: '/images/restaurants/…' },
    { key: 'rating', label: 'Rating (0–5)', type: 'number', step: '0.1' },
    { key: 'ratingCount', label: 'Rating count', type: 'number' },
    { key: 'deliveryTimeMin', label: 'Delivery time min (mins)', type: 'number' },
    { key: 'deliveryTimeMax', label: 'Delivery time max (mins)', type: 'number' },
    { key: 'costForTwo', label: 'Cost for two (₹)', type: 'number' },
    { key: 'distanceKm', label: 'Distance (km)', type: 'number', step: '0.1' },
    { key: 'offerText', label: 'Offer text', placeholder: '40% OFF up to ₹80' },
    { key: 'offerPercent', label: 'Offer percent', type: 'number' },
    { key: 'pureVeg', label: 'Pure veg', type: 'checkbox' },
    { key: 'openNow', label: 'Open now', type: 'checkbox' },
    { key: 'active', label: 'Active (visible to customers)', type: 'checkbox' },
  ];
}
function restaurantPayload(v: FormValues) {
  return {
    name: str(v, 'name'), areaId: Number(str(v, 'areaId')), cuisines: str(v, 'cuisines'),
    imageUrl: str(v, 'imageUrl'), rating: num(v, 'rating', 4), ratingCount: num(v, 'ratingCount'),
    deliveryTimeMin: num(v, 'deliveryTimeMin', 25), deliveryTimeMax: num(v, 'deliveryTimeMax', 40),
    costForTwo: num(v, 'costForTwo', 300), distanceKm: num(v, 'distanceKm', 1),
    offerText: optStr(v, 'offerText'), offerPercent: num(v, 'offerPercent'),
    pureVeg: v.pureVeg === true, openNow: v.openNow === true, active: v.active === true,
  };
}

function RestaurantsTab({ restaurants, areas, search, loading, error, busyKey,
  onSearch, onRefresh, openModal, mutate, reload, confirmDeactivate, onMenu }: {
  restaurants: AdminRestaurant[]; areas: AreaView[]; search: string;
  loading: boolean; error: string | null; busyKey: string | null;
  onSearch: (v: string) => void; onRefresh: () => void;
  openModal: OpenModal; mutate: Mutate; reload: () => Promise<unknown>;
  confirmDeactivate: (label: string) => boolean; onMenu: (id: number) => void;
}) {
  const create = () => openModal({
    title: 'Create restaurant', fields: restaurantFields(areas),
    initial: { name: '', areaId: '', cuisines: '', imageUrl: '/images/hero-sadhya.jpg',
      rating: '4.0', ratingCount: '0', deliveryTimeMin: '25', deliveryTimeMax: '40',
      costForTwo: '300', distanceKm: '1.0', offerText: '', offerPercent: '0',
      pureVeg: false, openNow: true, active: true },
    submitLabel: 'Create restaurant',
    submit: async (v) => {
      await mutate('modal', () => api.post('/api/v1/catalog/admin/restaurants', restaurantPayload(v)),
        `Restaurant ${str(v, 'name')} created and saved to the backend.`, reload);
    },
  });
  const edit = (r: AdminRestaurant) => openModal({
    title: `Edit ${r.name}`, fields: restaurantFields(areas),
    initial: { name: r.name, areaId: String(r.areaId), cuisines: r.cuisines,
      imageUrl: r.imageUrl, rating: String(r.rating), ratingCount: String(r.ratingCount),
      deliveryTimeMin: String(r.deliveryTimeMin), deliveryTimeMax: String(r.deliveryTimeMax),
      costForTwo: String(r.costForTwo), distanceKm: String(r.distanceKm),
      offerText: r.offerText ?? '', offerPercent: String(r.offerPercent),
      pureVeg: r.pureVeg, openNow: r.openNow, active: r.active },
    submitLabel: 'Save changes',
    submit: async (v) => {
      await mutate('modal',
        () => api.put(`/api/v1/catalog/admin/restaurants/${r.id}`, restaurantPayload(v)),
        `${r.name} updated.`, reload);
    },
  });
  return (
    <Section title="Restaurants" action={(
      <span className="flex gap-2">
        <RefreshButton onClick={onRefresh} busy={loading} />
        <ActionButton onClick={create}>+ Create restaurant</ActionButton>
      </span>
    )}>
      <SearchBar label="admin-restaurant-search" value={search} onChange={onSearch}
        placeholder="Search by name, area or cuisine…" />
      {loading && restaurants.length === 0 ? <div className="mt-4"><LoadingRows label="Loading restaurants" /></div>
        : error && restaurants.length === 0 ? <div className="mt-4"><EmptyState title="Restaurants could not be loaded" body={error} /></div>
        : restaurants.length === 0 ? <div className="mt-4"><EmptyState title="No restaurants match" body="Try another search, or create a restaurant." /></div>
        : (
          <>
            <p className="mt-3 text-xs text-suvai-muted">{restaurants.length} restaurant{restaurants.length === 1 ? '' : 's'} from the backend</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {restaurants.map((r) => (
                <article key={r.id} className="overflow-hidden rounded-card border border-suvai-border bg-suvai-cream/60">
                  {r.imageUrl && <img src={r.imageUrl} alt="" loading="lazy" className="h-28 w-full object-cover" />}
                  <div className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 font-display font-extrabold">{r.name}</p>
                      <span className="flex shrink-0 gap-1.5">
                        <Pill tone={r.active ? 'green' : 'red'}>{r.active ? 'Active' : 'Inactive'}</Pill>
                        <Pill tone={r.openNow ? 'green' : 'grey'}>{r.openNow ? 'Open' : 'Closed'}</Pill>
                      </span>
                    </div>
                    <p className="mt-1 truncate text-sm text-suvai-muted">{r.area} · {r.cuisines}</p>
                    <p className="mt-2 flex flex-wrap gap-x-3 text-xs font-semibold">
                      <span>★ {Number(r.rating).toFixed(1)} ({r.ratingCount.toLocaleString('en-IN')})</span>
                      {r.pureVeg && <span className="text-[#176B34]">Pure veg</span>}
                      <span className="text-suvai-muted">{r.deliveryTimeMin}-{r.deliveryTimeMax} mins</span>
                      <span className="text-suvai-muted">{money(r.costForTwo)} for two</span>
                      <span className="text-suvai-muted">{r.dishCount} menu items</span>
                    </p>
                    {r.offerText && <p className="mt-1 truncate text-xs font-bold text-[#B5441A]">{r.offerText}</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <ActionButton tone="ghost" onClick={() => edit(r)}>Edit</ActionButton>
                      <ActionButton tone="ghost" onClick={() => onMenu(r.id)}>Menu items</ActionButton>
                      {r.active && (
                        <ActionButton tone="danger" busy={busyKey === `del-rest-${r.id}`}
                          onClick={() => {
                            if (!confirmDeactivate(r.name)) return;
                            void mutate(`del-rest-${r.id}`,
                              () => api.delete(`/api/v1/catalog/admin/restaurants/${r.id}`),
                              `${r.name} deactivated and hidden from customers.`, reload);
                          }}>
                          Deactivate
                        </ActionButton>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
    </Section>
  );
}

/* ---------------- Delivery partners CRUD ---------------- */

function partnerFields(users: AdminUser[]): Field[] {
  const deliveryUsers = users.filter((u) => u.role === 'DELIVERY');
  return [
    { key: 'name', label: 'Name', required: true },
    { key: 'phone', label: 'Phone', type: 'tel', required: true },
    { key: 'area', label: 'Area', required: true, placeholder: 'Thoraipakkam' },
    { key: 'vehicle', label: 'Vehicle', placeholder: 'Honda Activa · TN 14 AB 4521' },
    { key: 'linkedUserId', label: 'Linked delivery account', type: 'select',
      options: [{ value: '', label: 'No linked account' },
        ...deliveryUsers.map((u) => ({ value: String(u.id), label: `${u.name}${u.username ? ` (@${u.username})` : ''}` }))] },
    { key: 'rating', label: 'Rating (0–5)', type: 'number', step: '0.1' },
    { key: 'trips', label: 'Trips completed', type: 'number' },
    { key: 'online', label: 'Online (available for assignment)', type: 'checkbox' },
    { key: 'active', label: 'Active', type: 'checkbox' },
  ];
}
function partnerPayload(v: FormValues) {
  return {
    name: str(v, 'name'), phone: str(v, 'phone'), area: str(v, 'area'),
    vehicle: optStr(v, 'vehicle'),
    linkedUserId: str(v, 'linkedUserId') ? Number(str(v, 'linkedUserId')) : null,
    rating: num(v, 'rating'), trips: num(v, 'trips'),
    online: v.online === true, active: v.active === true,
  };
}

function DeliveryTab({ partners, users, search, loading, error, busyKey,
  onSearch, onRefresh, openModal, mutate, reload, confirmDeactivate }: {
  partners: DeliveryPartner[]; users: AdminUser[]; search: string;
  loading: boolean; error: string | null; busyKey: string | null;
  onSearch: (v: string) => void; onRefresh: () => void;
  openModal: OpenModal; mutate: Mutate; reload: () => Promise<unknown>;
  confirmDeactivate: (label: string) => boolean;
}) {
  const create = () => openModal({
    title: 'Create delivery partner', fields: partnerFields(users),
    initial: { name: '', phone: '', area: '', vehicle: '', linkedUserId: '',
      rating: '0', trips: '0', online: true, active: true },
    submitLabel: 'Create partner',
    submit: async (v) => {
      await mutate('modal', () => api.post('/api/v1/orders/admin/delivery-partners', partnerPayload(v)),
        `Delivery partner ${str(v, 'name')} created and saved to the backend.`, reload);
    },
  });
  const edit = (p: DeliveryPartner) => openModal({
    title: `Edit ${p.name}`, fields: partnerFields(users),
    initial: { name: p.name, phone: p.phone, area: p.area, vehicle: p.vehicle ?? '',
      linkedUserId: p.linkedUserId ? String(p.linkedUserId) : '',
      rating: String(p.rating), trips: String(p.trips), online: p.online, active: p.active },
    submitLabel: 'Save changes',
    submit: async (v) => {
      await mutate('modal',
        () => api.put(`/api/v1/orders/admin/delivery-partners/${p.id}`, partnerPayload(v)),
        `${p.name} updated.`, reload);
    },
  });
  const toggleOnline = (p: DeliveryPartner) => {
    void mutate(`online-${p.id}`,
      () => api.put(`/api/v1/orders/admin/delivery-partners/${p.id}`, {
        name: p.name, phone: p.phone, area: p.area, vehicle: p.vehicle,
        linkedUserId: p.linkedUserId, rating: p.rating, trips: p.trips,
        online: !p.online, active: p.active,
      }),
      `${p.name} is now ${!p.online ? 'online' : 'offline'}.`, reload);
  };
  return (
    <Section title="Delivery Partners" action={(
      <span className="flex gap-2">
        <RefreshButton onClick={onRefresh} busy={loading} />
        <ActionButton onClick={create}>+ Create partner</ActionButton>
      </span>
    )}>
      <SearchBar label="admin-partner-search" value={search} onChange={onSearch}
        placeholder="Search by name, phone or area…" />
      {loading && partners.length === 0 ? <div className="mt-4"><LoadingRows label="Loading delivery partners" /></div>
        : error && partners.length === 0 ? <div className="mt-4"><EmptyState title="Delivery partners could not be loaded" body={error} /></div>
        : partners.length === 0 ? <div className="mt-4"><EmptyState title="No delivery partners yet" body="Create the first delivery partner, then assign them to active orders from the Orders tab." /></div>
        : (
          <>
            <p className="mt-3 text-xs text-suvai-muted">
              {partners.length} partner{partners.length === 1 ? '' : 's'} · {partners.filter((p) => p.active && p.online).length} online and available for assignment
            </p>
            <ul className="mt-3 grid gap-3 lg:grid-cols-2">
              {partners.map((p) => (
                <li key={p.id} className="rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-display font-extrabold">{p.name}</p>
                      <p className="truncate text-sm text-suvai-muted">
                        {p.phone} · {p.area}{p.vehicle ? ` · ${p.vehicle}` : ''}
                      </p>
                    </div>
                    <span className="flex shrink-0 flex-wrap gap-1.5">
                      <Pill tone={p.active ? 'green' : 'red'}>{p.active ? 'Active' : 'Inactive'}</Pill>
                      <Pill tone={p.online ? 'green' : 'grey'}>{p.online ? 'Online' : 'Offline'}</Pill>
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-suvai-muted">
                    #{p.id} · ★ {Number(p.rating).toFixed(1)} · {p.trips} trips · {p.activeOrderCount} active order{p.activeOrderCount === 1 ? '' : 's'}
                    {p.linkedUserId ? ` · account #${p.linkedUserId}` : ' · no linked account'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ActionButton tone="ghost" onClick={() => edit(p)}>Edit</ActionButton>
                    {p.active && (
                      <ActionButton tone="ghost" busy={busyKey === `online-${p.id}`}
                        onClick={() => toggleOnline(p)}>
                        {p.online ? 'Go offline' : 'Go online'}
                      </ActionButton>
                    )}
                    {p.active && (
                      <ActionButton tone="danger" busy={busyKey === `del-partner-${p.id}`}
                        onClick={() => {
                          if (!confirmDeactivate(p.name)) return;
                          void mutate(`del-partner-${p.id}`,
                            () => api.delete(`/api/v1/orders/admin/delivery-partners/${p.id}`),
                            `${p.name} deactivated.`, reload);
                        }}>
                        Deactivate
                      </ActionButton>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
    </Section>
  );
}

/* ---------------- Menu items CRUD ---------------- */

function dishFields(restaurants: AdminRestaurant[]): Field[] {
  return [
    { key: 'restaurantId', label: 'Restaurant', type: 'select', required: true,
      options: [{ value: '', label: 'Choose a restaurant…' },
        ...restaurants.map((r) => ({ value: String(r.id), label: `${r.name} · ${r.area}` }))] },
    { key: 'name', label: 'Dish name', required: true },
    { key: 'category', label: 'Category', required: true, placeholder: 'Dosa, Biryani, Beverages…' },
    { key: 'price', label: 'Price (₹)', type: 'number', required: true },
    { key: 'description', label: 'Description', type: 'textarea' },
    { key: 'imageUrl', label: 'Image URL', placeholder: '/images/dishes/…' },
    { key: 'mealTags', label: 'Meal tags', placeholder: 'BREAKFAST,DINNER',
      hint: `Comma-separated: ${MEAL_TAGS.join(', ')}` },
    { key: 'spiceLevel', label: 'Spice level', type: 'select',
      options: [{ value: '', label: 'Not classified' },
        { value: 'MILD', label: 'Mild' }, { value: 'MEDIUM', label: 'Medium' },
        { value: 'HOT', label: 'Hot' }] },
    { key: 'rating', label: 'Rating (0–5)', type: 'number', step: '0.1' },
    { key: 'veg', label: 'Vegetarian', type: 'checkbox' },
    { key: 'bestseller', label: 'Bestseller', type: 'checkbox' },
    { key: 'available', label: 'Available (visible to customers)', type: 'checkbox' },
  ];
}
function dishPayload(v: FormValues) {
  return {
    restaurantId: Number(str(v, 'restaurantId')), name: str(v, 'name'),
    category: str(v, 'category'), price: num(v, 'price'),
    description: optStr(v, 'description'), imageUrl: optStr(v, 'imageUrl'),
    mealTags: str(v, 'mealTags') || 'ALL_DAY', spiceLevel: optStr(v, 'spiceLevel'),
    rating: str(v, 'rating') ? num(v, 'rating') : null,
    veg: v.veg === true, bestseller: v.bestseller === true, available: v.available === true,
  };
}

function MenuTab({ dishes, restaurants, search, restaurantId, loading, error, busyKey,
  onSearch, onRestaurant, onRefresh, openModal, mutate, reload, confirmDeactivate }: {
  dishes: AdminDish[]; restaurants: AdminRestaurant[]; search: string;
  restaurantId: string; loading: boolean; error: string | null; busyKey: string | null;
  onSearch: (v: string) => void; onRestaurant: (v: string) => void; onRefresh: () => void;
  openModal: OpenModal; mutate: Mutate; reload: () => Promise<unknown>;
  confirmDeactivate: (label: string) => boolean;
}) {
  const create = () => openModal({
    title: 'Create menu item', fields: dishFields(restaurants),
    initial: { restaurantId: restaurantId || '', name: '', category: '', price: '',
      description: '', imageUrl: '', mealTags: 'ALL_DAY', spiceLevel: '', rating: '',
      veg: true, bestseller: false, available: true },
    submitLabel: 'Create menu item',
    submit: async (v) => {
      await mutate('modal', () => api.post('/api/v1/catalog/admin/dishes', dishPayload(v)),
        `Menu item ${str(v, 'name')} created and saved to the backend.`, reload);
    },
  });
  const edit = (d: AdminDish) => openModal({
    title: `Edit ${d.name}`, fields: dishFields(restaurants),
    initial: { restaurantId: String(d.restaurantId), name: d.name, category: d.category,
      price: String(d.price), description: d.description ?? '', imageUrl: d.imageUrl ?? '',
      mealTags: d.mealTags ?? 'ALL_DAY', spiceLevel: d.spiceLevel ?? '',
      rating: d.rating != null ? String(d.rating) : '',
      veg: d.veg, bestseller: d.bestseller, available: d.available },
    submitLabel: 'Save changes',
    submit: async (v) => {
      await mutate('modal', () => api.put(`/api/v1/catalog/admin/dishes/${d.id}`, dishPayload(v)),
        `${d.name} updated.`, reload);
    },
  });
  const visible = dishes.slice(0, 100);
  return (
    <Section title="Menu Items" action={(
      <span className="flex gap-2">
        <RefreshButton onClick={onRefresh} busy={loading} />
        <ActionButton onClick={create}>+ Create item</ActionButton>
      </span>
    )}>
      <div className="grid gap-3 sm:grid-cols-[1fr_260px]">
        <SearchBar label="admin-dish-search" value={search} onChange={onSearch}
          placeholder="Search dish, category or restaurant…" />
        <select aria-label="Filter by restaurant" value={restaurantId}
          onChange={(e) => onRestaurant(e.target.value)}
          className="rounded-full border border-suvai-border bg-suvai-cream px-4 py-2.5 text-base outline-none sm:text-sm">
          <option value="">All restaurants</option>
          {restaurants.map((r) => (
            <option key={r.id} value={r.id}>{r.name} · {r.area}</option>
          ))}
        </select>
      </div>
      {loading && dishes.length === 0 ? <div className="mt-4"><LoadingRows label="Loading menu items" /></div>
        : error && dishes.length === 0 ? <div className="mt-4"><EmptyState title="Menu items could not be loaded" body={error} /></div>
        : dishes.length === 0 ? <div className="mt-4"><EmptyState title="No menu items match" body="Try another search or restaurant, or create a menu item." /></div>
        : (
          <>
            <p className="mt-3 text-xs text-suvai-muted">
              {dishes.length} menu item{dishes.length === 1 ? '' : 's'} from the backend
              {dishes.length > visible.length ? ` · showing first ${visible.length}, refine the search` : ''}
            </p>
            <ul className="mt-3 grid gap-3 lg:grid-cols-2">
              {visible.map((d) => (
                <li key={d.id} className="rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
                  <div className="flex gap-3">
                    {d.imageUrl && (
                      <img src={d.imageUrl} alt="" loading="lazy"
                        className="h-16 w-16 shrink-0 rounded-card object-cover" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="min-w-0 font-display font-extrabold">
                          <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-full ${d.veg ? 'bg-[#176B34]' : 'bg-[#9C2B1B]'}`} />
                          {d.name}
                        </p>
                        <span className="flex shrink-0 gap-1.5">
                          <Pill tone={d.available ? 'green' : 'red'}>{d.available ? 'Available' : 'Unavailable'}</Pill>
                          {d.bestseller && <Pill tone="amber">Bestseller</Pill>}
                        </span>
                      </div>
                      <p className="truncate text-sm text-suvai-muted">
                        {d.restaurantName} · {d.area} · {d.category}
                      </p>
                      <p className="mt-1 text-xs text-suvai-muted">
                        {money(d.price)}{d.rating != null ? ` · ★ ${Number(d.rating).toFixed(1)}` : ''}
                        {d.mealTags ? ` · ${d.mealTags}` : ''}{d.spiceLevel ? ` · ${d.spiceLevel}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ActionButton tone="ghost" onClick={() => edit(d)}>Edit</ActionButton>
                    {d.available && (
                      <ActionButton tone="danger" busy={busyKey === `del-dish-${d.id}`}
                        onClick={() => {
                          if (!confirmDeactivate(d.name)) return;
                          void mutate(`del-dish-${d.id}`,
                            () => api.delete(`/api/v1/catalog/admin/dishes/${d.id}`),
                            `${d.name} made unavailable and hidden from customers.`, reload);
                        }}>
                        Deactivate
                      </ActionButton>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
    </Section>
  );
}


/* ---------------- complete order detail ---------------- */

const fullDateTime = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleString('en-IN', {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
      hour: 'numeric', minute: '2-digit',
    })
  : '—';
const pretty = (v: string | null | undefined) =>
  v ? v.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—';

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-sm">
      <span className="shrink-0 text-suvai-muted">{label}</span>
      <span className="min-w-0 text-right font-semibold">{value ?? '—'}</span>
    </div>
  );
}
function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-card border border-suvai-border bg-suvai-cream/50 p-4">
      <h4 className="font-display text-base font-extrabold">{title}</h4>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function OrderDetailModal({ detail, loading, error, partners, busyKey, onClose,
  onRetry, onAssign, onUnassign, onStatus }: {
  detail: AdminOrderDetail | null; loading: boolean; error: string | null;
  partners: DeliveryPartner[]; busyKey: string | null;
  onClose: () => void; onRetry: () => void;
  onAssign: (partnerId: number) => void; onUnassign: () => void;
  onStatus: (toStatus: string) => void;
}) {
  const [partnerChoice, setPartnerChoice] = useState('');
  const [statusChoice, setStatusChoice] = useState('');
  const o = detail?.order;
  useEffect(() => {
    setPartnerChoice(o?.deliveryPartner ? String(o.deliveryPartner.id) : '');
    const i = o ? ORDER_FLOW.indexOf(o.status) : -1;
    setStatusChoice(o && o.status !== 'NEARBY' && i >= 0 && i < ORDER_FLOW.length - 1
      ? ORDER_FLOW[i + 1] : '');
  }, [o?.orderCode, o?.status, o?.deliveryPartner?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  const assignable = partners.filter((p) => p.active && p.online);
  const active = o ? ACTIVE_STATUSES.includes(o.status) : false;
  // DELIVERED is never an admin action: only the assigned delivery
  // partner marks it, confirming the customer's OTP.
  const next = o && o.status !== 'NEARBY' && ORDER_FLOW.indexOf(o.status) >= 0
    && ORDER_FLOW.indexOf(o.status) < ORDER_FLOW.length - 1
    && !(o.status === 'WAITING_PARTNER_ASSIGNMENT' && !o.deliveryPartner)
    ? ORDER_FLOW[ORDER_FLOW.indexOf(o.status) + 1] : '';
  const cancellable = o ? ['PLACED', 'ACCEPTED', 'PAYMENT_PENDING'].includes(o.status) : false;
  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
      role="dialog" aria-modal="true" aria-label="Complete order details"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="max-h-[94dvh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-t-3xl bg-suvai-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-suvai-ink shadow-card sm:rounded-card sm:pb-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-wide text-suvai-muted">Complete order details</p>
            <h3 className="truncate font-display text-2xl font-extrabold">
              {o ? o.orderCode : 'Order details'}
            </h3>
            {o && <p className="text-sm text-suvai-muted">{fullDateTime(o.createdAt)} · {statusLabel(o.status)}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close"
            className="shrink-0 rounded-full border border-suvai-border px-3 py-1.5 font-display text-sm font-bold active:scale-95">
            ✕
          </button>
        </div>

        {loading && !detail ? (
          <div className="mt-5"><LoadingRows label="Loading complete order details" /></div>
        ) : error && !detail ? (
          <div className="mt-5">
            <EmptyState title="Order details could not be loaded" body={error} />
            <div className="mt-3"><ActionButton onClick={onRetry}>Retry</ActionButton></div>
          </div>
        ) : detail && o ? (
          <div className="mt-5 space-y-3">
            {loading && <p className="text-xs font-semibold text-suvai-muted">Refreshing…</p>}
            {error && <p role="alert" className="rounded-card border border-[#E5B7AE] bg-[#FDF1EF] px-4 py-3 text-sm font-semibold text-[#9C2B1B]">{error}</p>}

            <div className="grid gap-3 md:grid-cols-2">
              <DetailSection title="Customer">
                <DetailRow label="Account name" value={detail.customer.accountName} />
                <DetailRow label="Customer ID" value={`#${detail.customer.userId}`} />
                <DetailRow label="Email" value={detail.customer.email} />
                <DetailRow label="Account mobile" value={detail.customer.mobile} />
                <DetailRow label="Receiver" value={detail.customer.receiverName} />
                <DetailRow label="Receiver phone" value={detail.customer.receiverPhone
                  ? <a className="underline" href={`tel:${detail.customer.receiverPhone}`}>{detail.customer.receiverPhone}</a> : null} />
              </DetailSection>
              <DetailSection title="Delivery address">
                <DetailRow label="Label" value={detail.address.label} />
                <DetailRow label="Flat / door" value={detail.address.flat} />
                <DetailRow label="Street" value={detail.address.street} />
                <DetailRow label="Landmark" value={detail.address.landmark} />
                <DetailRow label="City" value={detail.address.city} />
                <DetailRow label="PIN code" value={detail.address.pinCode} />
                <p className="mt-2 border-t border-suvai-border pt-2 text-sm font-semibold">{detail.address.fullAddress}</p>
                <DetailRow label="Contactless" value={o.contactless ? 'Yes' : 'No'} />
                <DetailRow label="Scheduled for" value={o.scheduledAt ? fullDateTime(o.scheduledAt) : 'As soon as possible'} />
                <DetailRow label="ETA" value={`${o.etaMinutes} mins`} />
              </DetailSection>
              <DetailSection title="Restaurant">
                <DetailRow label="Name" value={detail.restaurant.name} />
                <DetailRow label="Restaurant ID" value={`#${detail.restaurant.id}`} />
                <DetailRow label="Area" value={detail.restaurant.area} />
                <DetailRow label="Cuisines" value={detail.restaurant.cuisines} />
                <DetailRow label="Rating" value={detail.restaurant.rating != null
                  ? `★ ${Number(detail.restaurant.rating).toFixed(1)}${detail.restaurant.ratingCount != null ? ` (${detail.restaurant.ratingCount})` : ''}` : null} />
                <DetailRow label="Delivery time" value={detail.restaurant.deliveryTime} />
                <DetailRow label="Cost for two" value={detail.restaurant.costForTwo != null ? money(detail.restaurant.costForTwo) : null} />
                <DetailRow label="Pure veg" value={detail.restaurant.pureVeg == null ? null : detail.restaurant.pureVeg ? 'Yes' : 'No'} />
                <DetailRow label="Open now" value={detail.restaurant.openNow == null ? null : detail.restaurant.openNow ? 'Yes' : 'No'} />
                <DetailRow label="Phone" value={detail.restaurant.phone} />
              </DetailSection>
              <DetailSection title="Payment">
                <DetailRow label="Method" value={pretty(o.paymentMethod)} />
                <DetailRow label="Status" value={pretty(o.paymentStatus)} />
                <DetailRow label="Payment reference" value={o.paymentRef} />
                {detail.codCollectAmount > 0 && (
                  <p className="mt-2 rounded-card bg-[#FFF3E2] px-3 py-2 text-sm font-extrabold text-[#8A5A00]">
                    Collect {money(detail.codCollectAmount)} cash on delivery
                  </p>
                )}
              </DetailSection>
            </div>

            <DetailSection title={`Items (${o.items.reduce((a, i) => a + i.quantity, 0)})`}>
              <ul className="divide-y divide-suvai-border">
                {o.items.map((i, idx) => (
                  <li key={`${i.dishId}-${idx}`} className="py-2.5 text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 font-semibold">
                        <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-full ${i.veg ? 'bg-[#176B34]' : 'bg-[#9C2B1B]'}`} />
                        {i.quantity} × {i.name}
                      </span>
                      <span className="shrink-0 font-extrabold">{money(i.lineTotal)}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-suvai-muted">
                      {money(i.unitPrice)} each{i.addonTotal ? ` · add-ons ${money(i.addonTotal)}` : ''}
                      {i.addons?.length ? ` · ${i.addons.join(', ')}` : ''}
                      {i.spiceLevel ? ` · spice: ${i.spiceLevel}` : ''}
                    </p>
                    {i.instructions && <p className="mt-0.5 text-xs font-semibold">Item note: {i.instructions}</p>}
                  </li>
                ))}
              </ul>
              {o.instructions && (
                <p className="mt-2 rounded-card bg-suvai-surface px-3 py-2 text-sm">
                  <b>Cooking / delivery instructions:</b> {o.instructions}
                </p>
              )}
            </DetailSection>

            <div className="grid gap-3 md:grid-cols-2">
              <DetailSection title="Bill breakdown">
                <DetailRow label="Item subtotal" value={money(o.itemSubtotal)} />
                <DetailRow label={o.couponCode ? `Coupon ${o.couponCode}` : 'Coupon discount'}
                  value={o.couponDiscount ? `− ${money(o.couponDiscount)}` : money(0)} />
                <DetailRow label="Delivery fee" value={o.deliveryFee ? money(o.deliveryFee) : 'FREE'} />
                <DetailRow label="GST" value={money(o.gst)} />
                <DetailRow label="Platform fee" value={money(o.platformFee)} />
                <DetailRow label="Tip" value={money(o.tip)} />
                <div className="mt-2 border-t border-suvai-border pt-2">
                  <DetailRow label="Total" value={<span className="font-display text-lg font-extrabold">{money(o.total)}</span>} />
                </div>
              </DetailSection>
              <DetailSection title="Status timeline">
                {o.events && o.events.length > 0 ? (
                  <ol className="space-y-2.5">
                    {o.events.map((e, idx) => (
                      <li key={idx} className="flex gap-2.5 text-sm">
                        <span aria-hidden className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${idx === o.events!.length - 1 ? 'bg-suvai-primary' : 'bg-suvai-gold'}`} />
                        <span className="min-w-0">
                          <b>{statusLabel(e.toStatus)}</b>
                          <span className="block text-xs text-suvai-muted">
                            {fullDateTime(e.createdAt)}{e.note ? ` · ${e.note}` : ''}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="text-sm text-suvai-muted">No status events recorded yet.</p>}
                <DetailRow label="Last updated" value={fullDateTime(detail.updatedAt)} />
              </DetailSection>
            </div>

            {detail.group && (
              <DetailSection title="Group order">
                <DetailRow label="Group code" value={detail.group.code} />
                <DetailRow label="Host" value={`${detail.group.hostName} (#${detail.group.hostUserId})`} />
                <DetailRow label="Group status" value={pretty(detail.group.status)} />
                <DetailRow label="Members / items" value={`${detail.group.memberCount} members · ${detail.group.itemCount} items`} />
                <DetailRow label="Group subtotal" value={money(detail.group.subtotal)} />
                <DetailRow label="Group delivery fee" value={money(detail.group.deliveryFee)} />
                <DetailRow label="Group total" value={money(detail.group.grandTotal)} />
                <DetailRow label="Ordered at" value={detail.group.orderedAt ? fullDateTime(detail.group.orderedAt) : null} />
                {detail.group.members.length > 0 && (
                  <ul className="mt-2 divide-y divide-suvai-border border-t border-suvai-border">
                    {detail.group.members.map((m) => (
                      <li key={m.userId} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                        <span className="min-w-0 font-semibold">
                          {m.displayName}{m.host ? ' (host)' : ''}
                          <span className="block text-xs font-normal text-suvai-muted">
                            {m.itemCount} items · subtotal {money(m.subtotal)}
                          </span>
                        </span>
                        <span className="shrink-0 font-bold">share {money(Number(m.equalShare))}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </DetailSection>
            )}

            <DetailSection title="Delivery partner">
              {o.deliveryPartner ? (
                <>
                  <DetailRow label="Name" value={o.deliveryPartner.name} />
                  <DetailRow label="Phone" value={<a className="underline" href={`tel:${o.deliveryPartner.phone}`}>{o.deliveryPartner.phone}</a>} />
                  <DetailRow label="Vehicle" value={o.deliveryPartner.vehicle} />
                  <DetailRow label="Area" value={o.deliveryPartner.area} />
                  <DetailRow label="Online" value={o.deliveryPartner.online ? 'Yes' : 'No'} />
                  <DetailRow label="Rating / trips" value={`★ ${Number(o.deliveryPartner.rating).toFixed(1)} · ${o.deliveryPartner.trips} trips`} />
                  <DetailRow label="Assigned at" value={o.assignedAt ? fullDateTime(o.assignedAt) : null} />
                </>
              ) : (
                <p className={`text-sm font-semibold ${active ? 'text-[#9C2B1B]' : 'text-suvai-muted'}`}>
                  {o.status === 'WAITING_PARTNER_ASSIGNMENT' ? 'Waiting for partner assignment — assign one below to continue delivery.' : `No delivery partner assigned${active ? ' — assign one below.' : '.'}`}
                </p>
              )}
              {active && (
                <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                  <select aria-label="Delivery partner" value={partnerChoice}
                    onChange={(e) => setPartnerChoice(e.target.value)}
                    className="rounded-full border border-suvai-border bg-suvai-surface px-4 py-2.5 text-base outline-none sm:text-sm">
                    <option value="">Choose online partner…</option>
                    {assignable.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.area} · {p.activeOrderCount} active
                      </option>
                    ))}
                    {o.deliveryPartner && !assignable.some((p) => p.id === o.deliveryPartner?.id) && (
                      <option value={o.deliveryPartner.id}>{o.deliveryPartner.name} (current)</option>
                    )}
                  </select>
                  <ActionButton busy={busyKey === `assign-${o.orderCode}`}
                    onClick={() => { if (partnerChoice) onAssign(Number(partnerChoice)); }}>
                    {o.deliveryPartner ? 'Reassign' : 'Assign partner'}
                  </ActionButton>
                </div>
              )}
              {active && o.deliveryPartner
                && !['PICKED_UP', 'ON_THE_WAY', 'NEARBY'].includes(o.status) && (
                <div className="mt-2">
                  <ActionButton tone="ghost" busy={busyKey === `unassign-${o.orderCode}`}
                    onClick={onUnassign}>Unassign partner</ActionButton>
                </div>
              )}
            </DetailSection>

            {o.status === 'NEARBY' && (
              <p className="rounded-card border border-[#D8CBEA] bg-[#F3EEFB] px-4 py-3 text-sm font-semibold text-[#7A4E9E]">
                Partner is nearby. Only the assigned delivery partner can mark
                this order delivered, by confirming the customer&apos;s OTP.
              </p>
            )}
            {(next || cancellable) && (
              <DetailSection title="Order actions">
                <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                  <select aria-label="New status" value={statusChoice}
                    onChange={(e) => setStatusChoice(e.target.value)}
                    className="rounded-full border border-suvai-border bg-suvai-surface px-4 py-2.5 text-base outline-none sm:text-sm">
                    {next && <option value={next}>{statusLabel(next)}</option>}
                    {cancellable && <option value="CANCELLED">Cancel order</option>}
                  </select>
                  <ActionButton busy={busyKey === `status-${o.orderCode}`}
                    onClick={() => {
                      if (!statusChoice) return;
                      if (statusChoice === 'CANCELLED'
                        && !window.confirm(`Cancel order ${o.orderCode}? Refund rules will apply.`)) return;
                      onStatus(statusChoice);
                    }}>
                    Update status
                  </ActionButton>
                </div>
              </DetailSection>
            )}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

/* ---------------- Orders + assignment ---------------- */

function OrdersTab({ orders, partners, search, status, loading, error, busyKey,
  onSearch, onStatus, onRefresh, mutate, reload }: {
  orders: OrderView[]; partners: DeliveryPartner[]; search: string; status: string;
  loading: boolean; error: string | null; busyKey: string | null;
  onSearch: (v: string) => void; onStatus: (v: string) => void; onRefresh: () => void;
  mutate: Mutate; reload: () => Promise<unknown>;
}) {
  const [statusChoice, setStatusChoice] = useState<Record<string, string>>({});
  const [partnerChoice, setPartnerChoice] = useState<Record<string, string>>({});
  const [detailCode, setDetailCode] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminOrderDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const loadDetail = useCallback(async (code: string) => {
    setDetailLoading(true);
    try {
      setDetail(await api.getFresh<AdminOrderDetail>(
        `/api/v1/orders/admin/orders/${encodeURIComponent(code)}`));
      setDetailError(null);
    } catch (e) {
      setDetailError(errText(e, 'Could not load complete order details. Please retry.'));
    } finally { setDetailLoading(false); }
  }, []);
  const openDetail = useCallback((code: string) => {
    setDetailCode(code); setDetail(null); setDetailError(null);
    void loadDetail(code);
  }, [loadDetail]);
  /** Detail actions reload the list AND the open detail from the backend. */
  const reloadWithDetail = useCallback(async () => {
    await reload();
    if (detailCode) await loadDetail(detailCode);
  }, [reload, detailCode, loadDetail]);
  const assignable = partners.filter((p) => p.active && p.online);
  const nextStatus = (o: OrderView) => {
    if (o.status === 'NEARBY') return ''; // partner confirms delivery via OTP
    if (o.status === 'WAITING_PARTNER_ASSIGNMENT' && !o.deliveryPartner) return '';
    const i = ORDER_FLOW.indexOf(o.status);
    return i >= 0 && i < ORDER_FLOW.length - 1 ? ORDER_FLOW[i + 1] : '';
  };
  return (
    <Section title="Orders" action={<RefreshButton onClick={onRefresh} busy={loading} />}>
      <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
        <SearchBar label="admin-order-search" value={search} onChange={onSearch}
          placeholder="Search order code, restaurant, receiver or phone…" />
        <select aria-label="Filter by status" value={status}
          onChange={(e) => onStatus(e.target.value)}
          className="rounded-full border border-suvai-border bg-suvai-cream px-4 py-2.5 text-base outline-none sm:text-sm">
          <option value="">All statuses</option>
          {[...ORDER_FLOW, 'CANCELLED', 'PAYMENT_PENDING'].map((s) => (
            <option key={s} value={s}>{statusLabel(s)}</option>
          ))}
        </select>
      </div>
      <p className="mt-3 text-sm text-suvai-muted">
        Assign an online delivery partner to any active order. The assignment is saved
        in the backend and shown to the customer in tracking.
        {assignable.length === 0 && ' No partner is online right now — create one or switch one online in Delivery Partners.'}
      </p>
      {loading && orders.length === 0 ? <div className="mt-4"><LoadingRows label="Loading orders" /></div>
        : error && orders.length === 0 ? <div className="mt-4"><EmptyState title="Orders could not be loaded" body={error} /></div>
        : orders.length === 0 ? <div className="mt-4"><EmptyState title="No orders match" body="Try another search or status filter." /></div>
        : (
          <>
            <p className="mt-3 text-xs text-suvai-muted">{orders.length} order{orders.length === 1 ? '' : 's'} from the backend</p>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              {orders.slice(0, 50).map((o) => {
                const active = ACTIVE_STATUSES.includes(o.status);
                const next = nextStatus(o);
                const chosenStatus = statusChoice[o.orderCode] ?? next;
                const chosenPartner = partnerChoice[o.orderCode]
                  ?? (o.deliveryPartner ? String(o.deliveryPartner.id) : '');
                return (
                  <div key={o.orderCode} className="cursor-pointer"
                    onClick={() => openDetail(o.orderCode)}>
                  <OrderCard order={o}
                    footer={(
                      <div className="mt-3 space-y-3 border-t border-suvai-border pt-3"
                        onClick={(e) => e.stopPropagation()}>
                        <ActionButton tone="ghost" onClick={() => openDetail(o.orderCode)}>
                          View complete details
                        </ActionButton>
                        <p className="text-xs text-suvai-muted">
                          Deliver to {o.address} · {o.receiverName} · {o.receiverPhone}
                          {o.userId ? ` · customer #${o.userId}` : ''}
                        </p>
                        <p className="text-sm">
                          {o.deliveryPartner ? (
                            <>Delivery partner: <b>{o.deliveryPartner.name}</b>
                              {' '}· {o.deliveryPartner.phone} · {o.deliveryPartner.area}
                              {o.assignedAt ? ` · assigned ${timeLabel(o.assignedAt)}` : ''}</>
                          ) : active ? (
                            <span className="font-semibold text-[#9C2B1B]">{o.status === 'WAITING_PARTNER_ASSIGNMENT' ? 'Waiting for partner assignment — assign a partner to continue delivery' : 'No delivery partner assigned'}</span>
                          ) : 'No delivery partner assigned'}
                        </p>
                        {active && (
                          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                            <select aria-label={`Delivery partner for ${o.orderCode}`}
                              value={chosenPartner}
                              onChange={(e) => setPartnerChoice((p) => ({ ...p, [o.orderCode]: e.target.value }))}
                              className="rounded-full border border-suvai-border bg-suvai-surface px-4 py-2.5 text-base outline-none sm:text-sm">
                              <option value="">Choose online partner…</option>
                              {assignable.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} · {p.area} · {p.activeOrderCount} active
                                </option>
                              ))}
                              {o.deliveryPartner && !assignable.some((p) => p.id === o.deliveryPartner?.id) && (
                                <option value={o.deliveryPartner.id}>
                                  {o.deliveryPartner.name} (current)
                                </option>
                              )}
                            </select>
                            <ActionButton busy={busyKey === `assign-${o.orderCode}`}
                              onClick={() => {
                                if (!chosenPartner) return;
                                const partner = partners.find((p) => String(p.id) === chosenPartner);
                                void mutate(`assign-${o.orderCode}`,
                                  () => api.post(`/api/v1/orders/admin/orders/${o.orderCode}/assign`,
                                    { deliveryPartnerId: Number(chosenPartner) }),
                                  `${partner?.name ?? 'Partner'} assigned to order ${o.orderCode}.`, reload);
                              }}>
                              {o.deliveryPartner ? 'Reassign' : 'Assign partner'}
                            </ActionButton>
                          </div>
                        )}
                        {active && o.deliveryPartner
                          && !['PICKED_UP', 'ON_THE_WAY', 'NEARBY'].includes(o.status) && (
                          <ActionButton tone="ghost" busy={busyKey === `unassign-${o.orderCode}`}
                            onClick={() => {
                              void mutate(`unassign-${o.orderCode}`,
                                () => api.post(`/api/v1/orders/admin/orders/${o.orderCode}/unassign`),
                                `Delivery partner removed from order ${o.orderCode}.`, reload);
                            }}>
                            Unassign
                          </ActionButton>
                        )}
                        {o.status === 'NEARBY' && (
                          <p className="text-sm font-semibold text-[#7A4E9E]">
                            Partner nearby — only the assigned partner can mark delivered (customer OTP).
                          </p>
                        )}
                        {(next || ['PLACED', 'ACCEPTED', 'PAYMENT_PENDING'].includes(o.status)) && (
                          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                            <select aria-label={`New status for ${o.orderCode}`}
                              value={chosenStatus}
                              onChange={(e) => setStatusChoice((p) => ({ ...p, [o.orderCode]: e.target.value }))}
                              className="rounded-full border border-suvai-border bg-suvai-surface px-4 py-2.5 text-base outline-none sm:text-sm">
                              {next && <option value={next}>{statusLabel(next)}</option>}
                              {['PLACED', 'ACCEPTED', 'PAYMENT_PENDING'].includes(o.status) && (
                                <option value="CANCELLED">CANCELLED</option>
                              )}
                            </select>
                            <ActionButton tone="ghost" busy={busyKey === `status-${o.orderCode}`}
                              onClick={() => {
                                if (!chosenStatus) return;
                                if (chosenStatus === 'CANCELLED'
                                  && !window.confirm(`Cancel order ${o.orderCode}? Refund rules will apply.`)) return;
                                void mutate(`status-${o.orderCode}`,
                                  () => api.post(`/api/v1/orders/admin/orders/${o.orderCode}/status`,
                                    { toStatus: chosenStatus }),
                                  `Order ${o.orderCode} moved to ${statusLabel(chosenStatus)}.`, reload);
                              }}>
                              Update status
                            </ActionButton>
                          </div>
                        )}
                      </div>
                    )} />
                  </div>
                );
              })}
            </div>
            {orders.length > 50 && (
              <p className="mt-3 text-xs text-suvai-muted">Showing first 50 — refine the search to narrow down.</p>
            )}
          </>
        )}
      {detailCode && (
        <OrderDetailModal detail={detail} loading={detailLoading} error={detailError}
          partners={partners} busyKey={busyKey}
          onClose={() => { setDetailCode(null); setDetail(null); setDetailError(null); }}
          onRetry={() => void loadDetail(detailCode)}
          onAssign={(partnerId) => {
            const partner = partners.find((p) => p.id === partnerId);
            void mutate(`assign-${detailCode}`,
              () => api.post(`/api/v1/orders/admin/orders/${detailCode}/assign`,
                { deliveryPartnerId: partnerId }),
              `${partner?.name ?? 'Partner'} assigned to order ${detailCode}.`,
              reloadWithDetail);
          }}
          onUnassign={() => {
            void mutate(`unassign-${detailCode}`,
              () => api.post(`/api/v1/orders/admin/orders/${detailCode}/unassign`),
              `Delivery partner removed from order ${detailCode}.`, reloadWithDetail);
          }}
          onStatus={(toStatus) => {
            void mutate(`status-${detailCode}`,
              () => api.post(`/api/v1/orders/admin/orders/${detailCode}/status`, { toStatus }),
              `Order ${detailCode} moved to ${toStatus.replace(/_/g, ' ')}.`,
              reloadWithDetail);
          }} />
      )}
    </Section>
  );
}

/* ---------------- System health ---------------- */

function HealthTab({ onRefreshAll }: { onRefreshAll: () => void }) {
  const [health, setHealth] = useState<'checking' | 'UP' | 'DOWN' | 'unknown'>('checking');
  const check = useCallback(async () => {
    setHealth('checking');
    try {
      const res = await fetch(apiUrl('/actuator/health'));
      if (!res.ok) { setHealth('DOWN'); return; }
      const body = (await res.json().catch(() => null)) as { status?: unknown } | null;
      setHealth(body && typeof body.status === 'string'
        ? (body.status.toUpperCase() === 'UP' ? 'UP' : 'DOWN') : 'unknown');
    } catch { setHealth('DOWN'); }
  }, []);
  useEffect(() => { void check(); }, [check]);
  return (
    <Section title="System Health" action={(
      <RefreshButton busy={health === 'checking'}
        onClick={() => { void check(); onRefreshAll(); }} />
    )}>
      <div className="flex flex-wrap items-center gap-3">
        <Pill tone={health === 'UP' ? 'green' : health === 'DOWN' ? 'red' : 'grey'}>
          Gateway: {health === 'checking' ? 'Checking…' : health}
        </Pill>
        <p className="min-w-0 flex-1 text-sm text-suvai-muted">
          Checked live against the gateway health endpoint
          {API_BASE ? ` (${API_BASE})` : ' (same origin)'}.
          Open a service link to see its own health response.
        </p>
      </div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <li>
          <a href={apiUrl('/actuator/health')} target="_blank" rel="noreferrer"
            className="block truncate rounded-card border border-suvai-border bg-suvai-cream/60 px-4 py-3 text-sm font-semibold active:scale-[0.99]">
            API gateway
            <span className="block truncate text-xs font-normal text-suvai-muted">{apiUrl('/actuator/health')}</span>
          </a>
        </li>
        {SERVICE_HEALTH_LINKS.map((s) => (
          <li key={s.url}>
            <a href={s.url} target="_blank" rel="noreferrer"
              className="block truncate rounded-card border border-suvai-border bg-suvai-cream/60 px-4 py-3 text-sm font-semibold active:scale-[0.99]">
              {s.name}
              <span className="block truncate text-xs font-normal text-suvai-muted">{s.url}</span>
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/* ---------------- Admin profile ---------------- */

function ProfileTab({ user, onLogout, setNotice }: {
  user: UserView; onLogout?: () => void; setNotice: (n: string | null) => void;
}) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email ?? '');
  const [mobile, setMobile] = useState(user.mobile ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function saveProfile() {
    setBusy('profile'); setError(null);
    try {
      const updated = await api.put<UserView>('/api/v1/auth/me', {
        name: name.trim(), email: email.trim() || null, mobile: mobile.trim() || null,
      });
      updateStoredUser({ ...user, ...updated });
      setNotice('Admin profile saved to the backend.');
    } catch (e) {
      setError(errText(e, 'Profile could not be saved. Please try again.'));
    } finally { setBusy(null); }
  }
  async function changePassword() {
    if (newPassword.length < 8) { setError('New password must be at least 8 characters.'); return; }
    setBusy('password'); setError(null);
    try {
      const tokens = await api.post<AuthTokens>('/api/v1/auth/change-password',
        { currentPassword, newPassword });
      saveSession(tokens);
      setCurrentPassword(''); setNewPassword('');
      setNotice('Password changed. Other sessions have been signed out.');
    } catch (e) {
      setError(errText(e, 'Password could not be changed. Please try again.'));
    } finally { setBusy(null); }
  }
  return (
    <Section title="Admin Profile">
      {error && (
        <p role="alert" className="mb-4 rounded-card border border-[#E5B7AE] bg-[#FDF1EF] px-4 py-3 text-sm font-semibold text-[#9C2B1B]">
          {error}
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={(e) => e.preventDefault()}
          className="rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
          <h3 className="font-display text-base font-extrabold">Your profile</h3>
          <p className="mt-1 text-sm text-suvai-muted">
            Signed in as <b className="text-suvai-ink">{user.username ? `@${user.username}` : user.name}</b>
            {' '}· {user.role} · account #{user.id}
          </p>
          <div className="mt-4 grid gap-3">
            <label className="block"><span className={labelCls}>Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></label>
            <label className="block"><span className={labelCls}>Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></label>
            <label className="block"><span className={labelCls}>Mobile</span>
              <input type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} className={inputCls} /></label>
          </div>
          <div className="mt-4">
            <ActionButton busy={busy === 'profile'} onClick={() => { void saveProfile(); }}>
              Save profile
            </ActionButton>
          </div>
        </form>
        <form onSubmit={(e) => e.preventDefault()}
          className="rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
          <h3 className="font-display text-base font-extrabold">Change password</h3>
          <div className="mt-4 grid gap-3">
            <label className="block"><span className={labelCls}>Current password</span>
              <input type="password" value={currentPassword} autoComplete="current-password"
                onChange={(e) => setCurrentPassword(e.target.value)} className={inputCls} /></label>
            <label className="block"><span className={labelCls}>New password</span>
              <input type="password" value={newPassword} autoComplete="new-password"
                placeholder="At least 8 characters"
                onChange={(e) => setNewPassword(e.target.value)} className={inputCls} /></label>
          </div>
          <div className="mt-4">
            <ActionButton busy={busy === 'password'} onClick={() => { void changePassword(); }}>
              Change password
            </ActionButton>
          </div>
        </form>
      </div>
      <div className="mt-5 rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
        <h3 className="font-display text-base font-extrabold">Ordering food</h3>
        <p className="mt-1 text-sm text-suvai-muted">
          Admin accounts manage the platform only. To order food, log out and sign in
          with a separate customer account — then the main Suvai website opens.
        </p>
        {onLogout && (
          <div className="mt-4">
            <ActionButton tone="danger" onClick={onLogout}>Logout</ActionButton>
          </div>
        )}
      </div>
    </Section>
  );
}

/* ---------------- Partner accounts ---------------- */

type PartnerRole = 'RESTAURANT' | 'DELIVERY' | 'ADMIN';
const PARTNER_ROLES: { key: PartnerRole; label: string }[] = [
  { key: 'RESTAURANT', label: 'Restaurant' },
  { key: 'DELIVERY', label: 'Delivery' },
  { key: 'ADMIN', label: 'Admin' },
];

function PartnerAccountsSection({ restaurants, partners }: {
  restaurants: RestaurantView[]; partners: DeliveryPartner[];
}) {
  const [accounts, setAccounts] = useState<PartnerAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeKind, setNoticeKind] = useState<'success' | 'error'>('success');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<PartnerRole>('RESTAURANT');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const [riderId, setRiderId] = useState('');
  const [deliveryPhone, setDeliveryPhone] = useState('');
  const [deliveryArea, setDeliveryArea] = useState('');
  const [deliveryVehicle, setDeliveryVehicle] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [resetForId, setResetForId] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAccounts(await api.getFresh<PartnerAccount[]>('/api/v1/auth/admin/partners'));
      setError(null);
    } catch (e) {
      setError(errText(e, 'Could not load partner accounts. Please try again.'));
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function createAccount() {
    setNotice(null);
    if (!name.trim() || !username.trim()) { setNoticeKind('error'); setNotice('Enter the partner name and username.'); return; }
    if (temporaryPassword.length < 8) { setNoticeKind('error'); setNotice('Temporary password must be at least 8 characters.'); return; }
    if (role === 'RESTAURANT' && !restaurantId) { setNoticeKind('error'); setNotice('Choose the linked restaurant.'); return; }
    setBusyKey('create');
    try {
      const created = await api.post<PartnerAccount>('/api/v1/auth/admin/partners', {
        name: name.trim(), username: username.trim(), role, temporaryPassword,
        ...(role === 'RESTAURANT' ? { restaurantId: Number(restaurantId) } : {}),
        ...(role === 'DELIVERY' && riderId ? { riderId } : {}),
        ...(role === 'DELIVERY' && !riderId ? {
          deliveryPhone: deliveryPhone.trim() || undefined,
          deliveryArea: deliveryArea.trim() || undefined,
          deliveryVehicle: deliveryVehicle.trim() || undefined,
        } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(mobile.trim() ? { mobile: mobile.trim() } : {}),
      });
      await load();
      setName(''); setUsername(''); setTemporaryPassword('');
      setRestaurantId(''); setRiderId(''); setEmail(''); setMobile('');
      setDeliveryPhone(''); setDeliveryArea(''); setDeliveryVehicle('');
      setNoticeKind('success');
      setNotice(created.deliveryProfileCreated
        ? 'Delivery account created — rider profile auto-created and linked. Share the temporary password — they must change it at first sign-in.'
        : 'Partner account created in the backend. Share the temporary password — they must change it at first sign-in.');
    } catch (e) {
      setNoticeKind('error'); setNotice(errText(e, 'Partner account could not be created.'));
    } finally { setBusyKey(null); }
  }
  async function submitReset(account: PartnerAccount) {
    if (resetPassword.length < 8) { setNoticeKind('error'); setNotice('Temporary password must be at least 8 characters.'); return; }
    setBusyKey(`reset-${account.id}`); setNotice(null);
    try {
      await api.post(`/api/v1/auth/admin/partners/${account.id}/reset-password`,
        { temporaryPassword: resetPassword });
      await load();
      setResetForId(null); setResetPassword('');
      setNoticeKind('success'); setNotice(`Password reset for ${account.name}. Share the new temporary password with them.`);
    } catch (e) {
      setNoticeKind('error'); setNotice(errText(e, 'Password could not be reset.'));
    } finally { setBusyKey(null); }
  }
  async function setEnabled(account: PartnerAccount, enabled: boolean) {
    if (!window.confirm(`${enabled ? 'Enable' : 'Disable'} ${account.name} (@${account.username})?`)) return;
    setBusyKey(`enabled-${account.id}`); setNotice(null);
    try {
      await api.post(`/api/v1/auth/admin/partners/${account.id}/${enabled ? 'enable' : 'disable'}`);
      await load();
      setNoticeKind('success'); setNotice(`${account.name} is now ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (e) {
      setNoticeKind('error'); setNotice(errText(e, 'Account could not be updated.'));
    } finally { setBusyKey(null); }
  }
  const linkedLabel = (a: PartnerAccount) => {
    if (a.restaurantId != null) {
      const r = restaurants.find((x) => x.id === a.restaurantId);
      return r ? `${r.name} · ${r.area}` : `Restaurant #${a.restaurantId}`;
    }
    if (a.riderId) {
      const p = partners.find((x) => String(x.id) === String(a.riderId));
      return p ? `${p.name} · ${p.area}` : `Rider #${a.riderId}`;
    }
    return null;
  };

  return (
    <Section title="Partner Accounts"
      action={<RefreshButton onClick={() => { void load(); }} busy={loading} />}>
      <p className="text-sm text-suvai-muted">
        Restaurant, delivery and admin logins issued by Suvai. No public register —
        partners sign in with username + password and must replace the temporary
        password at first sign-in.
      </p>
      <div className="mt-4"><Notice text={notice} onClose={() => setNotice(null)} timeoutMs={noticeKind === 'error' ? 6000 : 3500} /></div>
      <form className="mt-4 rounded-card border border-suvai-border bg-suvai-cream/60 p-4"
        onSubmit={(e) => e.preventDefault()}>
        <h3 className="font-display text-base font-extrabold">Create partner account</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block"><span className={labelCls}>Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Username</span>
            <input value={username} autoCapitalize="none" autoCorrect="off"
              onChange={(e) => setUsername(e.target.value)} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value as PartnerRole)} className={inputCls}>
              {PARTNER_ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select></label>
          <label className="block"><span className={labelCls}>Temporary password</span>
            <input type="password" value={temporaryPassword} autoComplete="new-password"
              placeholder="At least 8 characters"
              onChange={(e) => setTemporaryPassword(e.target.value)} className={inputCls} /></label>
          {role === 'RESTAURANT' && (
            <label className="block sm:col-span-2"><span className={labelCls}>Linked restaurant</span>
              <select value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)} className={inputCls}>
                <option value="">Choose a restaurant…</option>
                {restaurants.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.area}</option>)}
              </select></label>
          )}
          {role === 'DELIVERY' && (
            <>
              <label className="block sm:col-span-2"><span className={labelCls}>Linked delivery partner</span>
                <select value={riderId} onChange={(e) => setRiderId(e.target.value)} className={inputCls}>
                  <option value="">Auto-create new profile</option>
                  {partners.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.area}</option>)}
                </select>
                <span className="mt-1 block text-xs text-suvai-muted">
                  Auto-create makes a new rider profile for this login and links it —
                  no need to create the partner first.
                </span></label>
              {!riderId && (
                <>
                  <label className="block"><span className={labelCls}>Delivery phone (optional)</span>
                    <input type="tel" value={deliveryPhone} placeholder="Defaults to mobile"
                      onChange={(e) => setDeliveryPhone(e.target.value)} className={inputCls} /></label>
                  <label className="block"><span className={labelCls}>Delivery area (optional)</span>
                    <input value={deliveryArea} placeholder="Chennai"
                      onChange={(e) => setDeliveryArea(e.target.value)} className={inputCls} /></label>
                  <label className="block"><span className={labelCls}>Vehicle (optional)</span>
                    <input value={deliveryVehicle} placeholder="Bike"
                      onChange={(e) => setDeliveryVehicle(e.target.value)} className={inputCls} /></label>
                </>
              )}
            </>
          )}
          <label className="block"><span className={labelCls}>Email (optional)</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>Mobile (optional)</span>
            <input type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} className={inputCls} /></label>
        </div>
        <div className="mt-4">
          <ActionButton busy={busyKey === 'create'} onClick={() => { void createAccount(); }}>
            Create account
          </ActionButton>
        </div>
      </form>

      {loading && accounts.length === 0 ? <div className="mt-4"><LoadingRows label="Loading partner accounts" /></div>
        : error && accounts.length === 0 ? <div className="mt-4"><EmptyState title="Partner accounts could not be loaded" body={error} /></div>
        : accounts.length === 0 ? <div className="mt-4"><EmptyState title="No partner accounts yet" body="Create the first account with the form above." /></div>
        : (
          <ul className="mt-4 grid gap-3 lg:grid-cols-2">
            {accounts.map((a) => (
              <li key={a.id} className="rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-display font-extrabold">{a.name}</p>
                    <p className="truncate text-sm text-suvai-muted">@{a.username}</p>
                  </div>
                  <span className="flex shrink-0 flex-wrap gap-1.5">
                    <Pill tone="blue">{a.role}</Pill>
                    <Pill tone={a.enabled ? 'green' : 'red'}>{a.enabled ? 'Enabled' : 'Disabled'}</Pill>
                    {a.mustChangePassword && <Pill tone="amber">Password change pending</Pill>}
                  </span>
                </div>
                <p className="mt-2 text-sm text-suvai-muted">
                  {linkedLabel(a) ? `Linked to ${linkedLabel(a)} · ` : ''}
                  Created {timeLabel(a.createdAt)}
                  {a.lastLoginAt ? ` · last sign-in ${timeLabel(a.lastLoginAt)}` : ' · never signed in'}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <ActionButton tone="ghost" onClick={() => {
                    setResetForId(resetForId === a.id ? null : a.id); setResetPassword('');
                  }}>Reset password</ActionButton>
                  {a.enabled
                    ? <ActionButton tone="danger" busy={busyKey === `enabled-${a.id}`}
                        onClick={() => { void setEnabled(a, false); }}>Disable</ActionButton>
                    : <ActionButton tone="ghost" busy={busyKey === `enabled-${a.id}`}
                        onClick={() => { void setEnabled(a, true); }}>Enable</ActionButton>}
                </div>
                {resetForId === a.id && (
                  <form className="mt-3 rounded-card border border-suvai-border bg-suvai-surface p-3"
                    onSubmit={(e) => e.preventDefault()}>
                    <label className="block">
                      <span className={labelCls}>New temporary password for @{a.username}</span>
                      <input type="password" value={resetPassword} autoComplete="new-password"
                        placeholder="At least 8 characters"
                        onChange={(e) => setResetPassword(e.target.value)} className={inputCls} />
                    </label>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <ActionButton busy={busyKey === `reset-${a.id}`}
                        onClick={() => { void submitReset(a); }}>Save temporary password</ActionButton>
                      <ActionButton tone="ghost" onClick={() => setResetForId(null)}>Cancel</ActionButton>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
    </Section>
  );
}
