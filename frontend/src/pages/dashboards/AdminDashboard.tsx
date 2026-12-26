/**
 * Admin dashboard: catalog overview, order oversight and service
 * health for the Suvai platform. Catalog figures come from the public
 * catalog API; order figures cover the orders visible to the signed-in
 * account (GET /api/v1/orders). Partner accounts (restaurant,
 * delivery, admin) are managed through /api/v1/auth/admin/partners;
 * there is no customer-directory endpoint yet, so that section says
 * so plainly instead of showing invented data.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, apiUrl, API_BASE, type PartnerAccount, type UserView } from '../../api/client';
import { ACTIVE_STATUSES, type DishCardView, type PageResponse, type RestaurantView } from '../../api/types';
import {
  DashboardShell, StatGrid, StatCard, Section, EmptyState, LoadingRows,
  OrderCard, Notice, RefreshButton, ActionButton, useOrders, useCatalog,
  money, isToday, timeLabel, errText, isAdminRole, type DashboardKind,
} from './shared';

type OrderFilter = 'ALL' | 'ACTIVE' | 'DELIVERED' | 'CANCELLED';

const ORDER_FILTERS: { key: OrderFilter; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'DELIVERED', label: 'Delivered' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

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

type HealthState = 'checking' | 'UP' | 'DOWN' | 'unknown';

export function AdminDashboard({ user, onBack, onSwitch, onLogin, onLogout, onOpenRestaurant }: {
  user: UserView | null;
  onBack: () => void;
  onSwitch: (k: DashboardKind) => void;
  onLogin: () => void;
  onLogout?: () => void;
  onOpenRestaurant: (id: number) => void;
}) {
  const admin = isAdminRole(user?.role);
  const catalog = useCatalog();
  const ordersState = useOrders(!!user);
  const { orders } = ordersState;

  const [search, setSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('ALL');

  /* Meal-time dish feed count. The endpoint returns a capped feed, not
     a catalog total, so the stat is labelled for exactly what was
     counted: dishes in the current feed (limit 60). */
  const [dishFeedCount, setDishFeedCount] = useState<number | null>(null);
  const [dishError, setDishError] = useState<string | null>(null);
  const loadDishes = useCallback(async () => {
    try {
      const data = await api.get<DishCardView[] | PageResponse<DishCardView>>(
        '/api/v1/catalog/dishes?limit=60',
      );
      const list = Array.isArray(data) ? data : (data?.items ?? []);
      setDishFeedCount(list.length);
      setDishError(null);
    } catch (e) {
      setDishFeedCount(null);
      setDishError(errText(e, 'Could not load the dish feed.'));
    }
  }, []);
  useEffect(() => { void loadDishes(); }, [loadDishes]);

  /* Gateway health, checked live from the browser. Individual service
     endpoints are linked below rather than polled, so no status is
     claimed for them here. */
  const [health, setHealth] = useState<HealthState>('checking');
  const checkHealth = useCallback(async () => {
    setHealth('checking');
    try {
      const res = await fetch(apiUrl('/actuator/health'));
      if (!res.ok) { setHealth('DOWN'); return; }
      const body = (await res.json().catch(() => null)) as { status?: unknown } | null;
      if (body && typeof body.status === 'string') {
        setHealth(body.status.toUpperCase() === 'UP' ? 'UP' : 'DOWN');
      } else {
        setHealth('unknown');
      }
    } catch {
      setHealth('DOWN');
    }
  }, []);
  useEffect(() => { void checkHealth(); }, [checkHealth]);

  const ordersToday = useMemo(() => orders.filter((o) => isToday(o.createdAt)), [orders]);
  const deliveredRevenueToday = useMemo(
    () => ordersToday.filter((o) => o.status === 'DELIVERED').reduce((sum, o) => sum + o.total, 0),
    [ordersToday],
  );
  const activeOrders = useMemo(
    () => orders.filter((o) => ACTIVE_STATUSES.includes(o.status)),
    [orders],
  );

  const filteredRestaurants = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return catalog.restaurants;
    return catalog.restaurants.filter((r) =>
      r.name.toLowerCase().includes(q)
      || r.area.toLowerCase().includes(q)
      || r.cuisines.toLowerCase().includes(q));
  }, [catalog.restaurants, search]);
  const visibleRestaurants = filteredRestaurants.slice(0, 30);

  const filteredOrders = useMemo(() => {
    switch (orderFilter) {
      case 'ACTIVE': return orders.filter((o) => ACTIVE_STATUSES.includes(o.status));
      case 'DELIVERED': return orders.filter((o) => o.status === 'DELIVERED');
      case 'CANCELLED': return orders.filter((o) => o.status === 'CANCELLED');
      default: return orders;
    }
  }, [orders, orderFilter]);
  const visibleOrders = filteredOrders.slice(0, 20);

  const orderCountFor = (key: OrderFilter): number => {
    switch (key) {
      case 'ACTIVE': return activeOrders.length;
      case 'DELIVERED': return orders.filter((o) => o.status === 'DELIVERED').length;
      case 'CANCELLED': return orders.filter((o) => o.status === 'CANCELLED').length;
      default: return orders.length;
    }
  };

  const refreshAll = useCallback(() => {
    void catalog.refresh();
    void ordersState.refresh();
    void loadDishes();
    void checkHealth();
    // catalog/ordersState objects are recreated per render; their
    // refresh callbacks are the stable parts we depend on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog.refresh, ordersState.refresh, loadDishes, checkHealth]);

  const healthLabel = health === 'checking' ? 'Checking…'
    : health === 'UP' ? 'UP'
      : health === 'DOWN' ? 'Down' : 'Unknown';
  const healthClasses = health === 'UP'
    ? 'bg-[#124A2A] text-[#FFF3E2]'
    : health === 'DOWN'
      ? 'bg-[#F6E3E0] text-[#9C2B1B]'
      : 'bg-suvai-cream text-suvai-muted';

  return (
    <DashboardShell
      kind="admin"
      title="Admin dashboard"
      script="Suvai control room"
      subtitle="Catalog, orders and service health across Suvai — figures come straight from the live API."
      user={user}
      requiredRole="ADMIN"
      onBack={onBack}
      onSwitch={onSwitch}
      onLogin={onLogin}
      onLogout={onLogout}
      sections={[
        { id: 'admin-overview', label: 'Overview' },
        { id: 'admin-restaurants', label: 'Restaurants' },
        { id: 'admin-orders', label: 'Orders' },
        { id: 'admin-partners', label: 'Partner Accounts' },
        { id: 'admin-health', label: 'System Health' },
      ]}
    >
      <Notice text={ordersState.notice} />

      <div id="admin-overview" className="scroll-mt-5">
      <StatGrid>
        <StatCard
          value={catalog.loading ? '…' : String(catalog.restaurants.length)}
          label="Restaurants"
          sub="listed in Chennai"
          bg="#124A2A"
        />
        <StatCard
          value={catalog.loading ? '…' : String(catalog.areas.length)}
          label="Areas"
          sub="delivery areas served"
          bg="#B5441A"
        />
        <StatCard
          value={dishFeedCount === null ? '—' : String(dishFeedCount)}
          label="Meal-time dishes"
          sub={dishError ? 'feed could not be loaded' : 'in current feed'}
          bg="#C48A1A"
        />
        <StatCard
          value={user ? String(ordersToday.length) : '—'}
          label="Orders today"
          sub={user ? 'placed since midnight' : 'sign in to view'}
          bg="#274B8F"
        />
        <StatCard
          value={user ? money(deliveredRevenueToday) : '—'}
          label="Delivered revenue today"
          sub={user ? 'from delivered orders today' : 'sign in to view'}
          bg="#176B34"
        />
        <StatCard
          value={user ? String(activeOrders.length) : '—'}
          label="Active orders"
          sub={user ? 'placed through on the way' : 'sign in to view'}
          bg="#8A5A00"
        />
      </StatGrid>
      </div>

      <Section
        id="admin-restaurants"
        title="Restaurants"
        action={(
          <RefreshButton
            onClick={() => { void catalog.refresh(); void loadDishes(); }}
            busy={catalog.loading}
          />
        )}
      >
        <label className="sr-only" htmlFor="admin-restaurant-search">Search restaurants</label>
        <input
          id="admin-restaurant-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, area or cuisine…"
          className="w-full rounded-full border border-suvai-border bg-suvai-cream px-4 py-2.5 text-sm outline-none transition focus:border-suvai-gold"
        />

        {catalog.loading ? (
          <div className="mt-4"><LoadingRows label="Loading restaurants" /></div>
        ) : catalog.error ? (
          <div className="mt-4">
            <EmptyState title="Catalog could not be loaded" body={catalog.error} />
          </div>
        ) : filteredRestaurants.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="No restaurants match"
              body={search.trim()
                ? `Nothing matches “${search.trim()}” by name, area or cuisine. Try a shorter search.`
                : 'No restaurants are listed in the catalog yet.'}
            />
          </div>
        ) : (
          <>
            <p className="mt-3 text-xs text-suvai-muted">
              {filteredRestaurants.length} restaurant{filteredRestaurants.length === 1 ? '' : 's'}
              {search.trim() ? ` matching “${search.trim()}”` : ' in Chennai'}
              {filteredRestaurants.length > visibleRestaurants.length
                ? ` · showing first ${visibleRestaurants.length}, refine the search to narrow down`
                : ''}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visibleRestaurants.map((r) => {
                // Admin shell is isolated: cards are information only,
                // never a door into the customer menu screen.
                const cardCls = 'overflow-hidden rounded-card border border-suvai-border bg-suvai-cream/60 text-left';
                const inner = (<>
                  {r.imageUrl && (
                    <img
                      src={r.imageUrl}
                      alt=""
                      loading="lazy"
                      className="h-28 w-full object-cover"
                    />
                  )}
                  <span className="block p-4">
                    <span className="flex flex-wrap items-start justify-between gap-2">
                      <span className="min-w-0 font-display font-extrabold">{r.name}</span>
                      <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                        r.openNow ? 'bg-[#E4F2E4] text-[#176B34]' : 'bg-[#F6E3E0] text-[#9C2B1B]'
                      }`}>
                        {r.openNow ? 'Open now' : 'Closed'}
                      </span>
                    </span>
                    <span className="mt-1 block truncate text-sm text-suvai-muted">
                      {r.area} · {r.cuisines}
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
                      <span>★ {r.rating.toFixed(1)} ({r.ratingCount.toLocaleString('en-IN')})</span>
                      {r.pureVeg && <span className="text-[#176B34]">Pure veg</span>}
                      <span className="text-suvai-muted">{r.deliveryTime}</span>
                      <span className="text-suvai-muted">{money(r.costForTwo)} for two</span>
                      {r.distanceKm > 0 && (
                        <span className="text-suvai-muted">{r.distanceKm.toFixed(1)} km</span>
                      )}
                    </span>
                    {r.offerText && (
                      <span className="mt-2 block truncate text-xs font-bold text-[#B5441A]">
                        {r.offerText}
                      </span>
                    )}
                  </span>
                </>);
                return admin ? (
                  <article key={r.id} className={cardCls}>{inner}</article>
                ) : (
                  <button key={r.id} type="button" onClick={() => onOpenRestaurant(r.id)}
                    className={`${cardCls} transition active:scale-[0.99]`}>{inner}</button>
                );
              })}
            </div>
          </>
        )}
      </Section>

      <Section
        id="admin-orders"
        title="Orders"
        action={user ? (
          <RefreshButton onClick={() => { void ordersState.refresh(); }} busy={ordersState.loading} />
        ) : undefined}
      >
        {!user ? (
          <EmptyState
            title="Sign in to see orders"
            body="Order oversight needs a signed-in admin account. Use the Login button above, then return here."
          />
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter orders by status">
              {ORDER_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setOrderFilter(f.key)}
                  aria-pressed={orderFilter === f.key}
                  className={`rounded-full px-4 py-2 font-display text-sm font-bold transition active:scale-95 ${
                    orderFilter === f.key
                      ? 'bg-suvai-primary text-white shadow-card'
                      : 'border border-suvai-border bg-suvai-cream text-suvai-ink'
                  }`}
                >
                  {f.label} ({orderCountFor(f.key)})
                </button>
              ))}
            </div>

            {ordersState.loading ? (
              <div className="mt-4"><LoadingRows label="Loading orders" /></div>
            ) : ordersState.error ? (
              <div className="mt-4">
                <EmptyState title="Orders could not be loaded" body={ordersState.error} />
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={orderFilter === 'ALL' ? 'No orders yet' : `No ${orderFilter.toLowerCase()} orders`}
                  body={orderFilter === 'ALL'
                    ? 'Orders visible to this account will appear here as they are placed.'
                    : 'Try another status filter, or refresh to check for new orders.'}
                />
              </div>
            ) : (
              <>
                <div className="mt-4 grid gap-3 lg:grid-cols-2">
                  {visibleOrders.map((order) => (
                    <OrderCard
                      key={order.orderCode}
                      order={order}
                      footer={(
                        <p className="mt-3 truncate text-xs text-suvai-muted">
                          Deliver to {order.address}
                          {order.etaMinutes > 0 ? ` · ETA ${order.etaMinutes} min` : ''}
                        </p>
                      )}
                    />
                  ))}
                </div>
                {filteredOrders.length > visibleOrders.length && (
                  <p className="mt-3 text-xs text-suvai-muted">
                    Showing the first {visibleOrders.length} of {filteredOrders.length} orders in this view.
                  </p>
                )}
              </>
            )}
          </>
        )}
      </Section>

      {admin && (
        <PartnerAccountsSection restaurants={catalog.restaurants} />
      )}

      <Section title="Customers">
        <EmptyState
          title="Customer directory is not exposed by the current API"
          body="There is no endpoint yet for listing customer accounts, so no customer figures are shown here. Partner accounts are managed in the section above."
        />
      </Section>

      <Section
        id="admin-health"
        title="System health"
        action={<RefreshButton onClick={refreshAll} busy={health === 'checking'} />}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className={`inline-flex items-center rounded-full px-3 py-1.5 text-xs font-extrabold ${healthClasses}`}>
            Gateway: {healthLabel}
          </span>
          <p className="min-w-0 flex-1 text-sm text-suvai-muted">
            Checked live from your browser against the gateway health endpoint
            {API_BASE ? ` (${API_BASE})` : ' (same origin)'}.
            Individual services are linked below — open a link to see that
            service&apos;s own health response.
          </p>
        </div>

        <ul className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <li>
            <a
              href={apiUrl('/actuator/health')}
              target="_blank"
              rel="noreferrer"
              className="block truncate rounded-card border border-suvai-border bg-suvai-cream/60 px-4 py-3 text-sm font-semibold transition active:scale-[0.99]"
            >
              API gateway
              <span className="block truncate text-xs font-normal text-suvai-muted">
                {apiUrl('/actuator/health')}
              </span>
            </a>
          </li>
          {SERVICE_HEALTH_LINKS.map((s) => (
            <li key={s.url}>
              <a
                href={s.url}
                target="_blank"
                rel="noreferrer"
                className="block truncate rounded-card border border-suvai-border bg-suvai-cream/60 px-4 py-3 text-sm font-semibold transition active:scale-[0.99]"
              >
                {s.name}
                <span className="block truncate text-xs font-normal text-suvai-muted">{s.url}</span>
              </a>
            </li>
          ))}
        </ul>
      </Section>
    </DashboardShell>
  );
}

/* ------------------------------------------------------------------ */
/* Partner accounts: restaurant / delivery / admin logins issued by    */
/* Suvai. Admins create accounts with a temporary password; the        */
/* partner must replace it at first sign-in.                           */
/* ------------------------------------------------------------------ */

type PartnerRole = 'RESTAURANT' | 'DELIVERY' | 'ADMIN';

const PARTNER_ROLES: { key: PartnerRole; label: string }[] = [
  { key: 'RESTAURANT', label: 'Restaurant' },
  { key: 'DELIVERY', label: 'Delivery' },
  { key: 'ADMIN', label: 'Admin' },
];

const partnerInputCls =
  'w-full rounded-card border border-suvai-border bg-suvai-surface px-3.5 py-2.5 text-base outline-none transition focus:border-suvai-gold sm:text-sm';
const partnerLabelCls = 'mb-1 block text-sm font-semibold';

function roleLabel(role: string): string {
  return PARTNER_ROLES.find((r) => r.key === role)?.label
    ?? role.charAt(0) + role.slice(1).toLowerCase();
}

function PartnerAccountsSection({ restaurants }: { restaurants: RestaurantView[] }) {
  const [accounts, setAccounts] = useState<PartnerAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Create form
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<PartnerRole>('RESTAURANT');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const [riderId, setRiderId] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');

  // Inline reset-password form (one account at a time)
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

  const upsert = useCallback((account: PartnerAccount) => {
    setAccounts((prev) => {
      const idx = prev.findIndex((a) => a.id === account.id);
      if (idx === -1) return [account, ...prev];
      const next = [...prev];
      next[idx] = account;
      return next;
    });
  }, []);

  async function createAccount() {
    setNotice(null);
    if (!name.trim()) { setNotice('Enter the partner’s name.'); return; }
    if (!username.trim()) { setNotice('Enter a username for the partner.'); return; }
    if (temporaryPassword.length < 8) {
      setNotice('The temporary password must be at least 8 characters long.');
      return;
    }
    if (role === 'RESTAURANT' && !restaurantId) {
      setNotice('Choose the restaurant this account belongs to.');
      return;
    }
    if (role === 'DELIVERY' && !riderId.trim()) {
      setNotice('Enter the rider ID this account belongs to.');
      return;
    }
    if (email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setNotice('Enter a valid email address, or leave it blank.');
      return;
    }
    setBusyKey('create');
    try {
      const rider = riderId.trim();
      const created = await api.post<PartnerAccount>('/api/v1/auth/admin/partners', {
        name: name.trim(),
        username: username.trim(),
        role,
        temporaryPassword,
        ...(role === 'RESTAURANT' ? { restaurantId: Number(restaurantId) } : {}),
        ...(role === 'DELIVERY' ? { riderId: rider } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(mobile.trim() ? { mobile: mobile.trim() } : {}),
      });
      upsert(created);
      setName(''); setUsername(''); setTemporaryPassword('');
      setRestaurantId(''); setRiderId(''); setEmail(''); setMobile('');
      setNotice(
        `Partner account created for ${created.name} (@${created.username}). `
        + 'Share the temporary password with them — they will set their own password at first sign-in.',
      );
    } catch (e) {
      setNotice(errText(e, 'The partner account could not be created. Please try again.'));
    } finally { setBusyKey(null); }
  }

  async function submitReset(account: PartnerAccount) {
    if (resetPassword.length < 8) {
      setNotice('The temporary password must be at least 8 characters long.');
      return;
    }
    setBusyKey(`reset-${account.id}`);
    setNotice(null);
    try {
      const updated = await api.post<PartnerAccount>(
        `/api/v1/auth/admin/partners/${account.id}/reset-password`,
        { temporaryPassword: resetPassword },
      );
      upsert(updated);
      setResetForId(null);
      setResetPassword('');
      setNotice(
        `Password reset for ${account.name} (@${account.username}). `
        + 'Share the new temporary password with them — they will set their own password at next sign-in.',
      );
    } catch (e) {
      setNotice(errText(e, 'The password could not be reset. Please try again.'));
    } finally { setBusyKey(null); }
  }

  async function setEnabled(account: PartnerAccount, enabled: boolean) {
    const verb = enabled ? 'Enable' : 'Disable';
    if (!window.confirm(
      `${verb} the partner account for ${account.name} (@${account.username})?`
      + (enabled ? '' : ' They will not be able to sign in until it is enabled again.'),
    )) return;
    setBusyKey(`enabled-${account.id}`);
    setNotice(null);
    try {
      const updated = await api.post<PartnerAccount>(
        `/api/v1/auth/admin/partners/${account.id}/${enabled ? 'enable' : 'disable'}`,
      );
      upsert(updated);
      setNotice(`${account.name} (@${account.username}) is now ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (e) {
      setNotice(errText(e, `The account could not be ${enabled ? 'enabled' : 'disabled'}. Please try again.`));
    } finally { setBusyKey(null); }
  }

  const linkedLabel = (account: PartnerAccount): string | null => {
    if (account.restaurantId != null) {
      const restaurant = restaurants.find((r) => r.id === account.restaurantId);
      return restaurant
        ? `${restaurant.name} · ${restaurant.area}`
        : `Restaurant #${account.restaurantId}`;
    }
    if (account.riderId != null && account.riderId !== '') return `Rider #${account.riderId}`;
    return null;
  };

  return (
    <Section
      id="admin-partners"
      title="Partner Accounts"
      action={<RefreshButton onClick={() => { void load(); }} busy={loading} />}
    >
      <p className="text-sm text-suvai-muted">
        Restaurant, delivery and admin logins issued by Suvai. Partners sign in
        with their username and must replace the temporary password at first sign-in.
      </p>

      <div className="mt-4"><Notice text={notice} /></div>

      {/* Create account */}
      <form
        className="mt-4 rounded-card border border-suvai-border bg-suvai-cream/60 p-4"
        onSubmit={(e) => e.preventDefault()}
      >
        <h3 className="font-display text-base font-extrabold">Create partner account</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={partnerLabelCls}>Name</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)}
              placeholder="Partner name" autoComplete="off" className={partnerInputCls} />
          </label>
          <label className="block">
            <span className={partnerLabelCls}>Username</span>
            <input type="text" value={username} onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. anjappar.kitchen" autoComplete="off" autoCapitalize="none"
              autoCorrect="off" className={partnerInputCls} />
          </label>
          <label className="block">
            <span className={partnerLabelCls}>Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value as PartnerRole)}
              className={partnerInputCls}>
              {PARTNER_ROLES.map((r) => (
                <option key={r.key} value={r.key}>{r.label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={partnerLabelCls}>Temporary password</span>
            <input type="password" value={temporaryPassword}
              onChange={(e) => setTemporaryPassword(e.target.value)}
              placeholder="At least 8 characters" autoComplete="new-password"
              className={partnerInputCls} />
          </label>
          {role === 'RESTAURANT' && (
            <label className="block sm:col-span-2">
              <span className={partnerLabelCls}>Restaurant</span>
              <select value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)}
                className={partnerInputCls}>
                <option value="">Choose a restaurant…</option>
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>{r.name} · {r.area}</option>
                ))}
              </select>
              {restaurants.length === 0 && (
                <span className="mt-1 block text-xs text-suvai-muted">
                  Restaurants are still loading from the catalog — refresh in a moment if none appear.
                </span>
              )}
            </label>
          )}
          {role === 'DELIVERY' && (
            <label className="block sm:col-span-2">
              <span className={partnerLabelCls}>Rider ID</span>
              <input type="text" value={riderId} onChange={(e) => setRiderId(e.target.value)}
                placeholder="Rider ID" autoComplete="off" className={partnerInputCls} />
            </label>
          )}
          <label className="block">
            <span className={partnerLabelCls}>Email (optional)</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="partner@example.com" autoComplete="off" className={partnerInputCls} />
          </label>
          <label className="block">
            <span className={partnerLabelCls}>Mobile (optional)</span>
            <input type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)}
              placeholder="Mobile number" autoComplete="off" className={partnerInputCls} />
          </label>
        </div>
        <div className="mt-4">
          <ActionButton busy={busyKey === 'create'} onClick={() => { void createAccount(); }}>
            Create account
          </ActionButton>
        </div>
      </form>

      {/* Account list */}
      {loading && accounts.length === 0 ? (
        <div className="mt-4"><LoadingRows label="Loading partner accounts" /></div>
      ) : error && accounts.length === 0 ? (
        <div className="mt-4">
          <EmptyState title="Partner accounts could not be loaded" body={error} />
        </div>
      ) : accounts.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="No partner accounts yet"
            body="Create the first restaurant, delivery or admin account with the form above."
          />
        </div>
      ) : (
        <>
          {error && <p role="alert" className="mt-4 text-sm font-semibold text-[#9C2B1B]">{error}</p>}
          <p className="mt-4 text-xs text-suvai-muted">
            {accounts.length} partner account{accounts.length === 1 ? '' : 's'}
          </p>
          <ul className="mt-3 grid gap-3 lg:grid-cols-2">
            {accounts.map((account) => {
              const linked = linkedLabel(account);
              return (
                <li key={account.id}
                  className="rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-display font-extrabold">{account.name}</p>
                      <p className="truncate text-sm text-suvai-muted">@{account.username}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      <span className="inline-flex items-center rounded-full bg-[#E7EEFB] px-2.5 py-1 text-[11px] font-extrabold text-[#274B8F]">
                        {roleLabel(account.role)}
                      </span>
                      <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                        account.enabled ? 'bg-[#E4F2E4] text-[#176B34]' : 'bg-[#F6E3E0] text-[#9C2B1B]'
                      }`}>
                        {account.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                      {account.mustChangePassword && (
                        <span className="inline-flex items-center rounded-full bg-[#FFF3E2] px-2.5 py-1 text-[11px] font-extrabold text-[#8A5A00]">
                          Password change pending
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-2 space-y-0.5 text-sm text-suvai-muted">
                    {linked && <p>Linked to <span className="font-semibold text-suvai-ink">{linked}</span></p>}
                    {(account.email || account.mobile) && (
                      <p>{[account.email, account.mobile].filter(Boolean).join(' · ')}</p>
                    )}
                    {account.mustChangePassword && account.tempPasswordExpiresAt && (
                      <p>Temporary password expires {timeLabel(account.tempPasswordExpiresAt)}</p>
                    )}
                    <p>
                      Created {timeLabel(account.createdAt)}
                      {account.lastLoginAt
                        ? ` · last sign-in ${timeLabel(account.lastLoginAt)}`
                        : ' · never signed in'}
                    </p>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <ActionButton
                      tone="ghost"
                      busy={busyKey === `reset-${account.id}`}
                      onClick={() => {
                        setResetForId(resetForId === account.id ? null : account.id);
                        setResetPassword('');
                      }}
                    >
                      Reset password
                    </ActionButton>
                    {account.enabled ? (
                      <ActionButton
                        tone="danger"
                        busy={busyKey === `enabled-${account.id}`}
                        onClick={() => { void setEnabled(account, false); }}
                      >
                        Disable
                      </ActionButton>
                    ) : (
                      <ActionButton
                        tone="ghost"
                        busy={busyKey === `enabled-${account.id}`}
                        onClick={() => { void setEnabled(account, true); }}
                      >
                        Enable
                      </ActionButton>
                    )}
                  </div>

                  {resetForId === account.id && (
                    <form
                      className="mt-3 rounded-card border border-suvai-border bg-suvai-surface p-3"
                      onSubmit={(e) => e.preventDefault()}
                    >
                      <label className="block">
                        <span className={partnerLabelCls}>
                          New temporary password for @{account.username}
                        </span>
                        <input type="password" value={resetPassword}
                          onChange={(e) => setResetPassword(e.target.value)}
                          placeholder="At least 8 characters" autoComplete="new-password"
                          className={partnerInputCls} />
                      </label>
                      <p className="mt-1.5 text-xs text-suvai-muted">
                        The partner will set their own password at next sign-in.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <ActionButton
                          busy={busyKey === `reset-${account.id}`}
                          onClick={() => { void submitReset(account); }}
                        >
                          Save temporary password
                        </ActionButton>
                        <ActionButton
                          tone="ghost"
                          onClick={() => { setResetForId(null); setResetPassword(''); }}
                        >
                          Cancel
                        </ActionButton>
                      </div>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Section>
  );
}
