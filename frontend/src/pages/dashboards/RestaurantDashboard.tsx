/**
 * Restaurant partner dashboard — kitchen / chef heritage theme.
 *
 * Everything is backend-linked to the restaurant this account is
 * linked to (no selector, nothing in localStorage):
 *   profile  GET/PUT /api/v1/catalog/partner/restaurant
 *   menu     GET/POST /api/v1/catalog/partner/dishes?search=&category=
 *            PUT/DELETE /api/v1/catalog/partner/dishes/{id}
 *   orders   GET /api/v1/orders/partner/restaurant/orders?search=&status=
 *            GET .../orders/{code} · POST .../orders/{code}/status
 * Guests / non-restaurant accounts get an honest sign-in state only.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type UserView } from '../../api/client';
import {
  statusLabel, type AreaView, type OrderView, type PartnerDish, type PartnerRestaurant,
} from '../../api/types';
import {
  ActionButton, BarList, ChartCard, DashboardShell, DonutChart, EmptyState,
  LoadingRows, Modal, Notice, OrderCard, RefreshButton, Section, StatCard,
  StatGrid, Toggle, TrendChart, dayBuckets, errText, inThisWeek, inputCls,
  isToday, labelCls, money, statusSlices, timeLabel, useNotice, useOrderDetail,
  type DashboardKind,
} from './shared';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'orders', label: 'Orders' },
  { id: 'menu', label: 'Menu' },
  { id: 'profile', label: 'Profile' },
];
const ORDER_STATUSES = ['PLACED', 'ACCEPTED', 'PREPARING', 'WAITING_PARTNER_ASSIGNMENT',
  'PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY', 'NEARBY', 'DELIVERED', 'CANCELLED'];
const MEAL_TAGS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACKS', 'DESSERTS', 'ALL_DAY'];
const DISH_PRESETS = ['meals', 'dosa', 'idli', 'biryani', 'biryani-handi', 'biryani-plate',
  'parotta', 'thali', 'curry', 'paneer', 'paneer-curry', 'chicken-65', 'fried-chicken',
  'prawn-curry', 'egg', 'grill', 'nonveg-platter', 'fried-rice', 'noodles', 'chaat',
  'poori', 'snacks', 'lemon-rice', 'filter-coffee', 'tea', 'cooler', 'falooda',
  'payasam', 'kesari', 'sweets', 'dessert'].map((n) => `/images/dishes/${n}.jpg`);
const RESTAURANT_PRESETS = ['/images/hero-sadhya.jpg', '/images/hero-biryani.jpg',
  '/images/dishes/meals.jpg', '/images/dishes/thali.jpg', '/images/dishes/dosa.jpg',
  '/images/dishes/biryani-handi.jpg'];

const mealTagsOf = (d: PartnerDish): string[] =>
  (Array.isArray(d.mealTags) ? d.mealTags : String(d.mealTags ?? '').split(','))
    .map((t) => t.trim().toUpperCase()).filter(Boolean);
const revenueOf = (list: OrderView[]) =>
  list.filter((o) => o.status !== 'CANCELLED').reduce((a, o) => a + o.itemSubtotal, 0);
const stars = (rating: number) => '★★★★★'.slice(0, Math.round(rating)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(rating));

interface DishForm {
  name: string; category: string; price: string; description: string;
  veg: boolean; bestseller: boolean; available: boolean;
  spiceLevel: string; mealTags: string[]; imageUrl: string;
}
const emptyDishForm = (): DishForm => ({
  name: '', category: '', price: '', description: '', veg: true,
  bestseller: false, available: true, spiceLevel: '', mealTags: ['ALL_DAY'],
  imageUrl: DISH_PRESETS[0],
});

export function RestaurantDashboard({ user, onBack, onSwitch, onLogin, onLogout }: {
  user: UserView | null;
  onBack: () => void;
  onSwitch: (k: DashboardKind) => void;
  onLogin: () => void;
  onLogout?: () => void;
}) {
  const roleOk = user?.role === 'RESTAURANT';
  const { notice, noticeKind, noticeSeq, show, showError, clear } = useNotice();
  const [tab, setTab] = useState('overview');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [restaurant, setRestaurant] = useState<PartnerRestaurant | null>(null);
  const [restError, setRestError] = useState<string | null>(null);
  const [areas, setAreas] = useState<AreaView[]>([]);
  const [dishes, setDishes] = useState<PartnerDish[]>([]);       // full menu (overview)
  const [menuDishes, setMenuDishes] = useState<PartnerDish[]>([]); // server-filtered
  const [dishSearch, setDishSearch] = useState('');
  const [dishCategory, setDishCategory] = useState('');
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderView[]>([]);          // all (overview/charts)
  const [filteredOrders, setFilteredOrders] = useState<OrderView[]>([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const [dishModal, setDishModal] = useState<{ dish: PartnerDish | null; form: DishForm } | null>(null);
  const [dishFormError, setDishFormError] = useState<string | null>(null);
  const { openDetail, detailModal } = useOrderDetail(
    '/api/v1/orders/partner/restaurant/orders', showError);

  const loadRestaurant = useCallback(async () => {
    try {
      setRestaurant(await api.getFresh<PartnerRestaurant>('/api/v1/catalog/partner/restaurant'));
      setRestError(null);
    } catch (e) {
      setRestError(errText(e, 'Could not load your linked restaurant.'));
    }
  }, []);
  const loadDishes = useCallback(async () => {
    try {
      setDishes(await api.getFresh<PartnerDish[]>('/api/v1/catalog/partner/dishes'));
    } catch { /* menu tab surfaces its own error */ }
  }, []);
  const loadMenu = useCallback(async (search: string, category: string) => {
    setMenuLoading(true);
    try {
      const q = new URLSearchParams();
      if (search.trim()) q.set('search', search.trim());
      if (category) q.set('category', category);
      setMenuDishes(await api.getFresh<PartnerDish[]>(
        `/api/v1/catalog/partner/dishes${q.toString() ? `?${q}` : ''}`));
      setMenuError(null);
    } catch (e) {
      setMenuError(errText(e, 'Could not load your menu.'));
    } finally { setMenuLoading(false); }
  }, []);
  const loadOrders = useCallback(async () => {
    try {
      setOrders(await api.getFresh<OrderView[]>('/api/v1/orders/partner/restaurant/orders'));
      setOrdersError(null);
    } catch (e) {
      setOrdersError(errText(e, 'Could not load your orders.'));
    }
  }, []);
  const loadFilteredOrders = useCallback(async (search: string, status: string) => {
    setOrdersLoading(true);
    try {
      const q = new URLSearchParams();
      if (search.trim()) q.set('search', search.trim());
      if (status) q.set('status', status);
      setFilteredOrders(await api.getFresh<OrderView[]>(
        `/api/v1/orders/partner/restaurant/orders${q.toString() ? `?${q}` : ''}`));
      setOrdersError(null);
    } catch (e) {
      setOrdersError(errText(e, 'Could not load your orders.'));
    } finally { setOrdersLoading(false); }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadRestaurant(), loadDishes(), loadOrders()]);
    setLoaded(true);
  }, [loadRestaurant, loadDishes, loadOrders]);

  useEffect(() => { if (roleOk) void refreshAll(); }, [roleOk, refreshAll]);
  useEffect(() => {
    if (!roleOk) return;
    api.get<AreaView[]>('/api/v1/catalog/areas').then(setAreas).catch(() => setAreas([]));
  }, [roleOk]);
  // Server-side menu search/filter (debounced).
  const menuTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!roleOk) return undefined;
    window.clearTimeout(menuTimer.current);
    menuTimer.current = window.setTimeout(() => void loadMenu(dishSearch, dishCategory), 320);
    return () => window.clearTimeout(menuTimer.current);
  }, [roleOk, dishSearch, dishCategory, loadMenu]);
  const orderTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!roleOk) return undefined;
    window.clearTimeout(orderTimer.current);
    orderTimer.current = window.setTimeout(
      () => void loadFilteredOrders(orderSearch, orderStatus), 320);
    return () => window.clearTimeout(orderTimer.current);
  }, [roleOk, orderSearch, orderStatus, loadFilteredOrders]);

  const mutate = useCallback(async (
    key: string, run: () => Promise<unknown>, done: string, after?: () => Promise<unknown>,
  ) => {
    setBusyKey(key);
    try {
      await run();
      show(done);
      await (after ? after() : refreshAll());
      return true;
    } catch (e) {
      showError(errText(e, 'That update could not be saved. Please refresh and try again.'));
      return false;
    } finally { setBusyKey(null); }
  }, [refreshAll, show, showError]);

  /* ---------------- orders ---------------- */
  const updateOrderStatus = useCallback((order: OrderView, toStatus: string, done: string) =>
    mutate(`order-${order.orderCode}`,
      () => api.post(`/api/v1/orders/partner/restaurant/orders/${encodeURIComponent(order.orderCode)}/status`, { toStatus }),
      done,
      async () => { await Promise.all([loadOrders(), loadFilteredOrders(orderSearch, orderStatus)]); }),
  [mutate, loadOrders, loadFilteredOrders, orderSearch, orderStatus]);

  const orderActions = (order: OrderView) => {
    const busy = busyKey === `order-${order.orderCode}`;
    switch (order.status) {
      case 'PLACED': return (
        <>
          <ActionButton busy={busy} onClick={() => void updateOrderStatus(order, 'ACCEPTED', `Order ${order.orderCode} accepted — fire the stove!`)}>
            Accept order
          </ActionButton>
          <ActionButton busy={busy} tone="danger" onClick={() => {
            if (window.confirm(`Reject order ${order.orderCode} from ${order.receiverName}? This cancels the order.`)) {
              void updateOrderStatus(order, 'CANCELLED', `Order ${order.orderCode} rejected.`);
            }
          }}>Reject</ActionButton>
        </>
      );
      case 'ACCEPTED': return (
        <ActionButton busy={busy} onClick={() => void updateOrderStatus(order, 'PREPARING', `Order ${order.orderCode} is on the stove.`)}>
          Start preparing
        </ActionButton>
      );
      case 'PREPARING': return (
        <ActionButton busy={busy} onClick={() => void updateOrderStatus(order, 'WAITING_PARTNER_ASSIGNMENT', `Order ${order.orderCode} is plated and ready for pickup.`)}>
          Ready for pickup
        </ActionButton>
      );
      case 'WAITING_PARTNER_ASSIGNMENT':
        return <span className="font-semibold text-[#9C2B1B]">Plated — waiting for a delivery partner</span>;
      case 'PARTNER_ASSIGNED':
        return <span className="font-semibold text-[#274B8F]">Partner assigned{order.deliveryPartner ? `: ${order.deliveryPartner.name}` : ''}</span>;
      default: return undefined;
    }
  };

  /* ---------------- menu CRUD ---------------- */
  const dishPayload = (form: DishForm, existing: PartnerDish | null) => ({
    name: form.name.trim(), category: form.category.trim(),
    price: Number(form.price) || 0,
    description: form.description.trim() || null,
    veg: form.veg, bestseller: form.bestseller, available: form.available,
    spiceLevel: form.spiceLevel || null,
    mealTags: (form.mealTags.length ? form.mealTags : ['ALL_DAY']).join(','),
    imageUrl: form.imageUrl.trim() || null,
    rating: existing?.rating ?? null,
  });
  const saveDish = async () => {
    if (!dishModal) return;
    const { dish, form } = dishModal;
    if (!form.name.trim() || !form.category.trim() || !(Number(form.price) > 0)) {
      setDishFormError('Dish name, category and a price above ₹0 are required.');
      return;
    }
    setDishFormError(null);
    setBusyKey('dish-modal');
    try {
      if (dish) await api.put(`/api/v1/catalog/partner/dishes/${dish.id}`, dishPayload(form, dish));
      else await api.post('/api/v1/catalog/partner/dishes', dishPayload(form, null));
      show(dish ? `${form.name.trim()} updated on your menu.` : `${form.name.trim()} added to your menu.`);
      setDishModal(null);
      await Promise.all([loadDishes(), loadMenu(dishSearch, dishCategory), loadRestaurant()]);
    } catch (e) {
      setDishFormError(errText(e, 'That dish could not be saved. Please try again.'));
    } finally { setBusyKey(null); }
  };
  const toggleAvailability = (dish: PartnerDish) => {
    const form: DishForm = {
      name: dish.name, category: dish.category, price: String(dish.price),
      description: dish.description ?? '', veg: dish.veg, bestseller: dish.bestseller,
      available: !dish.available, spiceLevel: (dish.spiceLevel ?? '').toUpperCase(),
      mealTags: mealTagsOf(dish), imageUrl: dish.imageUrl ?? '',
    };
    void mutate(`dish-toggle-${dish.id}`,
      () => api.put(`/api/v1/catalog/partner/dishes/${dish.id}`, dishPayload(form, dish)),
      `${dish.name} is now ${form.available ? 'available' : 'unavailable'} for customers.`,
      async () => { await Promise.all([loadDishes(), loadMenu(dishSearch, dishCategory)]); });
  };
  const deactivateDish = (dish: PartnerDish) => {
    if (!window.confirm(`Deactivate ${dish.name}? It will be hidden from customers.`)) return;
    void mutate(`dish-del-${dish.id}`,
      () => api.delete(`/api/v1/catalog/partner/dishes/${dish.id}`),
      `${dish.name} deactivated and hidden from customers.`,
      async () => { await Promise.all([loadDishes(), loadMenu(dishSearch, dishCategory), loadRestaurant()]); });
  };
  const openEditDish = (dish: PartnerDish) => {
    setDishFormError(null);
    setDishModal({
      dish,
      form: {
        name: dish.name, category: dish.category, price: String(dish.price),
        description: dish.description ?? '', veg: dish.veg, bestseller: dish.bestseller,
        available: dish.available, spiceLevel: (dish.spiceLevel ?? '').toUpperCase(),
        mealTags: mealTagsOf(dish), imageUrl: dish.imageUrl ?? '',
      },
    });
  };

  /* ---------------- derived ---------------- */
  const todayOrders = useMemo(() => orders.filter((o) => isToday(o.createdAt)), [orders]);
  const kitchenQueue = useMemo(
    () => orders.filter((o) => ['PLACED', 'ACCEPTED', 'PREPARING', 'WAITING_PARTNER_ASSIGNMENT'].includes(o.status))
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [orders]);
  const revenueTrend = useMemo(
    () => dayBuckets(orders.filter((o) => o.status !== 'CANCELLED'), 14,
      (o) => o.createdAt, (o) => o.itemSubtotal),
    [orders]);
  const topDishes = useMemo(() => {
    const agg = new Map<string, { qty: number; revenue: number }>();
    for (const o of orders) {
      if (o.status === 'CANCELLED') continue;
      for (const i of o.items) {
        const cur = agg.get(i.name) ?? { qty: 0, revenue: 0 };
        cur.qty += i.quantity; cur.revenue += i.lineTotal;
        agg.set(i.name, cur);
      }
    }
    return [...agg.entries()].map(([label, v]) => ({
      label, value: v.qty, sub: `${money(v.revenue)} revenue`,
    })).sort((a, b) => b.value - a.value).slice(0, 6);
  }, [orders]);
  const categories = useMemo(
    () => [...new Set(dishes.map((d) => d.category))].sort(), [dishes]);
  const groupedMenu = useMemo(() => {
    const groups = new Map<string, PartnerDish[]>();
    for (const d of menuDishes) {
      const list = groups.get(d.category) ?? [];
      list.push(d); groups.set(d.category, list);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [menuDishes]);
  const ratedDishes = dishes.filter((d) => d.rating != null);
  const avgDishRating = ratedDishes.length
    ? ratedDishes.reduce((a, d) => a + (d.rating ?? 0), 0) / ratedDishes.length : null;
  const topRated = [...ratedDishes].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 5);
  const earnings = {
    today: revenueOf(todayOrders),
    week: revenueOf(orders.filter((o) => inThisWeek(o.createdAt))),
    allTime: revenueOf(orders),
  };
  const pendingCount = orders.filter((o) => o.status === 'PLACED').length;
  const unavailableCount = dishes.filter((d) => !d.available).length;

  const shell = (children: React.ReactNode) => (
    <DashboardShell kind="restaurant" title={restaurant ? restaurant.name : 'Restaurant dashboard'}
      script="♨ from the kitchen pass"
      subtitle={restaurant
        ? `${restaurant.area} · ${restaurant.cuisines} · ${restaurant.openNow ? 'Open now' : 'Closed right now'} — work the pass, keep the menu fresh, watch the till.`
        : 'Work today’s orders, keep the menu current, and track earnings for your linked restaurant.'}
      user={user} requiredRole="RESTAURANT" onBack={onBack} onSwitch={onSwitch}
      onLogin={onLogin} onLogout={onLogout}
      sections={TABS} activeSection={tab} onSectionSelect={setTab}>
      {children}
    </DashboardShell>
  );

  if (!roleOk) {
    return shell(
      <Section title="Restaurant partner sign-in">
        <EmptyState title={user ? 'This is a restaurant partner dashboard' : 'Sign in with your restaurant account'}
          body={user
            ? `You are signed in as ${user.name} (${user.role.toLowerCase()} account). Kitchen orders, menu editing and earnings load only for the restaurant linked to a restaurant partner account.`
            : 'Kitchen orders, menu editing and earnings are tied to the restaurant linked to your partner account. Sign in to load them — nothing is shown from this device.'} />
        {!user && (
          <div className="mt-4 text-center">
            <ActionButton onClick={onLogin}>Login as restaurant partner</ActionButton>
          </div>
        )}
      </Section>,
    );
  }

  return shell(
    <>
      <Notice key={noticeSeq} text={notice} kind={noticeKind} onClose={clear}
        timeoutMs={noticeKind === 'error' ? 6000 : 3500} />
      {restError && !restaurant && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-[#E5B7AE] bg-[#FDF1EF] p-4 text-sm font-semibold text-[#9C2B1B] shadow-card">
          <p className="min-w-0 flex-1">{restError} Your account may not be linked to a restaurant yet — ask the admin to link it.</p>
          <RefreshButton onClick={() => void refreshAll()} />
        </div>
      )}
      {!loaded && !restaurant ? <LoadingRows label="Loading your kitchen" /> : null}

      {tab === 'overview' && (
        <>
          {restaurant && (
            <section className="overflow-hidden rounded-card border border-suvai-border bg-suvai-surface shadow-card">
              <div className="relative">
                <img src={restaurant.imageUrl} alt="" className="h-36 w-full object-cover sm:h-44" />
                <span className={`absolute left-4 top-4 rounded-full px-3 py-1 text-xs font-extrabold ${restaurant.openNow ? 'bg-[#124A2A] text-[#FFF3E2]' : 'bg-[#9C2B1B] text-white'}`}>
                  {restaurant.openNow ? '● Open now' : '● Closed'}
                </span>
                {restaurant.offerText && (
                  <span className="absolute bottom-4 left-4 rounded-full bg-[#B5441A] px-3 py-1 text-xs font-extrabold text-white">
                    {restaurant.offerText}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 p-4 sm:p-5">
                <div className="min-w-0 flex-1">
                  <p className="font-display text-2xl font-extrabold">{restaurant.name}</p>
                  <p className="text-sm text-suvai-muted">
                    {restaurant.area} · {restaurant.cuisines}
                    {restaurant.pureVeg ? ' · Pure veg' : ''} · {restaurant.deliveryTimeMin}–{restaurant.deliveryTimeMax} mins
                    {' '}· {money(restaurant.costForTwo)} for two · {restaurant.dishCount} dishes
                  </p>
                  <p className="mt-1 text-sm">
                    <span className="text-[#C48A1A]" aria-hidden>{stars(restaurant.rating)}</span>{' '}
                    <b>{restaurant.rating.toFixed(1)}</b>
                    <span className="text-suvai-muted"> ({restaurant.ratingCount.toLocaleString('en-IN')} ratings)</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">Accepting orders</span>
                  <Toggle checked={restaurant.openNow} label="Open now" busy={busyKey === 'open-now'}
                    onChange={(next) => void mutate('open-now',
                      () => api.put('/api/v1/catalog/partner/restaurant',
                        { ...restaurantPayload(restaurant), openNow: next }),
                      next ? `${restaurant.name} is open for orders.` : `${restaurant.name} is closed for orders.`,
                      loadRestaurant)} />
                </div>
              </div>
            </section>
          )}

          <StatGrid>
            <StatCard value={String(todayOrders.length)} label="Orders today"
              sub={`${pendingCount} awaiting acceptance`} bg="#B5441A" />
            <StatCard value={money(earnings.today)} label="Revenue today"
              sub="item subtotal, excl. cancelled" bg="#176B34" />
            <StatCard value={String(kitchenQueue.length)} label="On the pass"
              sub="placed → ready for pickup" bg="#8A5E12" />
            <StatCard value={String(dishes.length)} label="Menu items"
              sub={unavailableCount ? `${unavailableCount} unavailable` : 'all available'} bg="#124A2A" />
          </StatGrid>

          <Section title={`Kitchen queue (${kitchenQueue.length})`}
            action={<RefreshButton busy={ordersLoading} onClick={() => void refreshAll()} />}>
            {ordersError && orders.length === 0 ? (
              <EmptyState title="Orders could not be loaded" body={ordersError} />
            ) : kitchenQueue.length === 0 ? (
              <EmptyState title="The pass is clear ♨"
                body="No orders are waiting in the kitchen right now. New orders land here the moment customers place them." />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {kitchenQueue.slice(0, 6).map((order) => (
                  <div key={order.orderCode} className="suvai-kitchen-card rounded-card">
                    <OrderCard order={order} actions={orderActions(order)}
                      onOpen={() => void openDetail(order)}
                      footer={order.instructions
                        ? <p className="mt-3 text-sm text-suvai-muted">Kitchen note: {order.instructions}</p>
                        : undefined} />
                  </div>
                ))}
              </div>
            )}
            {kitchenQueue.length > 6 && (
              <div className="mt-4">
                <ActionButton tone="ghost" onClick={() => setTab('orders')}>
                  See all {kitchenQueue.length} in Orders →
                </ActionButton>
              </div>
            )}
          </Section>

          <div className="grid gap-5 xl:grid-cols-2">
            <ChartCard title="Revenue trend · last 14 days"
              sub="Item subtotal per day from your real orders, excluding cancelled">
              <TrendChart points={revenueTrend} color="#B5441A"
                emptyText="Once orders come in, daily revenue will draw itself here." />
            </ChartCard>
            <ChartCard title="Orders by status" sub="Every order visible to your restaurant account">
              <DonutChart slices={statusSlices(orders)} centerValue={String(orders.length)}
                centerLabel="orders" emptyText="Status split appears with your first orders." />
            </ChartCard>
            <ChartCard title="Top dishes" sub="By quantity sold across all orders, excluding cancelled">
              <BarList items={topDishes} format={(n) => `${n} sold`}
                emptyText="Your bestsellers will rank here once dishes sell." />
            </ChartCard>
            <ChartCard title="Ratings summary" sub="Restaurant rating and dish ratings from the catalog">
              {restaurant ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <p className="font-display text-4xl font-extrabold">{restaurant.rating.toFixed(1)}</p>
                    <div>
                      <p className="text-lg text-[#C48A1A]" aria-hidden>{stars(restaurant.rating)}</p>
                      <p className="text-sm text-suvai-muted">
                        {restaurant.ratingCount.toLocaleString('en-IN')} customer ratings
                      </p>
                    </div>
                    <div className="ml-auto text-right">
                      <p className="font-display text-2xl font-extrabold">
                        {avgDishRating != null ? avgDishRating.toFixed(1) : '—'}
                      </p>
                      <p className="text-xs text-suvai-muted">avg dish rating · {ratedDishes.length} rated dishes</p>
                    </div>
                  </div>
                  {topRated.length > 0 ? (
                    <BarList format={(n) => `★ ${n.toFixed(1)}`}
                      items={topRated.map((d) => ({
                        label: d.name, value: d.rating ?? 0, sub: d.category, color: '#C48A1A',
                      }))} />
                  ) : (
                    <p className="text-sm text-suvai-muted">No dish ratings yet on your menu.</p>
                  )}
                </div>
              ) : <EmptyState title="Restaurant not loaded" body="Ratings load with your linked restaurant profile." />}
            </ChartCard>
          </div>

          <Section title="Earnings">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {([['Today', earnings.today], ['This week (from Monday)', earnings.week],
                ['All time', earnings.allTime]] as const).map(([label, value]) => (
                <div key={label} className="rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
                  <p className="font-display text-2xl font-extrabold">{money(value)}</p>
                  <p className="text-sm font-semibold">{label}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-sm text-suvai-muted">
              Item subtotals (before delivery fee, taxes and discounts) from the {orders.length}{' '}
              order{orders.length === 1 ? '' : 's'} on your account, excluding cancelled orders.
            </p>
          </Section>
        </>
      )}

      {tab === 'orders' && (
        <Section title={`Orders (${filteredOrders.length})`}
          action={<RefreshButton busy={ordersLoading}
            onClick={() => void loadFilteredOrders(orderSearch, orderStatus)} />}>
          <div className="grid gap-3 sm:grid-cols-[1fr_240px]">
            <input type="search" value={orderSearch} aria-label="Search orders"
              onChange={(e) => setOrderSearch(e.target.value)}
              placeholder="Search order code, customer, dish…"
              className="w-full rounded-full border border-suvai-border bg-suvai-cream px-4 py-2.5 text-base outline-none transition focus:border-suvai-gold sm:text-sm" />
            <select aria-label="Filter by status" value={orderStatus}
              onChange={(e) => setOrderStatus(e.target.value)} className={inputCls}>
              <option value="">All statuses</option>
              {ORDER_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </select>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {['', 'PLACED', 'ACCEPTED', 'PREPARING', 'WAITING_PARTNER_ASSIGNMENT', 'DELIVERED', 'CANCELLED'].map((s) => (
              <button key={s || 'all'} onClick={() => setOrderStatus(s)}
                aria-pressed={orderStatus === s}
                className={`rounded-full px-3.5 py-1.5 font-display text-xs font-extrabold transition active:scale-95 ${
                  orderStatus === s ? 'bg-[#124A2A] text-[#FFF3E2]' : 'border border-suvai-border bg-suvai-cream/60'}`}>
                {s ? statusLabel(s) : 'All'}
                {s && ` (${orders.filter((o) => o.status === s).length})`}
              </button>
            ))}
          </div>
          {ordersLoading && filteredOrders.length === 0 ? (
            <div className="mt-4"><LoadingRows label="Loading orders" /></div>
          ) : ordersError && filteredOrders.length === 0 ? (
            <div className="mt-4"><EmptyState title="Orders could not be loaded" body={ordersError} /></div>
          ) : filteredOrders.length === 0 ? (
            <div className="mt-4">
              <EmptyState title="No orders match"
                body={orderSearch || orderStatus
                  ? 'Try clearing the search or status filter.'
                  : 'No orders yet for your restaurant. New orders appear here, newest first.'} />
            </div>
          ) : (
            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              {[...filteredOrders]
                .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                .map((order) => (
                  <div key={order.orderCode} className="suvai-kitchen-card rounded-card">
                    <OrderCard order={order} actions={orderActions(order)}
                      onOpen={() => void openDetail(order)}
                      footer={(
                        <div className="mt-3 space-y-1 text-sm text-suvai-muted">
                          <p>Deliver to: {order.address}</p>
                          {order.instructions && <p>Kitchen note: {order.instructions}</p>}
                          <p>{timeLabel(order.createdAt)}</p>
                        </div>
                      )} />
                  </div>
                ))}
            </div>
          )}
        </Section>
      )}

      {tab === 'menu' && (
        <Section title={`Menu${restaurant ? ` · ${restaurant.name}` : ''} (${menuDishes.length})`}
          action={(
            <span className="flex gap-2">
              <RefreshButton busy={menuLoading} onClick={() => void loadMenu(dishSearch, dishCategory)} />
              <ActionButton onClick={() => { setDishFormError(null); setDishModal({ dish: null, form: emptyDishForm() }); }}>
                + Add dish
              </ActionButton>
            </span>
          )}>
          <div className="grid gap-3 sm:grid-cols-[1fr_240px]">
            <input type="search" value={dishSearch} aria-label="Search dishes"
              onChange={(e) => setDishSearch(e.target.value)}
              placeholder="Search dish or description…"
              className="w-full rounded-full border border-suvai-border bg-suvai-cream px-4 py-2.5 text-base outline-none transition focus:border-suvai-gold sm:text-sm" />
            <select aria-label="Filter by category" value={dishCategory}
              onChange={(e) => setDishCategory(e.target.value)} className={inputCls}>
              <option value="">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {menuLoading && menuDishes.length === 0 ? (
            <div className="mt-4"><LoadingRows label="Loading menu" /></div>
          ) : menuError && menuDishes.length === 0 ? (
            <div className="mt-4"><EmptyState title="Menu could not be loaded" body={menuError} /></div>
          ) : menuDishes.length === 0 ? (
            <div className="mt-4">
              <EmptyState title={dishSearch || dishCategory ? 'No dishes match' : 'Your menu is empty'}
                body={dishSearch || dishCategory
                  ? 'Try another search or category.'
                  : 'Add your first dish with the + Add dish button — it goes live for customers straight away.'} />
            </div>
          ) : (
            <div className="mt-5 space-y-6">
              {groupedMenu.map(([category, list]) => (
                <div key={category}>
                  <h3 className="mb-2 font-display text-base font-extrabold">
                    {category} <span className="text-sm font-semibold text-suvai-muted">({list.length})</span>
                  </h3>
                  <ul className="grid gap-3 lg:grid-cols-2">
                    {list.map((dish) => (
                      <li key={dish.id}
                        className={`rounded-card border border-suvai-border bg-suvai-cream/60 p-4 ${dish.available ? '' : 'opacity-70'}`}>
                        <div className="flex gap-3">
                          {dish.imageUrl && (
                            <img src={dish.imageUrl} alt="" loading="lazy"
                              className="h-16 w-16 shrink-0 rounded-card object-cover" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="flex flex-wrap items-center gap-2 font-display font-extrabold">
                              <span aria-hidden className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${dish.veg ? 'bg-[#176B34]' : 'bg-[#9C2B1B]'}`} />
                              {dish.name}
                              {dish.bestseller && (
                                <span className="rounded-full bg-[#FFF3E2] px-2 py-0.5 text-[11px] font-extrabold text-[#8A5A00]">Bestseller</span>
                              )}
                              {!dish.available && (
                                <span className="rounded-full bg-[#F6E3E0] px-2 py-0.5 text-[11px] font-extrabold text-[#9C2B1B]">Unavailable</span>
                              )}
                            </p>
                            {dish.description && (
                              <p className="mt-0.5 line-clamp-2 text-sm text-suvai-muted">{dish.description}</p>
                            )}
                            <p className="mt-1 flex flex-wrap gap-x-3 text-xs font-semibold text-suvai-muted">
                              <span className="font-display text-sm font-extrabold text-suvai-ink">{money(dish.price)}</span>
                              <span>{dish.veg ? 'Veg' : 'Non-veg'}</span>
                              {dish.rating != null && <span>★ {dish.rating.toFixed(1)}</span>}
                              {dish.spiceLevel && <span>{dish.spiceLevel}</span>}
                              {mealTagsOf(dish).length > 0 && <span>{mealTagsOf(dish).join(' · ')}</span>}
                            </p>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold">Available</span>
                          <Toggle checked={dish.available} label={`${dish.name} availability`}
                            busy={busyKey === `dish-toggle-${dish.id}`}
                            onChange={() => toggleAvailability(dish)} />
                          <span className="flex-1" />
                          <ActionButton tone="ghost" onClick={() => openEditDish(dish)}>Edit</ActionButton>
                          {dish.available && (
                            <ActionButton tone="danger" busy={busyKey === `dish-del-${dish.id}`}
                              onClick={() => deactivateDish(dish)}>
                              Deactivate
                            </ActionButton>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Section>
      )}

      {tab === 'profile' && (
        restaurant
          ? <ProfileForm key={`${restaurant.id}-${restaurant.openNow}-${restaurant.name}`} restaurant={restaurant} areas={areas}
              user={user} busy={busyKey === 'profile'}
              onSave={(payload) => mutate('profile',
                () => api.put('/api/v1/catalog/partner/restaurant', payload),
                'Restaurant profile saved to the backend.', loadRestaurant)} />
          : (
            <Section title="Restaurant profile">
              {restError
                ? <EmptyState title="Profile could not be loaded" body={restError} />
                : <LoadingRows label="Loading restaurant profile" />}
            </Section>
          )
      )}

      {dishModal && (
        <Modal title={dishModal.dish ? `Edit ${dishModal.dish.name}` : 'Add a dish'}
          subtitle="Saved straight to your live menu on the backend"
          onClose={() => setDishModal(null)}>
          <DishFormFields form={dishModal.form} categories={categories}
            onChange={(form) => setDishModal({ ...dishModal, form })} />
          {dishFormError && (
            <p role="alert" className="mt-3 rounded-card border border-[#E5B7AE] bg-[#FDF1EF] px-4 py-3 text-sm font-semibold text-[#9C2B1B]">
              {dishFormError}
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <ActionButton busy={busyKey === 'dish-modal'} onClick={() => void saveDish()}>
              {dishModal.dish ? 'Save changes' : 'Add dish to menu'}
            </ActionButton>
            <ActionButton tone="ghost" onClick={() => setDishModal(null)}>Cancel</ActionButton>
          </div>
        </Modal>
      )}
      {detailModal}
    </>,
  );
}

function restaurantPayload(r: PartnerRestaurant) {
  return {
    name: r.name, areaId: r.areaId, cuisines: r.cuisines, imageUrl: r.imageUrl,
    rating: r.rating, ratingCount: r.ratingCount,
    deliveryTimeMin: r.deliveryTimeMin, deliveryTimeMax: r.deliveryTimeMax,
    costForTwo: r.costForTwo, distanceKm: r.distanceKm,
    offerText: r.offerText, offerPercent: r.offerPercent,
    pureVeg: r.pureVeg, openNow: r.openNow, active: r.active,
  };
}

function DishFormFields({ form, categories, onChange }: {
  form: DishForm; categories: string[]; onChange: (f: DishForm) => void;
}) {
  const set = (patch: Partial<DishForm>) => onChange({ ...form, ...patch });
  const toggleTag = (tag: string) => set({
    mealTags: form.mealTags.includes(tag)
      ? form.mealTags.filter((t) => t !== tag) : [...form.mealTags, tag],
  });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className={labelCls}>Dish name *</span>
        <input value={form.name} onChange={(e) => set({ name: e.target.value })}
          placeholder="Masala Dosa" className={inputCls} />
      </label>
      <label className="block">
        <span className={labelCls}>Category *</span>
        <input value={form.category} list="suvai-dish-categories"
          onChange={(e) => set({ category: e.target.value })}
          placeholder="Dosa, Biryani, Beverages…" className={inputCls} />
        <datalist id="suvai-dish-categories">
          {categories.map((c) => <option key={c} value={c} />)}
        </datalist>
      </label>
      <label className="block">
        <span className={labelCls}>Price (₹) *</span>
        <input type="number" min="1" step="1" value={form.price}
          onChange={(e) => set({ price: e.target.value })} placeholder="149" className={inputCls} />
      </label>
      <label className="block">
        <span className={labelCls}>Spice level</span>
        <select value={form.spiceLevel} onChange={(e) => set({ spiceLevel: e.target.value })} className={inputCls}>
          <option value="">Not classified</option>
          <option value="MILD">Mild</option>
          <option value="MEDIUM">Medium</option>
          <option value="HOT">Hot</option>
        </select>
      </label>
      <label className="block sm:col-span-2">
        <span className={labelCls}>Description</span>
        <textarea value={form.description} rows={3}
          onChange={(e) => set({ description: e.target.value })}
          placeholder="Crisp golden dosa, spiced potato masala, sambar and three chutneys…"
          className={inputCls} />
      </label>
      <div className="sm:col-span-2">
        <span className={labelCls}>Meal tags</span>
        <div className="flex flex-wrap gap-2">
          {MEAL_TAGS.map((tag) => (
            <button key={tag} type="button" aria-pressed={form.mealTags.includes(tag)}
              onClick={() => toggleTag(tag)}
              className={`rounded-full px-3.5 py-1.5 font-display text-xs font-extrabold transition active:scale-95 ${
                form.mealTags.includes(tag)
                  ? 'bg-[#124A2A] text-[#FFF3E2]' : 'border border-suvai-border bg-suvai-cream/60'}`}>
              {tag.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 sm:col-span-2">
        {([['veg', 'Vegetarian'], ['bestseller', 'Bestseller'], ['available', 'Available to customers']] as const)
          .map(([key, label]) => (
            <span key={key} className="flex items-center gap-2">
              <span className="text-sm font-semibold">{label}</span>
              <Toggle checked={form[key]} label={label} onChange={(v) => set({ [key]: v })} />
            </span>
          ))}
      </div>
      <div className="sm:col-span-2">
        <span className={labelCls}>Dish photo — pick a preset or paste your own URL</span>
        <div className="grid max-h-44 grid-cols-4 gap-2 overflow-y-auto pr-1 sm:grid-cols-6">
          {DISH_PRESETS.map((src) => (
            <button key={src} type="button" onClick={() => set({ imageUrl: src })}
              aria-pressed={form.imageUrl === src} aria-label={`Use photo ${src.split('/').pop()}`}
              className={`suvai-preset-img overflow-hidden rounded-card ${form.imageUrl === src ? 'ring-4 ring-[#C48A1A]' : 'ring-1 ring-suvai-border'}`}>
              <img src={src} alt="" loading="lazy" className="h-14 w-full object-cover" />
            </button>
          ))}
        </div>
        <input value={form.imageUrl} onChange={(e) => set({ imageUrl: e.target.value })}
          placeholder="/images/dishes/dosa.jpg or https://…" aria-label="Custom image URL"
          className={`${inputCls} mt-2`} />
        {form.imageUrl && (
          <img src={form.imageUrl} alt="Dish preview" className="mt-2 h-28 w-full rounded-card object-cover" />
        )}
      </div>
    </div>
  );
}

function ProfileForm({ restaurant, areas, user, busy, onSave }: {
  restaurant: PartnerRestaurant; areas: AreaView[]; user: UserView | null;
  busy: boolean; onSave: (payload: ReturnType<typeof restaurantPayload>) => Promise<boolean>;
}) {
  const [form, setForm] = useState(() => ({
    name: restaurant.name, areaId: String(restaurant.areaId), cuisines: restaurant.cuisines,
    imageUrl: restaurant.imageUrl, deliveryTimeMin: String(restaurant.deliveryTimeMin),
    deliveryTimeMax: String(restaurant.deliveryTimeMax), costForTwo: String(restaurant.costForTwo),
    offerText: restaurant.offerText ?? '', offerPercent: String(restaurant.offerPercent),
    pureVeg: restaurant.pureVeg, openNow: restaurant.openNow,
  }));
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const num = (v: string, fallback: number) => {
    const n = Number(v); return Number.isFinite(n) && v.trim() !== '' ? n : fallback;
  };
  const save = async () => {
    if (!form.name.trim() || !form.cuisines.trim()) {
      setError('Restaurant name and cuisines are required.');
      return;
    }
    if (num(form.deliveryTimeMax, 0) < num(form.deliveryTimeMin, 0)) {
      setError('Delivery time max must be at least the min.');
      return;
    }
    setError(null);
    await onSave({
      ...restaurantPayload(restaurant),
      name: form.name.trim(), areaId: num(form.areaId, restaurant.areaId),
      cuisines: form.cuisines.trim(), imageUrl: form.imageUrl.trim() || restaurant.imageUrl,
      deliveryTimeMin: num(form.deliveryTimeMin, restaurant.deliveryTimeMin),
      deliveryTimeMax: num(form.deliveryTimeMax, restaurant.deliveryTimeMax),
      costForTwo: num(form.costForTwo, restaurant.costForTwo),
      offerText: form.offerText.trim() || null,
      offerPercent: num(form.offerPercent, 0),
      pureVeg: form.pureVeg, openNow: form.openNow,
    });
  };
  return (
    <div className="space-y-5">
      <Section title="Restaurant profile">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={labelCls}>Restaurant name *</span>
            <input value={form.name} onChange={(e) => set({ name: e.target.value })} className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Area</span>
            <select value={form.areaId} onChange={(e) => set({ areaId: e.target.value })} className={inputCls}>
              {areas.length === 0 && <option value={form.areaId}>{restaurant.area}</option>}
              {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label className="block sm:col-span-2">
            <span className={labelCls}>Cuisines *</span>
            <input value={form.cuisines} onChange={(e) => set({ cuisines: e.target.value })}
              placeholder="South Indian, Dosa, Filter Coffee" className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Delivery time min (mins)</span>
            <input type="number" min="1" value={form.deliveryTimeMin}
              onChange={(e) => set({ deliveryTimeMin: e.target.value })} className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Delivery time max (mins)</span>
            <input type="number" min="1" value={form.deliveryTimeMax}
              onChange={(e) => set({ deliveryTimeMax: e.target.value })} className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Cost for two (₹)</span>
            <input type="number" min="0" value={form.costForTwo}
              onChange={(e) => set({ costForTwo: e.target.value })} className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Offer percent</span>
            <input type="number" min="0" max="100" value={form.offerPercent}
              onChange={(e) => set({ offerPercent: e.target.value })} className={inputCls} />
          </label>
          <label className="block sm:col-span-2">
            <span className={labelCls}>Offer text</span>
            <input value={form.offerText} onChange={(e) => set({ offerText: e.target.value })}
              placeholder="40% OFF up to ₹80" className={inputCls} />
          </label>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 sm:col-span-2">
            <span className="flex items-center gap-2">
              <span className="text-sm font-semibold">Pure veg</span>
              <Toggle checked={form.pureVeg} label="Pure veg" onChange={(v) => set({ pureVeg: v })} />
            </span>
            <span className="flex items-center gap-2">
              <span className="text-sm font-semibold">Open now (accepting orders)</span>
              <Toggle checked={form.openNow} label="Open now" onChange={(v) => set({ openNow: v })} />
            </span>
          </div>
          <div className="sm:col-span-2">
            <span className={labelCls}>Cover photo — pick a preset or paste your own URL</span>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {RESTAURANT_PRESETS.map((src) => (
                <button key={src} type="button" onClick={() => set({ imageUrl: src })}
                  aria-pressed={form.imageUrl === src} aria-label={`Use cover ${src.split('/').pop()}`}
                  className={`suvai-preset-img overflow-hidden rounded-card ${form.imageUrl === src ? 'ring-4 ring-[#C48A1A]' : 'ring-1 ring-suvai-border'}`}>
                  <img src={src} alt="" loading="lazy" className="h-14 w-full object-cover" />
                </button>
              ))}
            </div>
            <input value={form.imageUrl} onChange={(e) => set({ imageUrl: e.target.value })}
              aria-label="Custom cover image URL" className={`${inputCls} mt-2`} />
            {form.imageUrl && (
              <img src={form.imageUrl} alt="Cover preview" className="mt-2 h-32 w-full rounded-card object-cover" />
            )}
          </div>
        </div>
        {error && (
          <p role="alert" className="mt-3 rounded-card border border-[#E5B7AE] bg-[#FDF1EF] px-4 py-3 text-sm font-semibold text-[#9C2B1B]">
            {error}
          </p>
        )}
        <div className="mt-5">
          <ActionButton busy={busy} onClick={() => void save()}>Save profile</ActionButton>
        </div>
      </Section>
      <Section title="Partner account">
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <p><span className="text-suvai-muted">Signed in as</span><br />
            <b>{user?.name}</b>{user?.username ? ` · @${user.username}` : ''}</p>
          <p><span className="text-suvai-muted">Linked restaurant</span><br />
            <b>{restaurant.name}</b> · #{restaurant.id} · {restaurant.area}</p>
          <p><span className="text-suvai-muted">Rating</span><br />
            <b>★ {restaurant.rating.toFixed(1)}</b> ({restaurant.ratingCount.toLocaleString('en-IN')} ratings)</p>
          <p><span className="text-suvai-muted">Status</span><br />
            <b>{restaurant.active ? 'Active' : 'Inactive'}</b> · {restaurant.openNow ? 'Open now' : 'Closed'} · {restaurant.dishCount} dishes</p>
        </div>
      </Section>
    </div>
  );
}
