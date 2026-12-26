import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type UserView } from '../../api/client';
import type { DishView, MenuView, OrderView } from '../../api/types';
import {
  ActionButton, DashboardShell, EmptyState, LoadingRows, Notice, OrderCard,
  RefreshButton, Section, StatCard, StatGrid, errText, isToday, money,
  useCatalog, useOrders, type DashboardKind,
} from './shared';

const RESTAURANT_KEY = 'suvai.partnerRestaurantId';
const AVAILABILITY_KEY = 'suvai.dishAvailability';

type Availability = Record<string, boolean>;

function readStoredRestaurantId(): number | null {
  try {
    const raw = localStorage.getItem(RESTAURANT_KEY);
    const id = raw ? Number(raw) : NaN;
    return Number.isFinite(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function readAvailability(): Availability {
  try {
    const raw = localStorage.getItem(AVAILABILITY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(([, v]) => typeof v === 'boolean'),
    ) as Availability;
  } catch {
    return {};
  }
}

/** Monday 00:00 of the current week, local time. */
function startOfWeek(): Date {
  const now = new Date();
  const day = now.getDay(); // 0 = Sunday
  const sinceMonday = (day + 6) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday);
}

const sumSubtotal = (list: OrderView[]) =>
  list.filter((o) => o.status !== 'CANCELLED').reduce((acc, o) => acc + o.itemSubtotal, 0);

export function RestaurantDashboard({ user, onBack, onSwitch, onLogin, onLogout }: {
  user: UserView | null;
  onBack: () => void;
  onSwitch: (k: DashboardKind) => void;
  onLogin: () => void;
  onLogout?: () => void;
}) {
  const catalog = useCatalog();
  const ordersState = useOrders(!!user);
  const { orders, busyCode, notice } = ordersState;

  // Partner accounts linked to a restaurant are locked to it; the
  // selector below is only for accounts without a link (e.g. admin).
  const lockedRestaurantId = user?.restaurantId ?? null;
  const [selectedId, setSelectedId] = useState<number | null>(
    () => lockedRestaurantId ?? readStoredRestaurantId(),
  );
  const [restaurantQuery, setRestaurantQuery] = useState('');
  const [menu, setMenu] = useState<MenuView | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [menuNonce, setMenuNonce] = useState(0);
  const [dishQuery, setDishQuery] = useState('');
  const [availability, setAvailability] = useState<Availability>(readAvailability);

  // Default to the first catalog restaurant when nothing valid is stored.
  // A linked partner account always stays on its own restaurant, even
  // if that restaurant is not in the loaded catalog page.
  useEffect(() => {
    if (lockedRestaurantId != null) {
      if (selectedId !== lockedRestaurantId) setSelectedId(lockedRestaurantId);
      return;
    }
    if (catalog.restaurants.length === 0) return;
    if (selectedId == null || !catalog.restaurants.some((r) => r.id === selectedId)) {
      setSelectedId(catalog.restaurants[0].id);
    }
  }, [catalog.restaurants, selectedId, lockedRestaurantId]);

  useEffect(() => {
    if (selectedId == null || lockedRestaurantId != null) return;
    try { localStorage.setItem(RESTAURANT_KEY, String(selectedId)); } catch { /* storage unavailable */ }
  }, [selectedId, lockedRestaurantId]);

  const selected = useMemo(
    () => catalog.restaurants.find((r) => r.id === selectedId) ?? null,
    [catalog.restaurants, selectedId],
  );

  const filteredRestaurants = useMemo(() => {
    const q = restaurantQuery.trim().toLowerCase();
    if (!q) return catalog.restaurants;
    return catalog.restaurants.filter((r) =>
      `${r.name} ${r.area} ${r.cuisines}`.toLowerCase().includes(q));
  }, [catalog.restaurants, restaurantQuery]);

  // Menu for the selected restaurant.
  useEffect(() => {
    if (selectedId == null) { setMenu(null); setMenuLoading(false); return; }
    let cancelled = false;
    setMenuLoading(true);
    setMenuError(null);
    api.get<MenuView>(`/api/v1/catalog/restaurants/${selectedId}/menu`)
      .then((data) => { if (!cancelled) setMenu(data); })
      .catch((e: unknown) => {
        if (!cancelled) {
          setMenu(null);
          setMenuError(errText(e, 'Could not load this menu. Please try again.'));
        }
      })
      .finally(() => { if (!cancelled) setMenuLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, menuNonce]);

  const toggleDish = useCallback((dish: DishView) => {
    setAvailability((prev) => {
      const key = String(dish.id);
      const next = { ...prev, [key]: prev[key] === false };
      try { localStorage.setItem(AVAILABILITY_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }, []);

  const dishes = useMemo(() => menu?.dishes ?? [], [menu]);
  const unavailableCount = useMemo(
    () => dishes.filter((d) => availability[String(d.id)] === false).length,
    [dishes, availability],
  );

  const groupedDishes = useMemo(() => {
    const q = dishQuery.trim().toLowerCase();
    const visible = q
      ? dishes.filter((d) =>
          `${d.name} ${d.category} ${d.description ?? ''}`.toLowerCase().includes(q))
      : dishes;
    const order = menu?.categories ?? [];
    const groups = new Map<string, DishView[]>();
    for (const dish of visible) {
      const list = groups.get(dish.category) ?? [];
      list.push(dish);
      groups.set(dish.category, list);
    }
    return [...groups.entries()].sort(([a], [b]) => {
      const ia = order.indexOf(a); const ib = order.indexOf(b);
      return (ia === -1 ? order.length : ia) - (ib === -1 ? order.length : ib);
    });
  }, [dishes, dishQuery, menu]);

  // Orders for the selected restaurant when the account has any for it;
  // otherwise every order visible to the account, with a note saying so.
  const forSelected = useMemo(
    () => (selectedId == null ? [] : orders.filter((o) => o.restaurantId === selectedId)),
    [orders, selectedId],
  );
  const showingAll = forSelected.length === 0 && orders.length > 0;
  const visibleOrders = useMemo(() => {
    const base = forSelected.length > 0 ? forSelected : orders;
    return [...base].sort((a, b) => {
      const todayDiff = Number(isToday(b.createdAt)) - Number(isToday(a.createdAt));
      if (todayDiff !== 0) return todayDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [forSelected, orders]);

  const todayOrders = useMemo(
    () => visibleOrders.filter((o) => isToday(o.createdAt)),
    [visibleOrders],
  );
  const pendingCount = visibleOrders.filter((o) => o.status === 'PLACED').length;
  const revenueToday = sumSubtotal(todayOrders);

  const earnings = useMemo(() => {
    const weekStart = startOfWeek().getTime();
    return {
      today: revenueToday,
      week: sumSubtotal(visibleOrders.filter((o) => new Date(o.createdAt).getTime() >= weekStart)),
      allTime: sumSubtotal(visibleOrders),
    };
  }, [visibleOrders, revenueToday]);

  const reject = useCallback((order: OrderView) => {
    if (!window.confirm(`Reject order ${order.orderCode} from ${order.receiverName}? This cancels the order.`)) return;
    void ordersState.cancel(order, `Order ${order.orderCode} rejected.`);
  }, [ordersState]);

  const orderActions = (order: OrderView) => {
    const busy = busyCode === order.orderCode;
    switch (order.status) {
      case 'PLACED':
        return (
          <>
            <ActionButton busy={busy}
              onClick={() => void ordersState.advance(order, 'ACCEPTED', `Order ${order.orderCode} accepted.`)}>
              Accept
            </ActionButton>
            <ActionButton busy={busy} tone="danger" onClick={() => reject(order)}>
              Reject
            </ActionButton>
          </>
        );
      case 'ACCEPTED':
        return (
          <ActionButton busy={busy}
            onClick={() => void ordersState.advance(order, 'PREPARING', `Order ${order.orderCode} is being prepared.`)}>
            Start preparing
          </ActionButton>
        );
      case 'PREPARING':
        return (
          <ActionButton busy={busy}
            onClick={() => void ordersState.advance(order,
              order.deliveryPartner ? 'PARTNER_ASSIGNED' : 'WAITING_PARTNER_ASSIGNMENT',
              order.deliveryPartner
                ? `Order ${order.orderCode} is ready and partner assigned.`
                : `Order ${order.orderCode} is ready — waiting for partner assignment.`)}>
            Ready for pickup
          </ActionButton>
        );
      case 'WAITING_PARTNER_ASSIGNMENT':
        return <span className="font-semibold text-[#9C2B1B]">Waiting for partner assignment</span>;
      default:
        return undefined;
    }
  };

  return (
    <DashboardShell
      kind="restaurant"
      title="Restaurant dashboard"
      script="from the kitchen pass"
      subtitle="Work today's orders, keep the menu current, and track earnings for your restaurant."
      user={user}
      requiredRole="RESTAURANT"
      onBack={onBack}
      onSwitch={onSwitch}
      onLogin={onLogin}
      onLogout={onLogout}
    >
      <Section
        title="Your restaurant"
        action={<RefreshButton busy={catalog.loading} onClick={() => void catalog.refresh()} />}
      >
        {lockedRestaurantId != null ? (
          <div className="space-y-3">
            <p className="rounded-card border border-suvai-border bg-suvai-cream/60 px-4 py-3 text-sm text-suvai-muted" role="note">
              This account is linked to{' '}
              <b className="text-suvai-ink">
                {selected ? `${selected.name} · ${selected.area}` : `restaurant #${lockedRestaurantId}`}
              </b>
              , so the dashboard is set to your restaurant.
            </p>
            {selected && (
              <p className="text-sm text-suvai-muted">
                <b className="text-suvai-ink">{selected.name}</b> · {selected.area} · {selected.cuisines}
                {' '}· ★ {selected.rating.toFixed(1)} ({selected.ratingCount.toLocaleString('en-IN')})
                {' '}· {selected.openNow ? 'Open now' : 'Closed right now'} · {selected.deliveryTime}
              </p>
            )}
          </div>
        ) : catalog.loading && catalog.restaurants.length === 0 ? (
          <LoadingRows label="Loading restaurants" />
        ) : catalog.error && catalog.restaurants.length === 0 ? (
          <EmptyState title="Restaurants could not be loaded" body={catalog.error} />
        ) : catalog.restaurants.length === 0 ? (
          <EmptyState title="No restaurants yet" body="No restaurants are listed in the catalog right now. Refresh in a little while." />
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold">Search restaurants</span>
                <input
                  type="search"
                  value={restaurantQuery}
                  onChange={(e) => setRestaurantQuery(e.target.value)}
                  placeholder="Name, area or cuisine"
                  className="w-full rounded-card border border-suvai-border bg-suvai-cream/60 px-3.5 py-2.5 text-sm outline-none focus:border-suvai-gold"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold">Restaurant</span>
                <select
                  value={selectedId ?? ''}
                  onChange={(e) => setSelectedId(Number(e.target.value))}
                  className="w-full rounded-card border border-suvai-border bg-suvai-cream/60 px-3.5 py-2.5 text-sm outline-none focus:border-suvai-gold"
                >
                  {selected && !filteredRestaurants.some((r) => r.id === selected.id) && (
                    <option value={selected.id}>{selected.name} · {selected.area}</option>
                  )}
                  {filteredRestaurants.map((r) => (
                    <option key={r.id} value={r.id}>{r.name} · {r.area}</option>
                  ))}
                </select>
              </label>
            </div>
            {restaurantQuery.trim() && filteredRestaurants.length === 0 && (
              <p className="text-sm text-suvai-muted">
                No restaurants match “{restaurantQuery.trim()}”. Clear the search to see all {catalog.restaurants.length}.
              </p>
            )}
            {selected && (
              <p className="text-sm text-suvai-muted">
                <b className="text-suvai-ink">{selected.name}</b> · {selected.area} · {selected.cuisines}
                {' '}· ★ {selected.rating.toFixed(1)} ({selected.ratingCount.toLocaleString('en-IN')})
                {' '}· {selected.openNow ? 'Open now' : 'Closed right now'} · {selected.deliveryTime}
              </p>
            )}
          </div>
        )}
      </Section>

      <StatGrid>
        <StatCard value={String(todayOrders.length)} label="Orders today"
          sub={selected ? `for ${selected.name}` : 'visible to your account'} bg="#B5441A" />
        <StatCard value={money(revenueToday)} label="Revenue today"
          sub="item subtotal, excl. cancelled" bg="#176B34" />
        <StatCard value={String(pendingCount)} label="Pending"
          sub="placed, awaiting acceptance" bg="#8A5E12" />
        <StatCard value={String(dishes.length)} label="Menu items"
          sub={unavailableCount > 0 ? `${unavailableCount} marked unavailable` : 'all available'} bg="#124A2A" />
      </StatGrid>

      <Notice text={notice} />

      <Section
        title="Orders"
        action={<RefreshButton busy={ordersState.loading} onClick={() => void ordersState.refresh()} />}
      >
        {!user ? (
          <EmptyState
            title="Sign in to see orders"
            body="Orders and kitchen actions load from your restaurant account once you sign in."
          />
        ) : ordersState.loading && orders.length === 0 ? (
          <LoadingRows label="Loading orders" />
        ) : ordersState.error && orders.length === 0 ? (
          <EmptyState title="Orders could not be loaded" body={ordersState.error} />
        ) : visibleOrders.length === 0 ? (
          <EmptyState
            title="No orders yet"
            body={selected
              ? `No orders visible to your account for ${selected.name} yet. New orders will appear here, today's first.`
              : 'No orders are visible to your account yet. New orders will appear here, today’s first.'}
          />
        ) : (
          <div className="space-y-3">
            {showingAll && (
              <p className="rounded-card border border-suvai-border bg-suvai-cream/60 px-4 py-3 text-sm text-suvai-muted" role="note">
                No orders visible to your account for {selected?.name ?? 'the selected restaurant'} yet,
                so all {orders.length} order{orders.length === 1 ? '' : 's'} visible to your account
                {orders.length === 1 ? ' is' : ' are'} shown below, today’s first.
              </p>
            )}
            <div className="grid gap-3 lg:grid-cols-2">
              {visibleOrders.map((order) => (
                <OrderCard
                  key={order.orderCode}
                  order={order}
                  actions={orderActions(order)}
                  footer={(
                    <div className="mt-3 space-y-1 text-sm text-suvai-muted">
                      <p>Deliver to: {order.address}</p>
                      {order.instructions && <p>Kitchen note: {order.instructions}</p>}
                    </div>
                  )}
                />
              ))}
            </div>
          </div>
        )}
      </Section>

      <Section title="Earnings">
        {!user ? (
          <EmptyState
            title="Sign in to see earnings"
            body="Earnings are summed from the orders visible to your account once you sign in."
          />
        ) : visibleOrders.length === 0 ? (
          <EmptyState
            title="No earnings yet"
            body="Once orders are visible to your account, their item subtotals will be summed here."
          />
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {([
                ['Today', earnings.today],
                ['This week', earnings.week],
                ['All time', earnings.allTime],
              ] as const).map(([label, value]) => (
                <div key={label} className="rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
                  <p className="font-display text-2xl font-extrabold">{money(value)}</p>
                  <p className="text-sm font-semibold">{label}</p>
                </div>
              ))}
            </div>
            <p className="text-sm text-suvai-muted">
              Item subtotals (before delivery fee, taxes and discounts) from the{' '}
              {visibleOrders.length} order{visibleOrders.length === 1 ? '' : 's'} visible to your account
              {showingAll ? '' : selected ? ` for ${selected.name}` : ''}, excluding cancelled orders.
              This week runs from Monday.
            </p>
          </div>
        )}
      </Section>

      <Section
        title={selected ? `Menu · ${selected.name}` : 'Menu'}
        action={(
          <RefreshButton busy={menuLoading} onClick={() => setMenuNonce((n) => n + 1)} />
        )}
      >
        {selectedId == null ? (
          <EmptyState title="Pick a restaurant" body="Choose a restaurant above to load its menu." />
        ) : menuLoading && !menu ? (
          <LoadingRows label="Loading menu" />
        ) : menuError ? (
          <EmptyState title="Menu could not be loaded" body={menuError} />
        ) : dishes.length === 0 ? (
          <EmptyState
            title="No dishes on this menu"
            body={`${selected?.name ?? 'This restaurant'} has no dishes listed in the catalog right now.`}
          />
        ) : (
          <div className="space-y-4">
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">Search dishes</span>
              <input
                type="search"
                value={dishQuery}
                onChange={(e) => setDishQuery(e.target.value)}
                placeholder="Dish or category"
                className="w-full rounded-card border border-suvai-border bg-suvai-cream/60 px-3.5 py-2.5 text-sm outline-none focus:border-suvai-gold sm:max-w-sm"
              />
            </label>
            <p className="text-sm text-suvai-muted" role="note">
              Availability is saved on this device until the menu API supports partner updates.
            </p>
            {groupedDishes.length === 0 ? (
              <EmptyState
                title="No dishes match your search"
                body={`Nothing on this menu matches “${dishQuery.trim()}”. Try a shorter search.`}
              />
            ) : groupedDishes.map(([category, list]) => (
              <div key={category}>
                <h3 className="mb-2 font-display text-base font-extrabold">
                  {category} <span className="text-sm font-semibold text-suvai-muted">({list.length})</span>
                </h3>
                <ul className="divide-y divide-suvai-border rounded-card border border-suvai-border">
                  {list.map((dish) => {
                    const available = availability[String(dish.id)] !== false;
                    return (
                      <li key={dish.id}
                        className={`flex flex-wrap items-center gap-3 px-4 py-3 ${available ? '' : 'opacity-60'}`}>
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-2 font-semibold">
                            <span aria-hidden
                              className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${dish.veg ? 'bg-[#176B34]' : 'bg-[#9C2B1B]'}`} />
                            <span className="min-w-0">{dish.name}</span>
                            <span className="text-xs font-bold text-suvai-muted">{dish.veg ? 'Veg' : 'Non-veg'}</span>
                            {dish.bestseller && (
                              <span className="rounded-full bg-[#FFF3E2] px-2 py-0.5 text-[11px] font-extrabold text-[#8A5A00]">
                                Bestseller
                              </span>
                            )}
                          </p>
                          {dish.description && (
                            <p className="mt-0.5 line-clamp-2 text-sm text-suvai-muted">{dish.description}</p>
                          )}
                        </div>
                        <span className="shrink-0 font-display font-extrabold">{money(dish.price)}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={available}
                          aria-label={`${dish.name} availability`}
                          onClick={() => toggleDish(dish)}
                          className="flex shrink-0 items-center gap-2 rounded-full border border-suvai-border bg-suvai-cream/60 py-1.5 pl-3 pr-1.5 text-sm font-bold transition active:scale-95"
                        >
                          {available ? 'Available' : 'Unavailable'}
                          <span aria-hidden
                            className={`relative h-6 w-11 rounded-full transition ${available ? 'bg-[#176B34]' : 'bg-suvai-border'}`}>
                            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${available ? 'left-[22px]' : 'left-0.5'}`} />
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Section>
    </DashboardShell>
  );
}
