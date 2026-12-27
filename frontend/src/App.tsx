import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthScreen } from './pages/AuthScreen';
import { PartnerLoginScreen } from './pages/PartnerLoginScreen';
import { HomeScreen } from './pages/HomeScreen';
import { MenuScreen } from './pages/MenuScreen';
import { CheckoutScreen } from './pages/CheckoutScreen';
import { OrdersScreen } from './pages/OrdersScreen';
import { FavouritesScreen } from './pages/FavouritesScreen';
import { TrackingScreen } from './pages/TrackingScreen';
import { ProfileScreen, type ProfileSection } from './pages/ProfileScreen';
import { BottomNav, type NavTab } from './components/BottomNav';
import { CartScreen, type CartPageItem } from './pages/CartScreen';
import { AppHeader } from './components/AppHeader';
import { AiTasteAssistant } from './components/AiTasteAssistant';
import { GroupOrderScreen } from './pages/GroupOrderScreen';
import { AdminDashboard } from './pages/dashboards/AdminDashboard';
import { RestaurantDashboard } from './pages/dashboards/RestaurantDashboard';
import { DeliveryDashboard } from './pages/dashboards/DeliveryDashboard';
import { dashboardKindForRole, type DashboardKind } from './pages/dashboards/shared';
import { WelcomeSplash } from './components/WelcomeSplash';
import { OrderPlacedCelebration } from './components/OrderPlacedCelebration';
import { useAutoDismiss } from './hooks/useAutoDismiss';
import { api, ApiClientError, clearSession, currentUser, prefetch, saveSelectedAddressId, selectedAddressIdFor, type UserView } from './api/client';
import { localBill, type AddressView, type AreaView, type CartView, type DishView, type LocalCartItem, type OrderView, type RestaurantView } from './api/types';

type View = { kind: 'auth' } | { kind: 'partner' } | { kind: 'home' } | { kind: 'menu'; restaurantId: number }
  | { kind: 'cart' } | { kind: 'checkout' } | { kind: 'orders' } | { kind: 'favourites' } | { kind: 'tracking'; orderCode: string }
  | { kind: 'profile'; section: ProfileSection }
  | { kind: 'group' } | { kind: DashboardKind };
const hashFor = (v: View) => (v.kind === 'partner' ? 'partner-login' : v.kind);
const LOCAL_KEY = 'suvai.localCart';
const PENDING_GROUP_KEY = 'suvai.pendingGroupCode';
function loadLocal(): LocalCartItem[] {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]'); } catch { return []; }
}

export default function App() {
  const [user, setUser] = useState<UserView | null>(() => currentUser());
  const [view, setView] = useState<View>(() => {
    // A partner still on a temporary password must change it first,
    // whatever screen the reload landed on.
    if (currentUser()?.mustChangePassword) return { kind: 'partner' };
    // Partner accounts live only in their dashboard, whatever the URL.
    const own = dashboardKindForRole(currentUser()?.role);
    if (own) return { kind: own };
    const hash = window.location.hash.replace('#', '');
    if (hash === 'partner-login') return { kind: 'partner' };
    return hash === 'admin' || hash === 'restaurant' || hash === 'delivery'
      ? { kind: hash } : { kind: 'home' };
  });
  /* Navigation history stack: back always returns to the PREVIOUS
   * screen (checkout -> cart -> menu -> home, tracking -> orders,
   * profile section -> previous section), never straight home.
   * Mirrored into browser history so the browser/phone back button
   * behaves the same as in-app back buttons. */
  const viewRef = useRef(view);
  const stackRef = useRef<View[]>([]);
  const suppressPopRef = useRef(false);
  const sameView = (a: View, b: View) => JSON.stringify(a) === JSON.stringify(b);
  const go = useCallback((next: View) => {
    if (sameView(viewRef.current, next)) return;
    stackRef.current = [...stackRef.current.slice(-49), viewRef.current];
    viewRef.current = next;
    setView(next);
    window.history.pushState({ suvaiDepth: stackRef.current.length }, '', `#${hashFor(next)}`);
  }, []);
  const replace = useCallback((next: View, stack?: View[]) => {
    if (stack) stackRef.current = stack;
    viewRef.current = next;
    setView(next);
    window.history.replaceState({ suvaiDepth: stackRef.current.length }, '', `#${hashFor(next)}`);
  }, []);
  const goBack = useCallback(() => {
    const prev = stackRef.current[stackRef.current.length - 1];
    if (!prev) { replace({ kind: 'home' }, []); return; }
    stackRef.current = stackRef.current.slice(0, -1);
    viewRef.current = prev;
    setView(prev);
    suppressPopRef.current = true;
    window.history.back();
  }, [replace]);
  useEffect(() => {
    window.history.replaceState({ suvaiDepth: 0 }, '', `#${hashFor(viewRef.current)}`);
    const onPop = (e: PopStateEvent) => {
      if (suppressPopRef.current) { suppressPopRef.current = false; return; }
      // Browser Forward: depth greater than our stack — stay put
      // rather than popping another screen.
      const depth = (e.state as { suvaiDepth?: number } | null)?.suvaiDepth ?? 0;
      if (depth > stackRef.current.length) return;
      const prev = stackRef.current[stackRef.current.length - 1];
      if (prev) {
        stackRef.current = stackRef.current.slice(0, -1);
        viewRef.current = prev;
        setView(prev);
      } else if (viewRef.current.kind !== 'home') {
        viewRef.current = { kind: 'home' };
        setView({ kind: 'home' });
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // Warm caches at idle so first navigation to each screen is instant.
  useEffect(() => {
    const warm = () => {
      prefetch('/api/v1/catalog/areas');
      prefetch('/api/v1/catalog/categories');
      prefetch('/api/v1/catalog/restaurants?area=Chennai&size=100&sort=rating');
      if (currentUser()) {
        prefetch('/api/v1/profile');
        prefetch('/api/v1/profile/favourites');
        prefetch('/api/v1/orders');
      }
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    if (ric) ric(warm); else window.setTimeout(warm, 800);
  }, [user]);
  const [serverCart, setServerCart] = useState<CartView | null>(null);
  const [localCart, setLocalCart] = useState<LocalCartItem[]>(loadLocal);
  const [replacePrompt, setReplacePrompt] = useState<{ message: string; dish: DishView; restaurant: RestaurantView } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeFading = useAutoDismiss(notice, () => setNotice(null));
  const [returnToCheckout, setReturnToCheckout] = useState(false);
  const [unread, setUnread] = useState(0);
  const [searchSignal, setSearchSignal] = useState(0);
  const [welcomeSplash, setWelcomeSplash] = useState(false);
  /* Order celebration lives at App level, NOT inside CheckoutScreen:
   * placing an order empties the server cart, and checkout only
   * renders while itemCount > 0, so a celebration inside checkout
   * was unmounted the instant refreshCart() returned the empty
   * cart — the user never saw it. This overlay is independent of
   * view/cart state and stays until the user chooses / auto-track. */
  const [placedOrder, setPlacedOrder] = useState<OrderView | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [qtyBusyDishId, setQtyBusyDishId] = useState<number | null>(null);
  const [guestPrompt, setGuestPrompt] = useState<{ dish: DishView; restaurant: RestaurantView } | null>(null);
  const pendingAddRef = useRef<{ dish: DishView; restaurant: RestaurantView } | null>(null);
  const [area, setArea] = useState<string>(() => localStorage.getItem('suvai.area') ?? '');
  const [areas, setAreas] = useState<string[]>([]);
  const chooseArea = (name: string) => {
    setArea(name);
    if (name) localStorage.setItem('suvai.area', name); else localStorage.removeItem('suvai.area');
  };
  // Saved addresses for the navbar "Deliver to" field: loaded fresh
  // from this user's backend profile only; cleared on logout/switch.
  const [savedAddresses, setSavedAddresses] = useState<AddressView[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);
  const chooseAddress = useCallback((id: number | null) => {
    setSelectedAddressId(id);
    const u = currentUser();
    if (u) saveSelectedAddressId(u.id, id);
  }, []);
  useEffect(() => {
    if (!user || dashboardKindForRole(user.role)) {
      setSavedAddresses([]); setSelectedAddressId(null); return;
    }
    let cancelled = false;
    api.getFresh<AddressView[]>('/api/v1/profile/addresses').then((list) => {
      if (cancelled) return;
      setSavedAddresses(list);
      const stored = selectedAddressIdFor(user.id);
      const pick = list.find((a) => a.id === stored)
        ?? list.find((a) => a.isDefault) ?? list[0] ?? null;
      setSelectedAddressId(pick ? pick.id : null);
    }).catch(() => { if (!cancelled) { setSavedAddresses([]); setSelectedAddressId(null); } });
    return () => { cancelled = true; };
  }, [user]);
  useEffect(() => {
    api.get<AreaView[]>('/api/v1/catalog/areas')
      .then((list) => setAreas(list.map((a) => a.name))).catch(() => {});
  }, []);
  // Every screen change starts at the top (home -> menu, menu ->
  // checkout, etc.), never mid-page where the previous screen was.
  useEffect(() => {
    window.scrollTo(0, 0);
    setRouteLoading(true);
    const t = window.setTimeout(() => setRouteLoading(false), 650);
    return () => window.clearTimeout(t);
  }, [view]);
  // Guests cannot hold a cart: drop any legacy guest cart from before
  // this rule so quantities/cart badge are always zero when logged out.
  useEffect(() => {
    if (!currentUser()) { localStorage.removeItem(LOCAL_KEY); setLocalCart([]); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshCart = useCallback(async () => {
    if (!currentUser() || dashboardKindForRole(currentUser()?.role)) { setServerCart(null); return null; }
    try { const cart = await api.get<CartView>('/api/v1/cart'); setServerCart(cart); return cart; }
    catch { return null; }
  }, []);
  useEffect(() => { refreshCart(); }, [user, refreshCart]);
  const refreshUnread = useCallback(async () => {
    if (!currentUser() || dashboardKindForRole(currentUser()?.role)) { setUnread(0); return; }
    try {
      const r = await api.get<{ unread: number }>('/api/v1/notifications/unread-count');
      setUnread(r.unread);
    } catch { /* notification-service may be down; badge just stays */ }
  }, []);
  useEffect(() => {
    refreshUnread();
    const t = window.setInterval(refreshUnread, 30000);
    return () => window.clearInterval(t);
  }, [user, refreshUnread]);
  useEffect(() => { localStorage.setItem(LOCAL_KEY, JSON.stringify(localCart)); }, [localCart]);

  async function mergeLocalCart() {
    const local = loadLocal();
    if (local.length === 0) { await refreshCart(); return; }
    const existing = await refreshCart();
    try {
      for (const [i, item] of local.entries()) {
        await api.post<CartView>('/api/v1/cart/items', {
          dishId: item.dishId, quantity: item.quantity,
          replace: i === 0 && (!existing || existing.itemCount === 0),
        });
      }
      setNotice('Your cart was saved to your account 🛒');
    } catch { setNotice('Kept your existing account cart; guest items were not merged.'); }
    setLocalCart([]);
    await refreshCart();
  }

  async function handleLoginDone() {
    const loggedIn = currentUser();
    setUser(loggedIn);
    setWelcomeSplash(true);
    const started = Date.now();
    try {
      await mergeLocalCart();
      const pending = pendingAddRef.current;
      if (pending) {
        pendingAddRef.current = null;
        try {
          setServerCart(await api.post<CartView>('/api/v1/cart/items',
            { dishId: pending.dish.id, quantity: 1, replace: false }));
          setNotice(`${pending.dish.name} added to your cart`);
        } catch (e) {
          if (e instanceof ApiClientError && e.status === 409) {
            setReplacePrompt({ message: e.message, dish: pending.dish, restaurant: pending.restaurant });
          } else setNotice(e instanceof ApiClientError ? e.message : 'Could not add that item');
        }
        const wait = Math.max(0, 1500 - (Date.now() - started));
        await new Promise((r) => window.setTimeout(r, wait));
        replace({ kind: 'menu', restaurantId: pending.restaurant.id });
      } else {
        const wait = Math.max(0, 1500 - (Date.now() - started));
        await new Promise((r) => window.setTimeout(r, wait));
        replace(returnToCheckout ? { kind: 'checkout' } : { kind: 'home' });
      }
    } finally {
      setReturnToCheckout(false);
      setWelcomeSplash(false);
    }
  }

  /* Skip / continue as guest: always land on customer home with a
   * clean stack, never back on partner login (the previous screen).
   * Any partner session/intent is cleared; a customer session, if one
   * somehow exists, is left alone. Login stays available from home. */
  function handleGuestSkip() {
    pendingAddRef.current = null;
    setGuestPrompt(null);
    setReturnToCheckout(false);
    setNotice(null);
    if (dashboardKindForRole(user?.role) || user?.mustChangePassword
        || dashboardKindForRole(currentUser()?.role)
        || currentUser()?.mustChangePassword) {
      clearSession();
      setUser(null);
      setServerCart(null);
      setUnread(0);
    }
    replace({ kind: 'home' }, []);
  }

  function handlePartnerDone(partner: UserView) {
    setUser(partner);
    const kind = dashboardKindForRole(partner.role) ?? 'home';
    replace({ kind }, []);
  }

  async function handleLogout() {
    const refreshToken = localStorage.getItem('suvai.refreshToken');
    if (refreshToken) await api.post('/api/v1/auth/logout', { refreshToken }).catch(() => {});
    const wasPartner = !!dashboardKindForRole(user?.role);
    clearSession(); setUser(null); setServerCart(null); setSavedAddresses([]);
    setSelectedAddressId(null); setUnread(0); setLocalCart([]);
    setPlacedOrder(null); setNotice(null); setReplacePrompt(null);
    setGuestPrompt(null); pendingAddRef.current = null; setReturnToCheckout(false);
    replace(wasPartner ? { kind: 'partner' } : { kind: 'home' }, []);
  }

  async function addServer(dish: DishView, restaurant: RestaurantView, replace: boolean) {
    setQtyBusyDishId(dish.id);
    try {
      setServerCart(await api.post<CartView>('/api/v1/cart/items', { dishId: dish.id, quantity: 1, replace }));
      setReplacePrompt(null);
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 409) setReplacePrompt({ message: e.message, dish, restaurant });
      else setNotice(e instanceof ApiClientError ? e.message : 'Could not update cart');
    } finally { setQtyBusyDishId(null); }
  }

  async function handleQty(dish: DishView, restaurant: RestaurantView, delta: number) {
    if (!user) {
      // Guest cannot add items to the cart. Remember the intended dish
      // and add it automatically right after a successful login.
      if (delta > 0) setGuestPrompt({ dish, restaurant });
      return;
    }
    if (delta > 0) { await addServer(dish, restaurant, false); return; }
    const item = serverCart?.items.find((i) => i.dishId === dish.id);
    if (!item) return;
    setQtyBusyDishId(dish.id);
    try { setServerCart(await api.put<CartView>(`/api/v1/cart/items/${item.id}`, { quantity: item.quantity - 1 })); }
    catch (e) { setNotice(e instanceof ApiClientError ? e.message : 'Could not update cart'); }
    finally { setQtyBusyDishId(null); }
  }

  async function cartQty(item: CartPageItem, delta: number) {
    if (!user) return; // guest cart is empty by rule
    setQtyBusyDishId(item.dishId);
    try {
    if (user && serverCart) {
      const found = serverCart.items.find((i) => String(i.id) === item.key);
      if (!found) return;
      try { setServerCart(await api.put<CartView>(`/api/v1/cart/items/${found.id}`, { quantity: found.quantity + delta })); }
      catch (e) { setNotice(e instanceof ApiClientError ? e.message : 'Could not update cart'); }
    }
    } finally { setQtyBusyDishId(null); }
  }

  async function clearCart() {
    if (user) { try { setServerCart(await api.delete<CartView>('/api/v1/cart')); } catch { /* keep UI */ } }
    else { setLocalCart([]); localStorage.removeItem(LOCAL_KEY); }
  }

  // Group checkout: host cart already holds the group items (backend
  // transfer); remember the group so placing the order marks it ORDERED.
  function groupCheckout(cart: CartView, groupCode: string) {
    setServerCart(cart);
    try { localStorage.setItem(PENDING_GROUP_KEY, groupCode); } catch { /* noop */ }
    setNotice(`Group ${groupCode} items are in your cart — choose address & payment`);
    go({ kind: 'checkout' });
  }

  async function handlePlaced(order: OrderView) {
    setPlacedOrder(order); // show celebration first, whatever cart/view does next
    refreshCart(); refreshUnread();
    let code: string | null = null;
    try { code = localStorage.getItem(PENDING_GROUP_KEY); } catch { /* noop */ }
    if (code) {
      try { localStorage.removeItem(PENDING_GROUP_KEY); } catch { /* noop */ }
      // Best-effort: celebration/tracking already happened in checkout;
      // this flips the group to ORDERED so members see the order code.
      await api.post(`/api/v1/cart/groups/${encodeURIComponent(code)}/ordered`,
        { orderCode: order.orderCode }).catch(() => {});
    }
  }

  function checkout() {
    // Solo checkout must never mark a stale pending group as ordered.
    try { localStorage.removeItem(PENDING_GROUP_KEY); } catch { /* noop */ }
    if (!user) {
      setReturnToCheckout(true);
      setNotice('Login to checkout — your cart is preserved.');
      go({ kind: 'auth' });
      return;
    }
    go({ kind: 'checkout' });
  }

  const quantities = useMemo(() => {
    const q: Record<number, number> = {};
    if (user && serverCart) serverCart.items.forEach((i) => { q[i.dishId] = (q[i.dishId] ?? 0) + i.quantity; });
    // guest: no cart quantities, ever
    return q;
  }, [user, serverCart, localCart]);

  const cartItems: CartPageItem[] = user && serverCart
    ? serverCart.items.map((i) => ({ key: String(i.id), dishId: i.dishId, name: i.name, veg: i.veg,
        unitPrice: i.unitPrice + i.addonTotal, quantity: i.quantity, addons: i.addons,
        spiceLevel: i.spiceLevel, lineTotal: i.lineTotal }))
    : [];
  const bill = user && serverCart ? serverCart.bill : localBill([]);
  const cartCount = cartItems.reduce((a, i) => a + i.quantity, 0);
  const restaurantName = user && serverCart ? serverCart.restaurantName : null;
  const cartRestaurantId = user && serverCart ? serverCart.restaurantId : null;
  const openCart = () => go({ kind: 'cart' });

  function navigate(tab: NavTab) {
    if (tab === 'home') { go({ kind: 'home' }); return; }
    if (tab === 'search') { go({ kind: 'home' }); setSearchSignal((n) => n + 1); return; }
    if (!user) {
      setNotice('Login to see your orders, favourites and profile.');
      go({ kind: 'auth' });
      return;
    }
    if (tab === 'orders') go({ kind: 'orders' });
    else if (tab === 'favourites') go({ kind: 'favourites' });
    else go({ kind: 'profile', section: 'main' });
  }

  async function reorderByCode(orderCode: string) {
    const data = await api.get<{ restaurantId: number; items: { dishId: number; quantity: number }[] }>(
      `/api/v1/orders/${orderCode}/reorder`);
    let cart: CartView | null = null;
    for (const [i, item] of data.items.entries()) {
      cart = await api.post<CartView>('/api/v1/cart/items',
        { dishId: item.dishId, quantity: item.quantity, replace: i === 0 });
    }
    if (cart) setServerCart(cart);
    setNotice('Items added back to your cart 🛒');
    go({ kind: 'cart' });
  }

  const overlays = (
    <>
      {placedOrder && (
        <div className="fixed inset-0 z-[90] overflow-y-auto bg-suvai-cream" role="dialog" aria-modal="true" aria-label="Order placed">
          <OrderPlacedCelebration order={placedOrder}
            onTrack={() => { const code = placedOrder.orderCode; setPlacedOrder(null);
              replace({ kind: 'tracking', orderCode: code }, [{ kind: 'home' }, { kind: 'orders' }]); }}
            onOrders={() => { setPlacedOrder(null); replace({ kind: 'orders' }, [{ kind: 'home' }]); }}
            onHome={() => { setPlacedOrder(null); replace({ kind: 'home' }, []); }} />
        </div>
      )}
      {view.kind !== 'auth' && view.kind !== 'partner' && !dashboardKindForRole(user?.role) && (
        <AiTasteAssistant key={user?.id ?? 'guest'} area={area} loggedIn={!!user}
          onAdd={(dish, restaurant) => void handleQty(dish, restaurant, 1)}
          onOpenRestaurant={(id) => go({ kind: 'menu', restaurantId: id })} />
      )}
      {routeLoading && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-[80] h-1 overflow-hidden bg-suvai-gold/20" aria-hidden="true">
          <div className="route-progress h-full w-2/5 rounded-full bg-gradient-to-r from-suvai-gold via-suvai-primary to-suvai-accent" />
        </div>
      )}
      {welcomeSplash && <WelcomeSplash name={user?.name} />}
      {guestPrompt && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 px-5 backdrop-blur-sm"
          role="dialog" aria-modal="true" aria-label="Login to add items to your cart">
          <div className="animate-pop kolam-bg w-full max-w-sm overflow-hidden rounded-[1.6rem] border border-suvai-border bg-suvai-surface p-6 text-center shadow-card">
            <img src="/suvai-icon.webp" alt="" width={64} height={64}
              className="mx-auto h-16 w-16 rounded-3xl object-cover shadow-card ring-2 ring-suvai-gold/60" />
            <p className="font-script mt-3 text-xl text-suvai-primary">one quick login</p>
            <h3 className="font-display mt-1 text-2xl font-extrabold text-suvai-ink">Login to add to cart</h3>
            <p className="mt-2 text-sm leading-relaxed text-suvai-muted">
              Guests can browse the menu, but adding items needs an account.
              We will add <b className="text-suvai-ink">{guestPrompt.dish.name}</b> from{' '}
              <b className="text-suvai-ink">{guestPrompt.restaurant.name}</b> right after you login.
            </p>
            <button onClick={() => {
                pendingAddRef.current = guestPrompt;
                setGuestPrompt(null);
                go({ kind: 'auth' });
              }}
              className="btn-deep mt-5 w-full rounded-full py-3 font-bold shadow-lg transition hover:brightness-125 active:scale-[0.99]">
              Login &amp; add item
            </button>
            <button onClick={() => setGuestPrompt(null)}
              className="mt-3 w-full rounded-full border border-suvai-border py-3 font-semibold text-suvai-ink">
              Keep browsing
            </button>
          </div>
        </div>
      )}
      {replacePrompt && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 px-5">
          <div className="animate-pop w-full max-w-sm rounded-card bg-suvai-surface p-6 shadow-card">
            <h3 className="text-lg font-extrabold">Replace cart?</h3>
            <p className="mt-2 text-sm text-suvai-muted">{replacePrompt.message}</p>
            <div className="mt-5 flex gap-3">
              <button onClick={() => setReplacePrompt(null)}
                className="flex-1 rounded-xl border border-suvai-border py-2.5 font-semibold">Keep cart</button>
              <button onClick={async () => {
                  const { dish, restaurant } = replacePrompt;
                  if (user) await addServer(dish, restaurant, true);
                  else { setReplacePrompt(null); setGuestPrompt({ dish, restaurant }); }
                }}
                className="flex-1 rounded-xl bg-suvai-primary py-2.5 font-semibold text-white">Replace</button>
            </div>
          </div>
        </div>
      )}
      {notice && (
        <button onClick={() => setNotice(null)}
          className={`animate-fade-up fixed inset-x-4 bottom-24 z-[60] mx-auto max-w-md rounded-xl bg-suvai-deep border border-suvai-border px-4 py-3 text-sm font-semibold text-white shadow-card md:bottom-6 ${noticeFading ? 'toast-fading' : ''}`}>
          {notice}
        </button>
      )}
    </>
  );

  /* Role isolation: a signed-in partner can only ever be on their own
   * dashboard (or the forced password-change screen). Any customer
   * deep link, back-stack entry or stray navigation is replaced. */
  const ownDashboard = dashboardKindForRole(user?.role);
  useEffect(() => {
    if (ownDashboard && view.kind !== ownDashboard && view.kind !== 'partner') {
      replace({ kind: ownDashboard }, []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownDashboard, view.kind]);

  const appHeader = !ownDashboard && view.kind !== 'home' && view.kind !== 'auth' && view.kind !== 'partner'
    && view.kind !== 'admin' && view.kind !== 'restaurant' && view.kind !== 'delivery' ? (
    <AppHeader user={user}
      active={view.kind === 'orders' || view.kind === 'tracking' ? 'orders'
        : view.kind === 'group' ? 'group'
        : view.kind === 'favourites' || (view.kind === 'profile' && view.section === 'favourites') ? 'favourites' : 'none'}
      onNavigate={navigate} onLogin={() => go({ kind: 'auth' })}
      onNotifications={() => go({ kind: 'profile', section: 'notifications' })}
      unread={unread} area={area} areas={areas} onAreaChange={chooseArea}
      cartCount={cartCount} onCart={openCart} onGroupOrder={() => go({ kind: 'group' })}
      savedAddresses={savedAddresses} selectedAddressId={selectedAddressId} onSelectAddress={chooseAddress} />
  ) : null;

  if (view.kind === 'auth') {
    return <>{overlays}<AuthScreen onDone={handleLoginDone}
      onGuest={handleGuestSkip}
      onPartnerLogin={() => go({ kind: 'partner' })} /></>;
  }
  if (view.kind === 'partner') {
    return <>{overlays}<PartnerLoginScreen onDone={handlePartnerDone}
      onCustomerLogin={() => go({ kind: 'auth' })} onGuest={handleGuestSkip} /></>;
  }
  if (ownDashboard) {
    // Only the partner's own dashboard shell — no customer header,
    // bottom tab bar, cart, orders, favourites or profile.
    const dashProps = {
      user,
      onBack: () => replace({ kind: ownDashboard }, []),
      onSwitch: (_kind: DashboardKind) => replace({ kind: ownDashboard }, []),
      onLogin: () => go({ kind: 'partner' as const }),
      onLogout: handleLogout,
    };
    return <>{overlays}<div key={ownDashboard} className="animate-screen">
      {ownDashboard === 'admin' && <AdminDashboard {...dashProps} onOpenRestaurant={() => {}} />}
      {ownDashboard === 'restaurant' && <RestaurantDashboard {...dashProps} />}
      {ownDashboard === 'delivery' && <DeliveryDashboard {...dashProps} />}
    </div></>;
  }
  if (view.kind === 'checkout' && user && serverCart && serverCart.itemCount > 0) {
    return <>{overlays}{appHeader}<div key={view.kind} className="animate-screen"><CheckoutScreen key={user.id} cart={serverCart} user={user} selectedAddressId={selectedAddressId} onAddressSelected={chooseAddress}
      onBack={goBack} onPlaced={(order) => void handlePlaced(order)}
      onHome={() => replace({ kind: 'home' }, [])}
      onTrack={(orderCode) => replace({ kind: 'tracking', orderCode }, [{ kind: 'home' }, { kind: 'orders' }])}
      onOrders={() => replace({ kind: 'orders' }, [{ kind: 'home' }])} /></div><BottomNav active="none" onNavigate={navigate} /></>;
  }
  if (view.kind === 'orders' && user) {
    return <>{overlays}{appHeader}<div key={view.kind} className="animate-screen"><OrdersScreen
      onTrack={(orderCode) => go({ kind: 'tracking', orderCode })}
      onReorder={(order) => reorderByCode(order.orderCode)}
      onNavigate={navigate} /></div></>;
  }
  if (view.kind === 'favourites' && user) {
    return <>{overlays}{appHeader}<div key={view.kind} className="animate-screen"><FavouritesScreen
      onOpenRestaurant={(id) => go({ kind: 'menu', restaurantId: id })}
      onNavigate={navigate} /></div></>;
  }
  if (view.kind === 'tracking' && user) {
    return <>{overlays}{appHeader}<div key={view.kind} className="animate-screen"><TrackingScreen orderCode={view.orderCode}
      onBack={goBack}
      onNavigate={navigate}
      onReorder={reorderByCode} /></div></>;
  }
  if (view.kind === 'profile' && user) {
    return <>{overlays}{appHeader}<div key={view.kind} className="animate-screen"><ProfileScreen key={view.section} user={user} initialSection={view.section}
      onNavigate={navigate} onLogout={handleLogout}
      onOpenRestaurant={(id) => go({ kind: 'menu', restaurantId: id })}
      onUnreadChange={refreshUnread} onSectionChange={(section) => go({ kind: 'profile', section })}
      onOpenDashboard={(kind) => go({ kind })} /></div></>;
  }
  if (view.kind === 'group') {
    return <>{overlays}{appHeader}<div key={view.kind} className="animate-screen"><GroupOrderScreen
      userName={user?.name} userId={user?.id} loggedIn={!!user}
      onBack={goBack} onLogin={() => go({ kind: 'auth' })}
      onNavigate={navigate} onGroupCheckout={groupCheckout}
      onTrack={(orderCode) => go({ kind: 'tracking', orderCode })} /></div></>;
  }
  if (view.kind === 'cart') {
    return <>{overlays}{appHeader}<div key={view.kind} className="animate-screen"><CartScreen
      items={cartItems} bill={bill} restaurantId={cartRestaurantId} restaurantName={restaurantName}
      loggedIn={!!user} busyDishId={qtyBusyDishId} onLogin={() => go({ kind: 'auth' })} onQty={cartQty} onClear={clearCart} onCheckout={checkout}
      onAddMore={() => cartRestaurantId ? go({ kind: 'menu', restaurantId: cartRestaurantId }) : go({ kind: 'home' })}
      onBrowse={() => go({ kind: 'home' })} onAddDish={(dish, restaurant) => handleQty(dish, restaurant, 1)} /></div><BottomNav active="none" onNavigate={navigate} /></>;
  }
  if (view.kind === 'menu') {
    return <>{overlays}{appHeader}<div key={view.kind} className="animate-screen"><MenuScreen restaurantId={view.restaurantId} onBack={goBack}
      quantities={quantities} onQty={handleQty} onViewCart={openCart} loggedIn={!!user} busyDishId={qtyBusyDishId}
      cartCount={cartCount} cartTotal={bill.itemSubtotal} /></div><BottomNav active="none" onNavigate={navigate} /></>;
  }
  if (view.kind === 'admin' || view.kind === 'restaurant' || view.kind === 'delivery') {
    const dashProps = {
      user, onBack: goBack,
      onSwitch: (kind: DashboardKind) => go({ kind }),
      onLogin: () => go({ kind: 'partner' as const }),
    };
    return <>{overlays}<div key={view.kind} className="animate-screen">
      {view.kind === 'admin' && <AdminDashboard {...dashProps}
        onOpenRestaurant={(id) => go({ kind: 'menu', restaurantId: id })} />}
      {view.kind === 'restaurant' && <RestaurantDashboard {...dashProps} />}
      {view.kind === 'delivery' && <DeliveryDashboard {...dashProps} />}
    </div></>;
  }
  return (
    <>{overlays}
      <div key={view.kind} className="animate-screen"><HomeScreen user={user} onOpenRestaurant={(id) => go({ kind: 'menu', restaurantId: id })}
        onLogin={() => go({ kind: 'auth' })} onNavigate={navigate}
        onNotifications={() => go({ kind: 'profile', section: 'notifications' })}
        unread={unread} searchSignal={searchSignal} cartCount={cartCount} onCart={openCart}
        onGroupOrder={() => go({ kind: 'group' })}
        savedAddresses={savedAddresses} selectedAddressId={selectedAddressId}
        onSelectAddress={chooseAddress} area={area} areas={areas}
        onAreaChange={chooseArea} /></div>
    </>
  );
}
