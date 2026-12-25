import { useEffect, useMemo, useState } from 'react';
import { api, ApiClientError } from '../api/client';
import type { CartBill, CouponView, DishView, MenuView } from '../api/types';
import { localImage } from '../utils/images';
import { deliveryTimeLabel } from '../utils/format';
import { SmartImage, SuvaiSpinner } from '../components/Spinner';
import { useAutoDismiss } from '../hooks/useAutoDismiss';

/**
 * Cart Design B — full-page cart (heritage light/dark):
 * heading + Cart/Address/Payment steps, restaurant card, free-delivery
 * progress, item rows, cooking instructions, frequently-added
 * suggestions, sticky bill card with coupon + tip.
 * Coupon / tip / cooking instructions persist in localStorage and are
 * picked up by CheckoutScreen, so totals match across both pages.
 */

export interface CartPageItem {
  key: string; dishId: number; name: string; veg: boolean;
  unitPrice: number; quantity: number; lineTotal: number;
  addons?: string[]; spiceLevel?: string | null;
}

export const CART_COUPON_KEY = 'suvai.cartCoupon';
export const CART_TIP_KEY = 'suvai.cartTip';
export const COOKING_KEY = 'suvai.cookingInstructions';

const ink = 'rgb(var(--suvai-ink))';
const muted = 'rgb(var(--suvai-muted))';
const surface = 'rgb(var(--suvai-surface))';
const border = 'rgb(var(--suvai-border))';
const gold = 'rgb(var(--suvai-gold))';
const accent = 'rgb(var(--suvai-accent))';
const primary = 'rgb(var(--suvai-primary))';
const DEEP = '#124A2A';
const CREAM = '#FFF3E2';

const Icon = ({ d, size = 18, sw = 2 }: { d: string; size?: number; sw?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
const StarIcon = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" />
  </svg>
);

function VegMark({ veg }: { veg: boolean }) {
  const c = veg ? '#176B34' : '#B91C1C';
  return (
    <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] bg-white"
      style={{ border: `2px solid ${c}` }} title={veg ? 'Veg' : 'Non-veg'}>
      {veg
        ? <span className="h-2 w-2 rounded-full" style={{ background: c }} />
        : <span style={{ width: 0, height: 0, borderLeft: '4px solid transparent', borderRight: '4px solid transparent', borderBottom: `7px solid ${c}` }} />}
    </span>
  );
}

function Stepper({ qty, onQty, small, busy = false }: { qty: number; onQty: (d: number) => void; small?: boolean; busy?: boolean }) {
  return (
    <div className={`flex shrink-0 items-center justify-between rounded-full font-display font-bold text-white shadow ${small ? 'w-[92px] px-2 py-1.5 text-sm' : 'w-[104px] px-2.5 py-2'}`}
      style={{ background: `linear-gradient(120deg, ${DEEP}, #176B34)` }}>
      <button onClick={() => onQty(-1)} disabled={busy} aria-label="Remove one"
        className="flex h-6 w-6 items-center justify-center rounded-full transition hover:bg-white/20 active:scale-90 disabled:opacity-60">−</button>
      <span aria-label={`Quantity ${qty}`} className="flex items-center justify-center">
        {busy ? <SuvaiSpinner size={19} tone="cream" /> : qty}
      </span>
      <button onClick={() => onQty(1)} disabled={busy} aria-label="Add one"
        className="flex h-6 w-6 items-center justify-center rounded-full transition hover:bg-white/20 active:scale-90 disabled:opacity-60">+</button>
    </div>
  );
}

const STEPS = [
  { label: 'Cart', d: 'M3 3h2l2.4 12.2A2 2 0 0 0 9.4 17h7.9a2 2 0 0 0 2-1.6L20.5 7H6 M9.5 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm8 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z' },
  { label: 'Address', d: 'M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11Z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z' },
  { label: 'Payment', d: 'M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2 M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z M16.5 14h.01' },
];

export function CartScreen({ items, bill, restaurantId, restaurantName, loggedIn, busyDishId, onLogin,
  onQty, onClear, onCheckout, onAddMore, onBrowse, onAddDish }: {
  items: CartPageItem[];
  bill: CartBill;
  restaurantId: number | null;
  restaurantName: string | null;
  loggedIn: boolean;
  busyDishId: number | null;
  onLogin: () => void;
  onQty: (item: CartPageItem, delta: number) => void;
  onClear: () => void;
  onCheckout: () => void;
  onAddMore: () => void;
  onBrowse: () => void;
  onAddDish: (dish: DishView, restaurant: MenuView['restaurant']) => void;
}) {
  const [menu, setMenu] = useState<MenuView | null>(null);
  const [instructions, setInstructions] = useState(() => localStorage.getItem(COOKING_KEY) ?? '');
  const [tip, setTipState] = useState(() => Number(localStorage.getItem(CART_TIP_KEY) ?? 0) || 0);
  const [customTip, setCustomTip] = useState('');
  const [coupon, setCoupon] = useState<CouponView | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const couponMsgFading = useAutoDismiss(couponMsg, () => setCouponMsg(null));
  const [couponOptions, setCouponOptions] = useState<CouponView[]>([]);
  const [couponBusy, setCouponBusy] = useState(false);

  const setTip = (t: number) => {
    setTipState(t);
    if (t > 0) localStorage.setItem(CART_TIP_KEY, String(t));
    else localStorage.removeItem(CART_TIP_KEY);
  };

  useEffect(() => {
    if (!restaurantId) { setMenu(null); return; }
    api.get<MenuView>(`/api/v1/catalog/restaurants/${restaurantId}/menu`)
      .then(setMenu).catch(() => setMenu(null));
  }, [restaurantId]);

  // Re-validate a coupon saved from an earlier visit / checkout.
  useEffect(() => {
    if (!loggedIn || items.length === 0) return;
    api.get<CouponView[]>(`/api/v1/orders/coupons?subtotal=${bill.itemSubtotal}&deliveryFee=${bill.deliveryFee}`)
      .then(setCouponOptions).catch(() => {});
    const saved = localStorage.getItem(CART_COUPON_KEY);
    if (saved && !coupon) void applyCoupon(saved, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, bill.itemSubtotal, bill.deliveryFee]);

  async function applyCoupon(code: string, silent = false) {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    if (!loggedIn) { setCouponMsg('Login to use coupons and add items to your cart.'); return; }
    if (couponBusy) return;
    setCouponBusy(true);
    try {
      const v = await api.post<CouponView>('/api/v1/checkout/validate-coupon',
        { code: clean, subtotal: bill.itemSubtotal, deliveryFee: bill.deliveryFee });
      setCoupon(v);
      localStorage.setItem(CART_COUPON_KEY, v.code);
      if (!silent) setCouponMsg(`${v.code} applied — you save ₹${v.discount}`);
      else setCouponMsg(null);
    } catch (e) {
      setCoupon(null);
      localStorage.removeItem(CART_COUPON_KEY);
      if (!silent) setCouponMsg(e instanceof ApiClientError ? e.message : 'Could not apply coupon');
    } finally { setCouponBusy(false); }
  }

  function removeCoupon() {
    setCoupon(null); setCouponMsg(null); setCouponInput('');
    localStorage.removeItem(CART_COUPON_KEY);
  }

  function clearAll() {
    removeCoupon(); setTip(0); setCustomTip('');
    setInstructions(''); localStorage.removeItem(COOKING_KEY);
    onClear();
  }

  const dishById = useMemo(() => {
    const m = new Map<number, DishView>();
    menu?.dishes.forEach((d) => m.set(d.id, d));
    return m;
  }, [menu]);

  const suggestions = useMemo(() => {
    if (!menu) return [];
    const inCart = new Set(items.map((i) => i.dishId));
    const pairCats = ['dessert', 'snack', 'filter coffee', 'beverage', 'bread', 'side'];
    return menu.dishes
      .filter((d) => !inCart.has(d.id))
      .sort((a, b) => {
        const pa = pairCats.some((c) => a.category.toLowerCase().includes(c)) ? 0 : 1;
        const pb = pairCats.some((c) => b.category.toLowerCase().includes(c)) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return Number(b.bestseller) - Number(a.bestseller) || (b.rating ?? 0) - (a.rating ?? 0);
      })
      .slice(0, 3);
  }, [menu, items]);

  const deliveryFee = coupon?.discountType === 'FREE_DELIVERY' ? 0 : bill.deliveryFee;
  const discount = coupon && coupon.discountType !== 'FREE_DELIVERY' ? coupon.discount : 0;
  const savings = discount + (bill.deliveryFee - deliveryFee) + (bill.freeDeliveryUnlocked ? 29 : 0);
  const total = Math.max(0, bill.itemSubtotal - discount + deliveryFee + bill.gst + bill.platformFee + tip);
  const pct = Math.min(100, (bill.itemSubtotal / bill.freeDeliveryThreshold) * 100);
  const r = menu?.restaurant;

  const heading = (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <div className="animate-fade-up">
        <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.28em]" style={{ color: gold }}>
          <span className="h-px w-8" style={{ background: gold }} /> Your order
        </div>
        <h1 className="mt-0.5 font-display text-3xl font-extrabold leading-none tracking-tight lg:text-4xl" style={{ color: ink }}>
          Your cart{' '}
          <span className="font-script text-3xl font-normal lg:text-4xl" style={{ color: primary }}>almost there</span>
        </h1>
      </div>
      <ol className="animate-fade-up flex items-start" aria-label="Checkout steps" style={{ animationDelay: '80ms' }}>
        {STEPS.map((s, i) => (
          <li key={s.label} className="flex items-start">
            <div className="flex w-[64px] flex-col items-center text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full border-2"
                style={i === 0
                  ? { background: `linear-gradient(140deg, ${DEEP}, #176B34)`, borderColor: DEEP, color: CREAM, boxShadow: '0 10px 24px rgba(18,74,42,.35)' }
                  : { background: surface, borderColor: border, color: gold }}>
                <Icon d={s.d} size={18} />
              </span>
              <span className={`mt-1 text-xs ${i === 0 ? 'font-display font-bold' : 'font-medium'}`}
                style={{ color: i === 0 ? ink : muted }}>{s.label}</span>
              {i === 0 && <span className="mt-0.5 h-0.5 w-7 rounded-full" style={{ background: primary }} />}
            </div>
            {i < STEPS.length - 1 && (
              <span className="mt-5 h-0 w-8 border-t-2 sm:w-12"
                style={{ borderColor: i === 0 ? accent : border, borderStyle: i === 0 ? 'solid' : 'dashed' }} />
            )}
          </li>
        ))}
      </ol>
    </div>
  );

  if (!loggedIn) {
    return (
      <div className="kolam-bg min-h-[calc(100dvh-65px)]" style={{ color: ink }}>
        <div className="mx-auto max-w-7xl px-4 pb-20 pt-4 sm:px-6">
          {heading}
          <div className="animate-fade-up mx-auto mt-8 max-w-md rounded-[1.6rem] border p-7 text-center shadow-card"
            style={{ background: surface, borderColor: border }}>
            <img src="/suvai-icon.webp" alt="" width={76} height={76}
              className="mx-auto h-[76px] w-[76px] rounded-[1.5rem] object-cover shadow-card ring-2 ring-suvai-gold/60" />
            <p className="font-script mt-4 text-3xl" style={{ color: primary }}>login to fill your leaf</p>
            <h2 className="mt-1 font-display text-2xl font-extrabold" style={{ color: ink }}>Guests cannot add items to the cart</h2>
            <p className="mt-2 text-[15px] leading-relaxed" style={{ color: muted }}>
              Browse restaurants and menus freely. Login when you are ready to add dishes,
              and we will keep your cart safe in your account.
            </p>
            <button onClick={onLogin}
              className="btn-deep mt-6 w-full rounded-full py-3.5 font-bold shadow-lg transition hover:brightness-125 active:scale-[0.98]">
              Login to Suvai
            </button>
            <button onClick={onBrowse}
              className="mt-3 w-full rounded-full border py-3 font-semibold"
              style={{ borderColor: border, color: ink }}>
              Browse restaurants
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="kolam-bg min-h-[calc(100dvh-65px)]" style={{ color: ink }}>
        <div className="mx-auto max-w-7xl px-4 pb-20 pt-4 sm:px-6">
          {heading}
          <div className="animate-fade-up mx-auto mt-8 max-w-md text-center lg:mt-6" style={{ animationDelay: '120ms' }}>
            <img src="/images/dishes/meals.jpg" alt="South Indian banana-leaf meal"
              className="brass-ring mx-auto h-44 w-44 rounded-full object-cover" />
            <p className="font-script mt-6 text-3xl" style={{ color: primary }}>your banana leaf is empty</p>
            <h2 className="mt-1 font-display text-2xl font-extrabold" style={{ color: ink }}>Your cart is empty</h2>
            <p className="mt-2 text-[15px]" style={{ color: muted }}>
              Add something delicious — idli, dosa, biryani, filter coffee — from Chennai’s finest kitchens.
            </p>
            <button onClick={onBrowse}
              className="btn-deep mt-6 rounded-full px-7 py-3.5 font-display text-base font-semibold shadow-lg transition hover:brightness-125 active:scale-[0.98]">
              Browse restaurants →
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="kolam-bg min-h-[calc(100dvh-65px)] pb-28 lg:pb-10" style={{ color: ink }}>
      <div className="mx-auto flex max-w-7xl flex-col px-4 pt-3 sm:px-6">
        {heading}

        <div className="mt-3 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_388px]">
          {/* ---------- Left column ---------- */}
          <div className="flex min-w-0 flex-col gap-3">
            {/* Restaurant card */}
            <section className="animate-fade-up relative shrink-0 overflow-hidden rounded-[1.2rem] border p-3 shadow-card sm:p-3.5"
              style={{ background: surface, borderColor: border, animationDelay: '60ms' }}>
              <div className="kolam-bg pointer-events-none absolute inset-y-0 right-0 w-40 opacity-70" aria-hidden="true" />
              <div className="relative flex items-center gap-4">
                <img src={localImage(r?.imageUrl, restaurantName ?? 'meals')} alt={restaurantName ?? 'Restaurant'}
                  className="h-[60px] w-[96px] shrink-0 rounded-2xl object-cover sm:h-[64px] sm:w-[108px]" />
                <div className="min-w-0">
                  <h2 className="truncate font-display text-lg font-extrabold sm:text-xl" style={{ color: ink }}>
                    {restaurantName ?? 'Your restaurant'}
                  </h2>
                  {r && (
                    <p className="mt-0.5 flex items-center gap-1 text-sm font-medium" style={{ color: muted }}>
                      <span style={{ color: primary }}><Icon d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11Z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" size={15} /></span>
                      {r.area}, Chennai
                    </p>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px]">
                    {r && (
                      <>
                        <span className="flex items-center gap-1 rounded-lg px-2 py-1 font-display font-bold text-white"
                          style={{ background: '#176B34' }}>
                          <StarIcon /> {r.rating.toFixed(1)}
                        </span>
                        <span style={{ color: muted }}>({r.ratingCount >= 1000 ? `${(r.ratingCount / 1000).toFixed(1)}k+` : `${r.ratingCount}+`} ratings)</span>
                        <span className="flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold"
                          style={{ background: 'rgb(var(--suvai-accent-soft))', color: accent }}>
                          <Icon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2" size={14} />
                          {deliveryTimeLabel(r.deliveryTime)}
                          {bill.freeDeliveryUnlocked && <> · Free delivery</>}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Free-delivery progress */}
            <section className="kolam-gold animate-fade-up relative shrink-0 overflow-hidden rounded-[1.2rem] p-3.5 shadow-card"
              style={{ background: `linear-gradient(115deg, #0E3A21 0%, ${DEEP} 55%, #176B34 100%)`, animationDelay: '110ms' }}>
              <div className="flex items-center gap-4">
                <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full sm:flex"
                  style={{ border: '1.5px solid rgba(240,205,130,.65)', color: '#F0CD82' }}>
                  <Icon d="M5 17h2l1.5-6h4L14 8h4l2 5h1 M7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm11 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z M9 17h7" size={27} sw={1.7} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-base font-bold sm:text-lg" style={{ color: CREAM }}>
                    {bill.freeDeliveryUnlocked
                      ? <>You unlocked <span style={{ color: '#F0CD82' }}>FREE delivery</span></>
                      : <>Add <span style={{ color: '#F0CD82' }}>₹{bill.amountToFreeDelivery} more</span> for FREE delivery</>}
                  </p>
                  <p className="text-sm" style={{ color: 'rgba(255,243,226,.85)' }}>
                    on your order above ₹{bill.freeDeliveryThreshold}
                  </p>
                  <div className="mt-2 flex items-center gap-2.5">
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full" style={{ background: 'rgba(255,243,226,.25)' }}>
                      <div className="h-full rounded-full transition-all duration-700"
                        style={{ width: `${pct}%`, background: 'linear-gradient(90deg,#D9A441,#F0CD82)' }} />
                    </div>
                    {bill.freeDeliveryUnlocked && (
                      <span className="animate-pop flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                        style={{ background: '#D9A441', color: '#1B3A28' }}>
                        <Icon d="M20 6L9 17l-5-5" size={14} sw={3} />
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex justify-between text-xs font-semibold" style={{ color: 'rgba(255,243,226,.85)' }}>
                    <span>₹{bill.itemSubtotal} of ₹{bill.freeDeliveryThreshold}</span>
                    <span>{bill.freeDeliveryUnlocked ? 'Great! Enjoy free delivery on this order' : 'Almost there'}</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Items */}
            <section className="animate-fade-up space-y-2.5" style={{ animationDelay: '160ms' }} aria-label="Cart items">
              {items.map((item) => {
                const dish = dishById.get(item.dishId);
                return (
                  <article key={item.key}
                    className="flex items-center gap-3.5 rounded-[1.2rem] border p-2.5 shadow-card sm:gap-4 sm:p-3"
                    style={{ background: surface, borderColor: border }}>
                    <img src={localImage(dish?.imageUrl, item.name)} alt={item.name}
                      className="h-[56px] w-[80px] shrink-0 rounded-2xl object-cover sm:h-[60px] sm:w-[92px]" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <VegMark veg={item.veg} />
                        <h3 className="truncate font-display text-[16px] font-bold sm:text-[17px]" style={{ color: ink }}>{item.name}</h3>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[13px]" style={{ color: muted }}>
                        {dish?.description
                          ?? [item.addons?.join(', '), item.spiceLevel].filter(Boolean).join(' · ')
                          ?? ''}
                      </p>
                      <p className="mt-1 text-[13px] font-medium" style={{ color: muted }}>₹{item.unitPrice} each</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <span className="font-display text-[17px] font-extrabold" style={{ color: ink }}>₹{item.lineTotal}</span>
                      <Stepper qty={item.quantity} busy={busyDishId === item.dishId} onQty={(d) => onQty(item, d)} small />
                    </div>
                  </article>
                );
              })}
            </section>

            <button onClick={onAddMore}
              className="animate-fade-up flex w-full shrink-0 items-center justify-between rounded-[1.2rem] border border-dashed px-5 py-2.5 font-display font-semibold transition hover:opacity-80 active:scale-[0.99]"
              style={{ borderColor: gold, color: accent, background: surface, animationDelay: '200ms' }}>
              <span className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full border" style={{ borderColor: accent }}>
                  <Icon d="M12 5v14M5 12h14" size={14} sw={2.5} />
                </span>
                Add more items
              </span>
              <Icon d="M9 6l6 6-6 6" size={18} />
            </button>

            {/* Cooking instructions */}
            <section className="animate-fade-up shrink-0 rounded-[1.2rem] border p-3 shadow-card sm:p-3.5"
              style={{ background: surface, borderColor: border, animationDelay: '240ms' }}>
              <label htmlFor="cooking-instructions" className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                  style={{ background: 'rgb(var(--suvai-accent-soft))', color: accent }}>
                  <Icon d="M6 3h9l4 4v14H6Z M14 3v5h5 M9 12h6M9 16h6" size={19} />
                </span>
                <span>
                  <span className="block font-display font-bold" style={{ color: ink }}>Add cooking instructions</span>
                  <span className="block text-[13px]" style={{ color: muted }}>Any preferences? Less spicy, no onion, extra ghee…</span>
                </span>
              </label>
              <textarea id="cooking-instructions" value={instructions} maxLength={120} rows={1}
                onChange={(e) => {
                  setInstructions(e.target.value);
                  if (e.target.value) localStorage.setItem(COOKING_KEY, e.target.value);
                  else localStorage.removeItem(COOKING_KEY);
                }}
                placeholder="e.g. Less spicy, extra chutney"
                className="mt-2 w-full resize-none rounded-2xl border px-4 py-2 text-sm outline-none transition focus:border-suvai-gold"
                style={{ background: 'rgb(var(--suvai-cream))', borderColor: border, color: ink }} />
              <div className="mt-1 text-right text-xs" style={{ color: muted }}>{instructions.length}/120</div>
            </section>

            {/* Frequently added together */}
            {suggestions.length > 0 && menu && (
              <section className="animate-fade-up shrink-0" style={{ animationDelay: '280ms' }}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-lg font-extrabold" style={{ color: ink }}>Frequently added together</h2>
                  <span className="text-sm" style={{ color: muted }}>Pairs perfectly with your meal</span>
                </div>
                <div className="mt-2 grid gap-3 sm:grid-cols-3">
                  {suggestions.map((d) => (
                    <article key={d.id} className="overflow-hidden rounded-[1.4rem] border shadow-card"
                      style={{ background: surface, borderColor: border }}>
                      <div className="h-[64px] lg:h-[58px]"><SmartImage src={localImage(d.imageUrl, d.name)} alt={d.name} className="h-full w-full object-cover" /></div>
                      <div className="p-2.5">
                        <div className="flex items-center gap-1.5">
                          <VegMark veg={d.veg} />
                          <h3 className="truncate font-display text-[15px] font-bold" style={{ color: ink }}>{d.name}</h3>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between">
                          <span className="font-display font-extrabold" style={{ color: ink }}>₹{d.price}</span>
                          <button disabled={busyDishId === d.id} onClick={() => onAddDish(d, menu.restaurant)}
                            className="rounded-full border px-3.5 py-1.5 font-display text-sm font-semibold transition hover:opacity-80 active:scale-95"
                            style={{ borderColor: accent, color: accent }}>
                            {busyDishId === d.id ? <span className="inline-flex items-center gap-1.5"><SuvaiSpinner size={17} tone="gold" />Adding</span> : '+ Add'}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* ---------- Right bill card ---------- */}
          <aside className="animate-fade-up lg:sticky lg:top-[81px]" style={{ animationDelay: '140ms' }}>
            <section className="relative rounded-[1.4rem] border p-4 shadow-card sm:p-5"
              style={{ background: surface, borderColor: border }} aria-label="Bill details">
              <div className="kolam-bg pointer-events-none absolute right-0 top-0 h-28 w-28 opacity-80" aria-hidden="true" />
              <h2 className="relative font-display text-xl font-extrabold" style={{ color: ink }}>Bill details</h2>
              <div className="relative mt-3 space-y-2 text-sm">
                <BillRow label="Item subtotal" value={`₹${bill.itemSubtotal}`} />
                <BillRow label="Delivery fee"
                  value={deliveryFee === 0
                    ? <><span className="font-display font-bold" style={{ color: accent }}>FREE</span>{' '}
                        <s style={{ color: muted }}>₹{bill.freeDeliveryUnlocked ? 29 : bill.deliveryFee}</s></>
                    : `₹${deliveryFee}`} />
                <BillRow label="GST (5%)" value={`₹${bill.gst}`} />
                <BillRow label="Platform fee" value={`₹${bill.platformFee}`} />
                {tip > 0 && <BillRow label="Delivery partner tip" value={`₹${tip}`} />}
              </div>

              {coupon && (
                <div className="animate-pop relative mt-3 flex items-center justify-between rounded-2xl px-4 py-2.5"
                  style={{ background: 'rgb(var(--suvai-accent-soft))' }}>
                  <span className="flex items-center gap-2.5">
                    <span style={{ color: accent }}><Icon d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 1 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 1 0 0-4Z M13 6v2m0 3v2m0 3v2" size={20} /></span>
                    <span>
                      <span className="block font-display font-bold" style={{ color: ink }}>{coupon.code}</span>
                      <span className="block text-xs" style={{ color: muted }}>Coupon applied</span>
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-display font-extrabold" style={{ color: accent }}>
                      − ₹{coupon.discountType === 'FREE_DELIVERY' ? bill.deliveryFee : coupon.discount}
                    </span>
                    <button onClick={removeCoupon} aria-label="Remove coupon"
                      className="flex h-6 w-6 items-center justify-center rounded-full transition hover:opacity-70"
                      style={{ color: muted }}><Icon d="M6 6l12 12M18 6L6 18" size={13} sw={2.5} /></button>
                  </span>
                </div>
              )}

              <div className="relative mt-3 flex items-baseline justify-between border-t border-dashed pt-3" style={{ borderColor: border }}>
                <span className="font-display text-lg font-bold" style={{ color: ink }}>To pay</span>
                <span className="font-display text-2xl font-extrabold leading-none" style={{ color: ink }}>₹{total}</span>
              </div>
              {savings > 0 && (
                <div className="relative mt-2 flex items-center justify-center gap-2 rounded-full px-4 py-1.5 text-sm font-bold"
                  style={{ background: 'rgb(var(--suvai-accent-soft))', color: accent }}>
                  <Icon d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16Z M4 20C7 14 12 9 18 6" size={15} />
                  You saved ₹{savings} on this order
                </div>
              )}

              {!coupon && couponOptions.filter((c) => c.eligible).slice(0, 2).length > 0 && (
                <div className="relative mt-3 flex flex-wrap gap-2">
                  {couponOptions.filter((c) => c.eligible).slice(0, 2).map((c) => (
                    <button key={c.code} disabled={couponBusy} onClick={() => void applyCoupon(c.code)}
                      className="rounded-xl border border-dashed px-3 py-2 text-left transition hover:opacity-80 active:scale-[0.98]"
                      style={{ borderColor: gold, background: 'rgb(var(--suvai-cream))' }}>
                      <span className="block font-display text-sm font-bold" style={{ color: primary }}>{c.code}</span>
                      <span className="block text-[11px]" style={{ color: muted }}>{c.description}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="relative mt-3 flex items-center gap-2 rounded-2xl border px-4 py-1"
                style={{ borderColor: border, background: 'rgb(var(--suvai-cream))' }}>
                <span style={{ color: gold }}>
                  <Icon d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 1 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 1 0 0-4Z" size={19} />
                </span>
                <input value={couponInput} onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => { if (e.key === 'Enter') void applyCoupon(couponInput); }}
                  placeholder="Have a coupon code?" aria-label="Coupon code"
                  className="min-w-0 flex-1 bg-transparent py-2 text-[15px] uppercase outline-none placeholder:normal-case"
                  style={{ color: ink }} />
                <button disabled={couponBusy} onClick={() => void applyCoupon(couponInput)}
                  className="shrink-0 font-display font-semibold transition hover:opacity-75 active:scale-95" style={{ color: accent }}>
                  {couponBusy ? <SuvaiSpinner size={18} tone="gold" label="Applying…" /> : 'Apply'}
                </button>
              </div>
              {couponMsg && (
                <p className={`animate-pop relative mt-2 text-sm font-semibold ${couponMsgFading ? 'toast-fading' : ''}`} style={{ color: accent }}>{couponMsg}</p>
              )}

              <div className="relative mt-3.5">
                <p className="font-display text-[15px] font-bold" style={{ color: ink }}>Add a tip for your delivery partner</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {[20, 30, 50].map((t) => (
                    <button key={t} onClick={() => { setTip(tip === t ? 0 : t); setCustomTip(''); }} aria-pressed={tip === t}
                      className="rounded-full border px-4 py-1.5 font-display text-sm font-semibold transition active:scale-95"
                      style={tip === t
                        ? { background: DEEP, borderColor: DEEP, color: CREAM }
                        : { borderColor: border, color: ink, background: surface }}>
                      ₹{t}
                    </button>
                  ))}
                  <input type="number" min={0} placeholder="Custom" value={customTip} aria-label="Custom tip"
                    onChange={(e) => { setCustomTip(e.target.value); setTip(Math.max(0, Number(e.target.value) || 0)); }}
                    className="w-[92px] rounded-full border px-3.5 py-1.5 font-display text-sm font-semibold outline-none focus:border-suvai-gold"
                    style={{ borderColor: border, background: surface, color: ink }} />
                </div>
                <p className="mt-1.5 text-xs" style={{ color: muted }}>100% goes to your delivery partner</p>
              </div>

              <button onClick={onCheckout}
                className="btn-deep relative mt-4 flex w-full items-center justify-between rounded-full px-6 py-3.5 font-display text-base font-semibold shadow-lg transition hover:brightness-125 active:scale-[0.99]">
                <span>Proceed to checkout</span>
                <span className="flex items-center gap-2">₹{total} <Icon d="M5 12h14 M13 6l6 6-6 6" size={18} /></span>
              </button>
              <p className="relative mt-2 flex items-center justify-center gap-1.5 text-[13px] font-medium" style={{ color: muted }}>
                <Icon d="M7 11V8a5 5 0 0 1 10 0v3 M5 11h14v10H5Z" size={14} /> 100% Secure Payments
              </p>
              <button onClick={clearAll}
                className="relative mx-auto mt-2 flex items-center gap-1.5 py-1 font-display text-sm font-semibold transition hover:opacity-75"
                style={{ color: primary }}>
                <Icon d="M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6m4-6v6" size={16} /> Clear cart
              </button>
              <p className="font-script relative mt-1 text-center text-lg" style={{ color: primary }}>suvai with love</p>
            </section>
          </aside>
        </div>
      </div>

      {/* Mobile sticky checkout bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 px-4 pb-4 lg:hidden">
        <button onClick={onCheckout}
          className="btn-deep animate-fade-up mx-auto flex w-full max-w-2xl items-center justify-between rounded-full px-6 py-4 font-display text-base font-semibold shadow-2xl transition active:scale-[0.99]">
          <span>Proceed to checkout</span>
          <span className="flex items-center gap-2">₹{total} <Icon d="M5 12h14 M13 6l6 6-6 6" size={18} /></span>
        </button>
      </div>
    </div>
  );
}

function BillRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline">
      <span style={{ color: muted }}>{label}</span>
      <span className="mx-2.5 flex-1 border-b border-dotted" style={{ borderColor: border }} aria-hidden="true" />
      <span className="font-semibold" style={{ color: ink }}>{value}</span>
    </div>
  );
}
