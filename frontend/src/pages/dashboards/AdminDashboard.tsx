/**
 * Admin dashboard: catalog overview, order oversight and service
 * health for the Suvai platform. Catalog figures come from the public
 * catalog API; order figures cover the orders visible to the signed-in
 * account (GET /api/v1/orders). There is no user-directory endpoint in
 * the current API, so that section says so plainly instead of showing
 * invented data.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, apiUrl, API_BASE, type UserView } from '../../api/client';
import { ACTIVE_STATUSES, type DishCardView, type PageResponse } from '../../api/types';
import {
  DashboardShell, StatGrid, StatCard, Section, EmptyState, LoadingRows,
  OrderCard, Notice, RefreshButton, useOrders, useCatalog,
  money, isToday, errText, type DashboardKind,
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

export function AdminDashboard({ user, onBack, onSwitch, onLogin, onOpenRestaurant }: {
  user: UserView | null;
  onBack: () => void;
  onSwitch: (k: DashboardKind) => void;
  onLogin: () => void;
  onOpenRestaurant: (id: number) => void;
}) {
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
    >
      <Notice text={ordersState.notice} />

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

      <Section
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
              {visibleRestaurants.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onOpenRestaurant(r.id)}
                  className="overflow-hidden rounded-card border border-suvai-border bg-suvai-cream/60 text-left transition active:scale-[0.99]"
                >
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
                </button>
              ))}
            </div>
          </>
        )}
      </Section>

      <Section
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

      <Section title="Users">
        <EmptyState
          title="User directory is not exposed by the current API"
          body="There is no endpoint yet for listing customer, restaurant or delivery accounts, so no user figures are shown here. This section will light up once that API exists."
        />
      </Section>

      <Section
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
