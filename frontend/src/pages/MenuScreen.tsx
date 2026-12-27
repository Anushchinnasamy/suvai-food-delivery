import { useEffect, useMemo, useRef, useState } from 'react';
import { localImage } from '../utils/images';
import { deliveryTimeLabel } from '../utils/format';
import { matchesSearchQuery } from '../utils/searchNormalize';
import { api, ApiClientError, currentUser } from '../api/client';
import type { DishView, FavouriteView, MenuView } from '../api/types';
import { ScrollRow } from '../components/ScrollRow';
import { SmartImage, SuvaiSpinner } from '../components/Spinner';
import {
  NutritionBadges, NutritionFilters, EMPTY_NUTRITION_FILTERS,
  matchesNutrition, type NutritionFilterState,
} from '../components/Nutrition';

/**
 * Hybrid menu page (Design A hero + Design B body):
 * cinematic banner + floating info card, left sticky category rail
 * with counts/scroll-spy + Veg/Bestseller toggles, centre dish list,
 * right sticky live cart card. Mobile: swipeable category pills and a
 * floating cart bar. Heritage light/dark via --suvai-* variables;
 * critical colours are inline var() styles so a stale Tailwind
 * config can never produce invisible text.
 */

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
const HeartIcon = ({ filled }: { filled: boolean }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill={filled ? '#E86A33' : 'none'}
    stroke={filled ? '#E86A33' : 'currentColor'} strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">
    <path d="M19.8 5.1a5 5 0 0 0-7.1 0L12 5.8l-.7-.7a5 5 0 1 0-7.1 7.1l7.8 7.8 7.8-7.8a5 5 0 0 0 0-7.1z" />
  </svg>
);

function Toggle({ on, onClick, label, icon }: {
  on: boolean; onClick: () => void; label: string; icon: React.ReactNode;
}) {
  return (
    <button onClick={onClick} aria-pressed={on}
      className="flex w-full items-center justify-between gap-2 rounded-xl px-2 py-2 text-left transition hover:opacity-90">
      <span className="flex items-center gap-2 text-sm font-semibold" style={{ color: ink }}>
        {icon}{label}
      </span>
      <span className="relative h-6 w-11 shrink-0 rounded-full transition-colors"
        style={{ background: on ? accent : 'rgb(var(--suvai-muted) / 0.35)' }}>
        <span className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
          style={{ left: on ? 22 : 2 }} />
      </span>
    </button>
  );
}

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

export function MenuScreen({ restaurantId, onBack, quantities, onQty, onViewCart, cartCount, cartTotal, loggedIn, busyDishId }: {
  restaurantId: number;
  onBack: () => void;
  quantities: Record<number, number>;
  onQty: (dish: DishView, restaurant: MenuView['restaurant'], delta: number) => void;
  onViewCart: () => void;
  cartCount: number;
  cartTotal: number;
  loggedIn: boolean;
  busyDishId: number | null;
}) {
  const [menu, setMenu] = useState<MenuView | null>(null);
  const [search, setSearch] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [nutrition, setNutrition] = useState<NutritionFilterState>(EMPTY_NUTRITION_FILTERS);
  const [bestsellerOnly, setBestsellerOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('Recommended');
  const [isFav, setIsFav] = useState(false);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const spyLock = useRef(0);

  useEffect(() => {
    api.get<MenuView>(`/api/v1/catalog/restaurants/${restaurantId}/menu`)
      .then((m) => { setMenu(m); setActiveCategory('Recommended'); })
      .catch((e) => setError(e instanceof ApiClientError ? e.message : 'Could not load menu'));
    if (!currentUser()) {
      try {
        const favs: number[] = JSON.parse(localStorage.getItem('suvai.favourites') ?? '[]');
        setIsFav(favs.includes(restaurantId));
      } catch { /* guest */ }
    } else {
      // Logged in: only this user's backend favourites count.
      setIsFav(false);
      api.getFresh<FavouriteView[]>('/api/v1/profile/favourites')
        .then((list) => setIsFav(list.some((f) => f.restaurantId === restaurantId)))
        .catch(() => setIsFav(false));
    }
  }, [restaurantId]);

  function toggleFavourite() {
    if (!menu) return;
    const next = !isFav;
    setIsFav(next);
    if (!currentUser()) {
      try {
        const favs: number[] = JSON.parse(localStorage.getItem('suvai.favourites') ?? '[]');
        localStorage.setItem('suvai.favourites',
          JSON.stringify(next ? [...new Set([...favs, restaurantId])] : favs.filter((id) => id !== restaurantId)));
      } catch { /* ignore */ }
    }
    (next
      ? api.post(`/api/v1/profile/favourites/${restaurantId}`, { name: menu.restaurant.name })
      : api.delete(`/api/v1/profile/favourites/${restaurantId}`)).catch(() => { /* guest */ });
  }

  const dishes = useMemo(() => {
    if (!menu) return [];
    return menu.dishes.filter((d) =>
      (!vegOnly || d.veg)
      && matchesNutrition(d, nutrition)
      && (!bestsellerOnly || d.bestseller)
      && matchesSearchQuery(`${d.name} ${d.category} ${d.description ?? ''}`, search));
  }, [menu, search, vegOnly, bestsellerOnly, nutrition]);

  const recommended = useMemo(() => {
    const best = dishes.filter((d) => d.bestseller);
    return (best.length ? best : [...dishes].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))).slice(0, 12);
  }, [dishes]);

  const categories = useMemo(() => {
    if (!menu) return [];
    const present = [...new Set(dishes.map((d) => d.category))];
    const ordered = menu.categories.filter((c) => present.includes(c));
    return [...ordered, ...present.filter((c) => !ordered.includes(c))];
  }, [menu, dishes]);

  const sections = useMemo(() => [
    ...(recommended.length ? [{ name: 'Recommended', items: recommended }] : []),
    ...categories.map((c) => ({ name: c, items: dishes.filter((d) => d.category === c) })),
  ], [recommended, categories, dishes]);

  /* Scroll-spy: highlight the section nearest the top of the viewport. */
  useEffect(() => {
    const els = sections.map((s) => sectionRefs.current[s.name]).filter(Boolean) as HTMLElement[];
    if (!els.length || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (Date.now() < spyLock.current) return;
      const visible = entries.filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActiveCategory((visible.target as HTMLElement).dataset.section ?? '');
    }, { rootMargin: '-90px 0px -65% 0px' });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections]);

  function scrollToCategory(category: string) {
    setActiveCategory(category);
    spyLock.current = Date.now() + 900;
    sectionRefs.current[category]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (error) {
    return (
      <div className="min-h-dvh px-5 py-8" style={{ background: 'rgb(var(--suvai-cream))' }}>
        <button onClick={onBack} className="font-semibold" style={{ color: primary }}>← Back</button>
        <div className="tone-danger mt-6 rounded-card px-4 py-4 font-medium">{error}</div>
      </div>
    );
  }
  if (!menu) {
    return (
      <div className="mx-auto min-h-dvh max-w-[1400px] px-4 py-6">
        <div className="skeleton flex h-80 items-center justify-center rounded-[2rem]"><SuvaiSpinner size={52} tone="gold" label="Loading menu…" /></div>
        <div className="skeleton mx-6 -mt-12 h-24 rounded-3xl" />
        <div className="mt-8 grid gap-6 lg:grid-cols-[240px_1fr_320px]">
          <div className="skeleton hidden h-96 rounded-3xl lg:block" />
          <div className="space-y-4">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-40 rounded-3xl" />)}</div>
          <div className="skeleton hidden h-80 rounded-3xl lg:block" />
        </div>
      </div>
    );
  }

  const r = menu.restaurant;
  const freeDelivery = cartTotal >= 299;
  const deliveryFee = cartCount === 0 || freeDelivery ? 0 : 29;
  const toFree = Math.max(0, 299 - cartTotal);
  const cartLines = menu.dishes
    .filter((d) => (quantities[d.id] ?? 0) > 0)
    .map((d) => ({ dish: d, qty: quantities[d.id] }));

  const qtyControl = (dish: DishView, big = false) => {
    const qty = quantities[dish.id] ?? 0;
    const busy = busyDishId === dish.id;
    if (!loggedIn) {
      return (
        <button onClick={() => onQty(dish, r, 1)} aria-label={`Login to add ${dish.name} to cart`}
          className={`btn-deep rounded-full font-bold shadow-lg transition hover:brightness-125 active:scale-95 ${big ? 'px-6 py-2' : 'px-4 py-1.5 text-[13px]'}`}>
          LOGIN TO ADD
        </button>
      );
    }
    if (qty === 0) {
      return (
        <button onClick={() => onQty(dish, r, 1)} disabled={busy} aria-label={`Add ${dish.name}`}
          className={`btn-deep inline-flex items-center gap-2 rounded-full font-bold shadow-lg transition hover:brightness-125 active:scale-95 disabled:opacity-80 ${big ? 'px-7 py-2' : 'px-6 py-1.5'}`}>
          {busy ? <><SuvaiSpinner size={20} tone="cream" />ADDING</> : <>ADD <span aria-hidden="true">+</span></>}
        </button>
      );
    }
    return (
      <div className="animate-pop btn-deep flex items-center gap-3 rounded-full px-3 py-1.5 font-bold shadow-lg" aria-busy={busy}>
        <button onClick={() => onQty(dish, r, -1)} disabled={busy} aria-label={`Remove one ${dish.name}`}
          className="flex h-6 w-6 items-center justify-center rounded-full text-lg leading-none transition hover:bg-white/20 disabled:opacity-60">−</button>
        <span className="flex min-w-5 items-center justify-center text-center">
          {busy ? <SuvaiSpinner size={19} tone="cream" /> : qty}
        </span>
        <button onClick={() => onQty(dish, r, 1)} disabled={busy} aria-label={`Add one ${dish.name}`}
          className="flex h-6 w-6 items-center justify-center rounded-full text-lg leading-none transition hover:bg-white/20 disabled:opacity-60">+</button>
      </div>
    );
  };

  const dishCard = (dish: DishView, section: string) => (
    <article key={`${section}-${dish.id}`}
      className="relative flex gap-4 overflow-hidden rounded-3xl p-4 sm:gap-5"
      style={{ background: surface, border: `1px solid ${border}`, boxShadow: 'var(--suvai-shadow-card)' }}>
      {dish.bestseller && (
        <span className="absolute left-0 top-3 z-10 rounded-r-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white"
          style={{ background: 'linear-gradient(90deg,#B5441A,#E86A33)' }}>Bestseller</span>
      )}
      <div className="min-w-0 flex-1 pt-4">
        <div className="flex items-start gap-2">
          <VegMark veg={dish.veg} />
          <h3 className="text-base font-bold leading-snug sm:text-lg" style={{ color: ink }}>{dish.name}</h3>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {dish.rating != null && (
            <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold text-white"
              style={{ background: '#176B34' }}><StarIcon />{dish.rating.toFixed(1)}</span>
          )}
          <span className="font-display text-base font-bold" style={{ color: ink }}>₹{dish.price}</span>
        </div>
        <div className="mt-1.5 empty:hidden"><NutritionBadges dish={dish} /></div>
        {dish.description && (
          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed" style={{ color: muted }}>{dish.description}</p>
        )}
      </div>
      <div className="flex w-32 shrink-0 flex-col items-center sm:w-44">
        <div className="h-28 w-full overflow-hidden rounded-2xl sm:h-32" style={{ border: `1px solid ${border}` }}>
          <SmartImage src={localImage(dish.imageUrl, dish.name)} alt={dish.name}
            className="h-full w-full object-cover" />
        </div>
        <div className="-mt-4">{qtyControl(dish)}</div>
      </div>
    </article>
  );

  const cartCard = (
    <div className="rounded-3xl p-5"
      style={{ background: surface, border: `1px solid ${border}`, boxShadow: 'var(--suvai-shadow-card)' }}>
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-xl font-extrabold" style={{ color: ink }}>
          Your cart
          <span style={{ color: primary }}><Icon d="M6 7h15l-1.5 9h-12z M6 7L5 3H2 M9 20a1 1 0 1 0 0-.01 M18 20a1 1 0 1 0 0-.01" size={20} /></span>
        </h2>
        {cartCount > 0 && (
          <span className="rounded-full px-2.5 py-0.5 text-xs font-bold"
            style={{ background: 'rgb(var(--suvai-gold) / 0.18)', color: gold }}>
            {cartCount} item{cartCount > 1 ? 's' : ''}
          </span>
        )}
      </div>

      {cartCount === 0 ? (
        <div className="py-8 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full"
            style={{ background: 'rgb(var(--suvai-accent-soft))', color: accent }}>
            <Icon d="M6 7h15l-1.5 9h-12z M6 7L5 3H2 M9 20a1 1 0 1 0 0-.01 M18 20a1 1 0 1 0 0-.01" size={28} />
          </div>
          <p className="font-display mt-3 font-bold" style={{ color: ink }}>Your cart is empty</p>
          <p className="mt-1 text-sm" style={{ color: muted }}>Add something delicious from the menu.</p>
          <p className="font-script mt-3 text-lg" style={{ color: primary }}>served hot, always</p>
        </div>
      ) : (
        <>
          <div className="mt-4 max-h-72 space-y-3 overflow-y-auto pr-1">
            {cartLines.length > 0 ? cartLines.map(({ dish, qty }) => (
              <div key={dish.id} className="flex items-center gap-3">
                <img src={localImage(dish.imageUrl, dish.name)} alt="" loading="lazy"
                  className="h-12 w-12 shrink-0 rounded-xl object-cover" style={{ border: `1px solid ${border}` }} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <VegMark veg={dish.veg} />
                    <span className="truncate text-sm font-bold" style={{ color: ink }}>{dish.name}</span>
                  </div>
                  <div className="text-xs" style={{ color: muted }}>₹{dish.price} each</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => onQty(dish, r, -1)} disabled={busyDishId === dish.id} aria-label={`Remove one ${dish.name}`}
                    className="flex h-6 w-6 items-center justify-center rounded-full font-bold transition hover:brightness-110 disabled:opacity-60"
                    style={{ border: `1px solid ${border}`, color: ink, background: surface }}>−</button>
                  <span className="flex min-w-5 items-center justify-center text-center text-sm font-bold" style={{ color: ink }}>
                    {busyDishId === dish.id ? <SuvaiSpinner size={18} tone="gold" /> : qty}
                  </span>
                  <button onClick={() => onQty(dish, r, 1)} disabled={busyDishId === dish.id} aria-label={`Add one ${dish.name}`}
                    className="btn-deep flex h-6 w-6 items-center justify-center rounded-full font-bold transition hover:brightness-125 disabled:opacity-60">+</button>
                </div>
                <span className="w-14 text-right text-sm font-bold" style={{ color: ink }}>₹{dish.price * qty}</span>
              </div>
            )) : (
              <p className="text-sm" style={{ color: muted }}>
                {cartCount} item{cartCount > 1 ? 's' : ''} from another restaurant — open the cart to review.
              </p>
            )}
          </div>

          <div className="mt-4 border-t border-dashed pt-4" style={{ borderColor: border }}>
            <div className="flex justify-between text-sm" style={{ color: muted }}>
              <span>Item total</span><span style={{ color: ink }}>₹{cartTotal}</span>
            </div>
            <div className="mt-1.5 flex justify-between text-sm" style={{ color: muted }}>
              <span>Delivery</span>
              {freeDelivery
                ? <span className="font-bold" style={{ color: accent }}>FREE</span>
                : <span style={{ color: ink }}>₹{deliveryFee}</span>}
            </div>
            {!freeDelivery && (
              <>
                <p className="mt-2 text-xs font-semibold" style={{ color: primary }}>
                  Add ₹{toFree} more for FREE delivery
                </p>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'rgb(var(--suvai-gold) / 0.25)' }}>
                  <div className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, (cartTotal / 299) * 100)}%`, background: 'linear-gradient(90deg,#B5441A,#D9A441)' }} />
                </div>
              </>
            )}
            <div className="mt-3 flex items-baseline justify-between">
              <span className="font-display font-bold" style={{ color: ink }}>To pay</span>
              <span className="font-display text-2xl font-extrabold" style={{ color: ink }}>₹{cartTotal + deliveryFee}</span>
            </div>
            <p className="text-right text-[11px]" style={{ color: muted }}>Taxes & fees calculated at checkout</p>
          </div>

          <button onClick={onViewCart}
            className="btn-deep mt-4 w-full rounded-full py-3.5 text-base font-bold shadow-lg transition hover:brightness-125 active:scale-[0.98]">
            Checkout →
          </button>
          {freeDelivery && (
            <p className="mt-2.5 flex items-center justify-center gap-1.5 text-sm font-semibold" style={{ color: accent }}>
              <Icon d="M20 6L9 17l-5-5" size={15} sw={3} /> Free delivery applied
            </p>
          )}
          <p className="font-script mt-1 text-center text-base" style={{ color: primary }}>suvai with love</p>
        </>
      )}
    </div>
  );

  return (
    <div className="kolam-bg min-h-dvh pb-28 lg:pb-16" style={{ color: ink }}>
      <div className="mx-auto max-w-[1400px] px-3 pt-3 sm:px-5 sm:pt-5">
        {/* ---- Design A hero ---- */}
        <header className="animate-fade-up relative overflow-hidden rounded-[2rem] shadow-2xl">
          <img src={localImage(r.imageUrl, r.name)} alt={r.name}
            className="h-[340px] w-full object-cover md:h-[430px]" />
          <div className="absolute inset-0" style={{
            background: 'linear-gradient(90deg, rgba(10,38,22,.94) 0%, rgba(10,38,22,.78) 42%, rgba(10,38,22,.18) 72%, rgba(10,38,22,.05) 100%), linear-gradient(to top, rgba(10,38,22,.75), transparent 55%)',
          }} />
          <button onClick={onBack} aria-label="Back to restaurants"
            className="absolute left-4 top-4 flex h-11 w-11 items-center justify-center rounded-full text-white shadow-lg backdrop-blur transition hover:scale-105 active:scale-95"
            style={{ background: 'rgba(16,32,24,.45)', border: '1px solid rgba(255,243,226,.45)' }}>
            <Icon d="M19 12H5 M11 6l-6 6 6 6" size={20} />
          </button>
          <button onClick={toggleFavourite} aria-label={isFav ? 'Remove from favourites' : 'Add to favourites'}
            aria-pressed={isFav}
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full text-white shadow-lg backdrop-blur transition hover:scale-105 active:scale-95"
            style={{ background: 'rgba(16,32,24,.45)', border: '1px solid rgba(255,243,226,.45)' }}>
            <HeartIcon filled={isFav} />
          </button>
          <div className="stagger absolute bottom-16 left-5 right-5 sm:left-8 md:bottom-20">
            <p className="text-[11px] font-bold uppercase tracking-[0.28em] sm:text-xs" style={{ color: '#F0CD82' }}>
              — {r.area} · Chennai —
            </p>
            <h1 className="mt-2 max-w-2xl text-4xl font-extrabold leading-[1.05] sm:text-5xl md:text-6xl" style={{ color: CREAM }}>
              {r.name}
            </h1>
            <p className="mt-2.5 text-sm sm:text-base" style={{ color: 'rgba(255,243,226,.92)' }}>
              {r.cuisines} · {r.area}
              {r.pureVeg && <span className="ml-2 rounded-full bg-[#176B34] px-2 py-0.5 text-xs font-bold text-white">Pure Veg</span>}
            </p>
          </div>
        </header>

        {/* Floating info card */}
        <div className="animate-fade-up relative z-10 mx-2 -mt-12 flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-3xl px-5 py-4 sm:mx-6"
          style={{ background: surface, border: `1px solid ${border}`, boxShadow: '0 24px 50px rgba(60,40,10,.22)' }}>
          <span className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-display text-base font-extrabold text-white"
            style={{ background: '#176B34' }}><StarIcon size={15} />{r.rating.toFixed(1)}</span>
          <span className="text-sm" style={{ color: muted }}>{r.ratingCount}+ ratings</span>
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: ink }}>
            <span style={{ color: gold }}><Icon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2" size={16} /></span>
            {deliveryTimeLabel(r.deliveryTime)}
          </span>
          <span className="inline-flex items-center gap-1.5 text-sm" style={{ color: muted }}>
            <span style={{ color: gold }}><Icon d="M12 21s-7-5.5-7-11a7 7 0 1 1 14 0c0 5.5-7 11-7 11z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" size={16} /></span>
            {r.distanceKm} km away
          </span>
          <span className="text-sm" style={{ color: muted }}>₹{r.costForTwo} for two</span>
          {r.offerText && (
            <span className="inline-flex items-center gap-2 text-sm font-bold sm:ml-auto" style={{ color: primary }}>
              <span className="flex h-8 w-8 items-center justify-center rounded-full"
                style={{ background: 'rgb(var(--suvai-primary) / 0.12)' }}>
                <Icon d="M20.6 13.4L11 3.8A2 2 0 0 0 9.6 3.2H4a1 1 0 0 0-1 1v5.6c0 .5.2 1 .6 1.4l9.6 9.6a2 2 0 0 0 2.8 0l4.6-4.6a2 2 0 0 0 0-2.8z M7.5 7.5h.01" size={16} />
              </span>
              {r.offerText}
            </span>
          )}
          <span className="flex flex-col gap-0.5 text-sm">
            <span className="inline-flex items-center gap-1.5 font-bold" style={{ color: r.openNow ? accent : primary }}>
              <span className={`h-2 w-2 rounded-full ${r.openNow ? 'animate-pulse' : ''}`}
                style={{ background: r.openNow ? '#2E9E57' : '#B91C1C' }} />
              {r.openNow ? 'Open now' : 'Closed now'}
            </span>
            <span className="inline-flex items-center gap-1.5" style={{ color: muted }}>
              <span style={{ color: accent }}><Icon d="M5 17a2 2 0 1 0 0-.01 M17 17a2 2 0 1 0 0-.01 M3 17h2l1.5-7H14l2 5h3l1.5-3H17 M6.5 10L5 6H2.5" size={16} /></span>
              Free delivery ₹299+
            </span>
          </span>
        </div>

        {/* ---- Design B body ---- */}
        <div className="mt-7 grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)_320px]">
          {/* Left rail (desktop) */}
          <aside className="sticky top-[81px] hidden max-h-[calc(100dvh-97px)] overflow-y-auto rounded-3xl p-3 lg:block"
            style={{ background: surface, border: `1px solid ${border}`, boxShadow: 'var(--suvai-shadow-card)' }}>
            <nav aria-label="Menu categories" className="space-y-1">
              {sections.map((s) => {
                const active = activeCategory === s.name;
                return (
                  <button key={s.name} onClick={() => scrollToCategory(s.name)}
                    aria-current={active ? 'true' : undefined}
                    className="flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-sm font-semibold transition active:scale-[0.98]"
                    style={active
                      ? { background: DEEP, color: CREAM, boxShadow: '0 10px 24px rgba(18,74,42,.35)' }
                      : { color: ink }}>
                    <span className="flex items-center gap-2">
                      {s.name === 'Recommended' && (
                        <span style={{ color: active ? '#F0CD82' : primary }}>
                          <Icon d="M12 3c1 3-2 4-2 7a4 4 0 0 0 8 0c0-1-.5-2-1-3 2 1 3 3 3 5a8 8 0 1 1-16 0c0-4 4-6 5-9 1 1 2 2 2 4 1-1 1-3 1-4z" size={16} />
                        </span>
                      )}
                      {s.name}
                    </span>
                    <span className="rounded-full px-2 py-0.5 text-xs font-bold"
                      style={active
                        ? { background: '#D9A441', color: '#1B3A28' }
                        : { background: 'rgb(var(--suvai-gold) / 0.16)', color: gold }}>
                      {s.items.length}
                    </span>
                  </button>
                );
              })}
            </nav>
            <div className="mt-3 border-t border-dashed px-1 pt-3" style={{ borderColor: border }}>
              <Toggle on={vegOnly} onClick={() => setVegOnly(!vegOnly)} label="Veg only"
                icon={<VegMark veg />} />
              <Toggle on={bestsellerOnly} onClick={() => setBestsellerOnly(!bestsellerOnly)} label="Bestseller"
                icon={<span style={{ color: gold }}><StarIcon size={16} /></span>} />
              <p className="font-script px-2 pb-1 pt-1 text-base" style={{ color: primary }}>pure veg · fresh daily</p>
            </div>
          </aside>

          {/* Centre list */}
          <main className="min-w-0">
            <div className="sticky top-[65px] z-40 rounded-b-3xl p-2 shadow-[0_18px_30px_-18px_rgba(60,40,10,.45)]"
              style={{ background: 'rgb(var(--suvai-cream))', border: `1px solid ${border}`, borderTop: 'none' }}>
              <div className="flex items-center gap-2">
                <label className="flex flex-1 items-center gap-2.5 rounded-full px-4 py-2.5"
                  style={{ background: surface, border: `1px solid ${border}` }}>
                  <span style={{ color: muted }}><Icon d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3" size={18} /></span>
                  <input value={search} onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search in menu" aria-label="Search in menu"
                    className="w-full bg-transparent text-sm outline-none" style={{ color: ink }} />
                  {search && (
                    <button onClick={() => setSearch('')} aria-label="Clear search"
                      className="font-bold" style={{ color: muted }}>✕</button>
                  )}
                </label>
                <button onClick={() => setVegOnly(!vegOnly)} aria-pressed={vegOnly}
                  className="flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2.5 text-sm font-semibold transition active:scale-95 lg:hidden"
                  style={vegOnly
                    ? { background: 'rgb(var(--suvai-accent-soft))', border: `1.5px solid ${accent}`, color: accent }
                    : { background: surface, border: `1px solid ${border}`, color: ink }}>
                  <VegMark veg /> Veg
                </button>
                <button onClick={() => setBestsellerOnly(!bestsellerOnly)} aria-pressed={bestsellerOnly}
                  className="hidden shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2.5 text-sm font-semibold transition active:scale-95 sm:flex lg:hidden"
                  style={bestsellerOnly
                    ? { background: 'rgb(var(--suvai-gold) / 0.18)', border: `1.5px solid ${gold}`, color: gold }
                    : { background: surface, border: `1px solid ${border}`, color: ink }}>
                  <StarIcon size={14} /> Bestseller
                </button>
              </div>
              <div className="mt-1.5 px-1">
                <NutritionFilters value={nutrition} onChange={setNutrition} />
              </div>
              {/* Mobile category pills with swipe arrows */}
              <div className="mt-2 lg:hidden">
                <ScrollRow label="Menu categories" resetKey={sections.length}>
                  <div className="flex gap-2 px-1 py-1">
                    {sections.map((s) => {
                      const active = activeCategory === s.name;
                      return (
                        <button key={s.name} onClick={() => scrollToCategory(s.name)}
                          className="shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition active:scale-95"
                          style={active
                            ? { background: DEEP, color: CREAM }
                            : { background: surface, border: `1px solid ${border}`, color: ink }}>
                          {s.name} <span className="opacity-70">{s.items.length}</span>
                        </button>
                      );
                    })}
                  </div>
                </ScrollRow>
              </div>
            </div>

            {sections.map((s) => (
              <section key={s.name} data-section={s.name}
                ref={(el) => { sectionRefs.current[s.name] = el; }}
                className="scroll-mt-[215px] pt-7 lg:scroll-mt-[155px]">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-1">
                  <h2 className="text-2xl font-extrabold" style={{ color: ink }}>{s.name}</h2>
                  <span className="text-sm font-semibold" style={{ color: muted }}>{s.items.length} items</span>
                  {s.name === 'Recommended' && (
                    <span className="font-script text-2xl" style={{ color: primary }}>served hot</span>
                  )}
                </div>
                <div className="stagger mt-4 space-y-4">
                  {s.items.map((dish) => dishCard(dish, s.name))}
                </div>
              </section>
            ))}

            {dishes.length === 0 && (
              <div className="py-20 text-center">
                <p className="font-display text-lg font-bold" style={{ color: ink }}>No dishes match</p>
                <p className="mt-1 text-sm" style={{ color: muted }}>Try clearing search or filters.</p>
                <button onClick={() => { setSearch(''); setVegOnly(false); setBestsellerOnly(false); setNutrition(EMPTY_NUTRITION_FILTERS); }}
                  className="btn-deep mt-4 rounded-full px-5 py-2.5 font-bold transition hover:brightness-125">
                  Clear filters
                </button>
              </div>
            )}
          </main>

          {/* Right live cart (desktop) */}
          <aside className="sticky top-[81px] hidden lg:block">{cartCard}</aside>
        </div>
      </div>

      {/* Mobile floating cart bar */}
      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 px-4 pb-4 lg:hidden">
          <div className="animate-fade-up mx-auto max-w-2xl rounded-3xl px-5 py-3.5 text-white shadow-2xl"
            style={{ background: `linear-gradient(120deg, ${DEEP}, #176B34)`, border: '1px solid rgba(217,164,65,.5)' }}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-display font-extrabold">
                  {cartCount} item{cartCount > 1 ? 's' : ''} · ₹{cartTotal}
                </div>
                <div className="text-xs" style={{ color: 'rgba(255,243,226,.9)' }}>
                  {freeDelivery ? 'You unlocked FREE delivery' : `Add ₹${toFree} more for FREE delivery`}
                </div>
              </div>
              <button onClick={onViewCart}
                className="shrink-0 rounded-full px-5 py-2.5 font-bold transition active:scale-95"
                style={{ background: '#D9A441', color: '#1B3A28' }}>
                View cart →
              </button>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,.28)' }}>
              <div className="h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, (cartTotal / 299) * 100)}%`, background: '#F0CD82' }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
