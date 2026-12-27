import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiClientError, prefetchMenu, type UserView } from '../api/client';
import type { AddressView, AreaView, CategoryView, DishCardView, FavouriteView, MealContextView, MealTag, PageResponse, RestaurantView } from '../api/types';
import { BottomNav, type NavTab } from '../components/BottomNav';
import { localImage } from '../utils/images';
import { deliveryTimeLabel } from '../utils/format';
import { AppHeader } from '../components/AppHeader';
import { ScrollRow } from '../components/ScrollRow';
import { SmartImage, SuvaiSpinner } from '../components/Spinner';
import { MealIntelligenceBanner } from '../components/MealIntelligenceBanner';
import { VoiceSearchButton } from '../components/VoiceSearchButton';
import { normalizeSearchQuery } from '../utils/searchNormalize';
import {
  NutritionBadges, NutritionFilters, EMPTY_NUTRITION_FILTERS,
  applyNutritionParams, type NutritionFilterState,
} from '../components/Nutrition';


const SearchIcon = () => (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>);
const StarIcon = ({ size = 20 }: { size?: number }) => (<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/></svg>);
const ClockIcon = () => (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>);
const ScooterIcon = () => (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="5" cy="17" r="3"/><circle cx="19" cy="17" r="3"/><path d="M5 17h6l2-6h4"/><path d="M15 5h2l2 6"/></svg>);
const FlameIcon = () => (<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>);
const HeartIcon = ({ filled }: { filled: boolean }) => (<svg width="17" height="17" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7z"/></svg>);
const ArrowRightIcon = () => (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>);
const ChevronDownIcon = () => (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="m6 9 6 6 6-6"/></svg>);

const OFFERS = [
  { title: 'Flat ₹125 OFF', sub: 'On orders above ₹399', minOffer: 25, bg: 'from-[#124A2A] via-[#0E3A21] to-[#082A17]', img: '/images/dishes/dosa.jpg' },
  { title: '50% OFF up to ₹100', sub: 'On top-rated restaurants near you', minOffer: 50, bg: 'from-[#124A2A] via-[#0E3A21] to-[#082A17]', img: '/images/dishes/biryani-handi.jpg' },
  { title: '40% OFF up to ₹80', sub: 'Parotta, meals, biryani and more', minOffer: 40, bg: 'from-[#124A2A] via-[#0E3A21] to-[#082A17]', img: '/images/dishes/parotta.jpg' },
];

const CHIPS = [
  { label: 'Sort: Rating', sort: 'rating' },
  { label: 'Fastest delivery', sort: 'deliveryTime' },
  { label: 'Cost: Low to High', sort: 'costLow' },
  { label: 'Pure Veg', sort: 'veg' },
  { label: 'Offers', sort: 'offer' },
] as const;

/* ---------- Meal-time dish picks ---------- */
const MEAL_TABS: { meal: MealTag; label: string; picksLabel: string }[] = [
  { meal: 'BREAKFAST', label: 'Breakfast', picksLabel: 'Breakfast' },
  { meal: 'LUNCH', label: 'Lunch', picksLabel: 'Lunch' },
  { meal: 'SNACKS', label: 'Snacks', picksLabel: 'Snack' },
  { meal: 'DINNER', label: 'Dinner', picksLabel: 'Dinner' },
  { meal: 'DESSERTS', label: 'Desserts', picksLabel: 'Dessert' },
];

type VegFilter = 'all' | 'veg' | 'nonveg';

/** Greeting + default meal tab from the local clock. */
function detectMealTime(now = new Date()): { greeting: string; meal: MealTag } {
  const h = now.getHours();
  if (h >= 6 && h < 11) return { greeting: 'Good morning', meal: 'BREAKFAST' };
  if (h >= 11 && h < 15) return { greeting: 'Good afternoon', meal: 'LUNCH' };
  if (h >= 15 && h < 18) return { greeting: 'Good evening', meal: 'SNACKS' };
  if (h >= 18 && h < 23) return { greeting: 'Good evening', meal: 'DINNER' };
  return { greeting: 'Late night cravings', meal: 'DINNER' };
}

/**
 * Category / popular-chip → dish search inside the meal section.
 * `meals` are the slots the keyword makes sense in: the current tab is
 * kept when it is one of them, otherwise we switch to `fallback`.
 */
const CATEGORY_DISH_SEARCH: Record<string, { keyword: string; meals: MealTag[]; fallback: MealTag }> = {
  'Idli & Dosa': { keyword: 'dosa', meals: ['BREAKFAST', 'DINNER'], fallback: 'BREAKFAST' },
  Biryani: { keyword: 'biryani', meals: ['LUNCH', 'DINNER'], fallback: 'LUNCH' },
  Meals: { keyword: 'meals', meals: ['LUNCH', 'DINNER'], fallback: 'LUNCH' },
  Parotta: { keyword: 'parotta', meals: ['LUNCH', 'DINNER'], fallback: 'DINNER' },
  Tiffin: { keyword: 'tiffin', meals: ['BREAKFAST', 'SNACKS', 'DINNER'], fallback: 'BREAKFAST' },
  Snacks: { keyword: 'snacks', meals: ['SNACKS'], fallback: 'SNACKS' },
  Desserts: { keyword: 'desserts', meals: ['DESSERTS'], fallback: 'DESSERTS' },
  'Filter Coffee': { keyword: 'coffee', meals: ['BREAKFAST', 'SNACKS'], fallback: 'SNACKS' },
};

/**
 * Design 6 — South Indian Heritage home (light + dark matched):
 * kolam pattern, brass-ring sadhya hero, deep green / gold /
 * terracotta. All data/functionality unchanged. Guests can browse.
 */
export function HomeScreen({ user, onOpenRestaurant, onLogin, onNavigate, onNotifications, unread = 0, searchSignal = 0, cartCount = 0, onCart, onGroupOrder, savedAddresses = [], selectedAddressId = null, onSelectAddress }: {
  user: UserView | null;
  onOpenRestaurant: (id: number) => void;
  onLogin: () => void;
  onNavigate: (t: NavTab) => void;
  onNotifications?: () => void;
  unread?: number;
  searchSignal?: number;
  cartCount?: number;
  onCart?: () => void;
  onGroupOrder?: () => void;
  savedAddresses?: AddressView[];
  selectedAddressId?: number | null;
  onSelectAddress?: (id: number | null) => void;
}) {
  const [areas, setAreas] = useState<AreaView[]>([]);
  const [area, setArea] = useState<string>(() => localStorage.getItem('suvai.area') ?? '');
  const chooseArea = (name: string) => { setArea(name); if (name) localStorage.setItem('suvai.area', name); else localStorage.removeItem('suvai.area'); };
  const [categories, setCategories] = useState<CategoryView[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantView[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  const [chip, setChip] = useState<string>('rating');
  const [minOffer, setMinOffer] = useState<number | null>(null);
  const [offerIdx, setOfferIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Favourites are per-user: logged-in users get only their backend
  // list; guest local favourites never carry into an account.
  const [favourites, setFavourites] = useState<number[]>(() => {
    if (user) return [];
    try { return JSON.parse(localStorage.getItem('suvai.favourites') ?? '[]'); } catch { return []; }
  });
  useEffect(() => {
    if (!user) {
      try { setFavourites(JSON.parse(localStorage.getItem('suvai.favourites') ?? '[]')); }
      catch { setFavourites([]); }
      return;
    }
    let cancelled = false;
    api.getFresh<FavouriteView[]>('/api/v1/profile/favourites')
      .then((list) => { if (!cancelled) setFavourites(list.map((f) => f.restaurantId)); })
      .catch(() => { if (!cancelled) setFavourites([]); });
    return () => { cancelled = true; };
  }, [user]);
  const [tab, setTab] = useState('home');
  const [selectedCat, setSelectedCat] = useState('Biryani');
  // Meal-time dish picks: greeting/default tab from the local clock.
  const [mealTime] = useState(detectMealTime);
  const [meal, setMeal] = useState<MealTag>(mealTime.meal);
  const [vegFilter, setVegFilter] = useState<VegFilter>('all');
  const [dishSearch, setDishSearch] = useState('');
  const [dishes, setDishes] = useState<DishCardView[]>([]);
  const [dishesLoading, setDishesLoading] = useState(true);
  const [dishesError, setDishesError] = useState(false);
  const [dishRetry, setDishRetry] = useState(0);
  // Phase C: meal intelligence + nutrition filters
  const [fasting, setFasting] = useState(false);
  const [mealContext, setMealContext] = useState<MealContextView | null>(null);
  const [nutrition, setNutrition] = useState<NutritionFilterState>(EMPTY_NUTRITION_FILTERS);
  useEffect(() => {
    let cancelled = false;
    api.get<MealContextView>(`/api/v1/catalog/meal-context?fasting=${fasting}`)
      .then((ctx) => { if (!cancelled) setMealContext(ctx); })
      .catch(() => { if (!cancelled) setMealContext(null); });
    return () => { cancelled = true; };
  }, [fasting]);
  const applyRecommendedMeal = (raw: string) => {
    const key = raw.trim().toUpperCase();
    const map: Record<string, MealTag> = {
      BREAKFAST: 'BREAKFAST', TIFFIN: 'BREAKFAST', LUNCH: 'LUNCH',
      SNACKS: 'SNACKS', SNACK: 'SNACKS', EVENING: 'SNACKS',
      DINNER: 'DINNER', DESSERTS: 'DESSERTS', DESSERT: 'DESSERTS',
    };
    const next = map[key];
    if (next) {
      setMeal(next);
      document.getElementById('meal-picks')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searchSignal > 0) { window.scrollTo({ top: 0, behavior: 'smooth' }); searchRef.current?.focus(); }
  }, [searchSignal]);
  // Server-backed favourites when logged in (profile-service); local for guests.
  useEffect(() => {
    if (!user) return;
    api.get<FavouriteView[]>('/api/v1/profile/favourites')
      .then((list) => setFavourites(list.map((f) => f.restaurantId))).catch(() => {});
  }, [user]);

  useEffect(() => {
    api.get<AreaView[]>('/api/v1/catalog/areas').then(setAreas).catch(() => {});
    api.get<CategoryView[]>('/api/v1/catalog/categories').then(setCategories).catch(() => {});
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => setOfferIdx((i) => (i + 1) % OFFERS.length), 3500);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const buildParams = (a: string, size: number) => {
      const params = new URLSearchParams({ area: a, size: String(size) });
      const q = normalizeSearchQuery(debouncedSearch);
      if (q) params.set('search', q);
      if (chip === 'veg') params.set('vegOnly', 'true');
      else params.set('sort', chip);
      if (minOffer) params.set('offer', String(minOffer));
      return params;
    };
    const fetchArea = (a: string, size = 50) =>
      api.get<PageResponse<RestaurantView>>(`/api/v1/catalog/restaurants?${buildParams(a, size)}`).then((pg) => pg.items);
    const dedupeByName = (list: RestaurantView[]) => {
      const seen = new Set<string>();
      return list.filter((r) => (seen.has(r.name) ? false : (seen.add(r.name), true)));
    };
    // Blank location = all of Chennai in one request; only if that
    // comes back empty or fails (older backend) fall back to fanning
    // out per area and de-duplicating, as before.
    const fetchAllChennai = async (): Promise<RestaurantView[]> => {
      try {
        const items = await fetchArea('Chennai', 100);
        if (items.length > 0) return dedupeByName(items);
      } catch { /* fall through to the per-area fan-out */ }
      const lists = await Promise.all(
        (areas.length ? areas.map((a) => a.name) : ['Thoraipakkam']).map((a) => fetchArea(a)),
      );
      return dedupeByName(lists.flat());
    };
    (area ? fetchArea(area) : fetchAllChennai())
      .then((items) => { if (!cancelled) setRestaurants(items); })
      .catch((e) => { if (!cancelled) setError(e instanceof ApiClientError ? e.message : 'Could not load restaurants'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [area, areas, debouncedSearch, chip, minOffer]);

  // Meal-time dishes: one cross-restaurant feed, filtered by meal slot,
  // veg preference, the selected area (only when one is picked — blank
  // location means all of Chennai) and any category keyword search.
  useEffect(() => {
    let cancelled = false;
    setDishesLoading(true);
    setDishesError(false);
    const dishQuery = normalizeSearchQuery(dishSearch);
    // While searching, ignore the meal slot: "chicken biryani" said at
    // breakfast time must still find lunch/dinner biryani dishes.
    const params = new URLSearchParams({ limit: '120' });
    if (!dishQuery) params.set('meal', meal);
    if (vegFilter !== 'all') params.set('veg', String(vegFilter === 'veg'));
    if (area) params.set('area', area);
    if (dishQuery) params.set('search', dishQuery);
    if (fasting) params.set('fasting', 'true');
    applyNutritionParams(params, nutrition);
    api.get<DishCardView[] | PageResponse<DishCardView>>(`/api/v1/catalog/dishes?${params}`)
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : (data?.items ?? []);
        // Same dish from many kitchens: keep the first of each name.
        const seen = new Set<string>();
        setDishes(list
          .filter((d) => {
            const key = d.name.trim().toLowerCase();
            return seen.has(key) ? false : (seen.add(key), true);
          })
          .slice(0, 16));
      })
      .catch(() => { if (!cancelled) { setDishes([]); setDishesError(true); } })
      .finally(() => { if (!cancelled) setDishesLoading(false); });
    return () => { cancelled = true; };
  }, [meal, vegFilter, area, dishSearch, dishRetry, fasting, nutrition]);

  /** Point the meal section at a keyword and scroll it into view. */
  function goToDishSearch(keyword: string, meals: MealTag[], fallback: MealTag, categoryName?: string) {
    if (categoryName) setSelectedCat(categoryName);
    setDishSearch(keyword);
    if (!meals.includes(meal)) setMeal(fallback);
    document.getElementById('meal-picks')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function onCategoryClick(name: string) {
    const mapped = CATEGORY_DISH_SEARCH[name];
    if (mapped) goToDishSearch(mapped.keyword, mapped.meals, mapped.fallback, name);
    else goToDishSearch(name.toLowerCase(), MEAL_TABS.map((t) => t.meal), meal, name);
  }

  function clearDishSearch() {
    setDishSearch('');
    setSelectedCat('');
  }

  const visible = useMemo(
    () => (tab === 'favourites' ? restaurants.filter((r) => favourites.includes(r.id)) : restaurants),
    [tab, restaurants, favourites],
  );

  function toggleFavourite(id: number, name?: string) {
    const isFav = favourites.includes(id);
    setFavourites((prev) => {
      const next = isFav ? prev.filter((f) => f !== id) : [...prev, id];
      if (!user) localStorage.setItem('suvai.favourites', JSON.stringify(next));
      return next;
    });
    if (user) {
      const call = isFav
        ? api.delete(`/api/v1/profile/favourites/${id}`)
        : api.post(`/api/v1/profile/favourites/${id}`, { name });
      call.catch(() => {});
    }
  }

  return (
    <div className="kolam-bg min-h-dvh pb-24 text-suvai-ink md:pb-12">
      <AppHeader user={user} active={tab === 'favourites' ? 'favourites' : 'home'}
        onNavigate={(t) => { if (t === 'home') setTab('home'); onNavigate(t); }}
        onLogin={onLogin} onNotifications={onNotifications} unread={unread}
        area={area} areas={areas.map((a) => a.name)} onAreaChange={chooseArea}
        cartCount={cartCount} onCart={onCart} onGroupOrder={onGroupOrder}
        savedAddresses={savedAddresses} selectedAddressId={selectedAddressId} onSelectAddress={onSelectAddress} />

      <main className="mx-auto max-w-7xl px-4 sm:px-6">
        {/* ---------- Hero ---------- */}
        <section className="relative grid items-center gap-6 pt-8 lg:min-h-[520px] lg:grid-cols-[1fr_1.05fr] lg:pt-2">
          <div aria-hidden className="pointer-events-none absolute -left-32 top-10 h-72 w-72 rounded-full bg-suvai-gold/15 blur-3xl" />
          <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className="pointer-events-none absolute -left-10 bottom-0 hidden h-56 w-56 -rotate-12 text-suvai-accent/10 lg:block"><path d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16Z" /></svg>
          <div className="stagger relative z-10">
            <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.30em] text-suvai-gold">
              <span aria-hidden className="h-px w-10 bg-suvai-gold/70" /> Chennai · Served Hot
              <span aria-hidden className="h-px w-10 bg-suvai-gold/70" />
            </div>
            <h1 className="font-display leading-[0.98]">
              <span className="block text-5xl font-bold tracking-tight text-suvai-ink sm:text-6xl xl:text-7xl">Good Food,</span>
              <span className="good-mood font-script block pb-2 pr-3 text-6xl font-normal leading-[1.12] sm:text-7xl xl:text-[86px]">
                Good Mood
              </span>
            </h1>
            <p className="max-w-md text-[15px] leading-relaxed text-suvai-muted sm:text-base">
              {user ? `Hi ${user.name.split(' ')[0]} — ` : ''}Chennai&rsquo;s finest kitchens, delivered hot in minutes.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const q = normalizeSearchQuery(search);
                setSearch(q);
                setDishSearch(q);
                document.getElementById(q ? 'meal-picks' : 'restaurants')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="group mt-6 flex max-w-xl items-center gap-2 rounded-full border border-suvai-gold/60 bg-suvai-surface p-1.5 shadow-card transition duration-300 focus-within:border-suvai-gold focus-within:shadow-glow">
              <span aria-hidden className="pl-3 text-suvai-gold"><SearchIcon /></span>
              <input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search biryani, dosa, filter coffee..."
                aria-label="Search restaurants"
                className="w-full bg-transparent py-2 text-[15px] text-suvai-ink outline-none" />
              <VoiceSearchButton compact label="Voice search dishes and restaurants"
                onInterim={(t) => setSearch(t)}
                onTranscript={(t) => {
                  // "chicken biriyani" / "சிக்கன் பிரியாணி" -> "chicken biryani",
                  // searched across dishes AND restaurants.
                  const q = normalizeSearchQuery(t);
                  setSearch(q);
                  setDishSearch(q);
                  document.getElementById(q ? 'meal-picks' : 'restaurants')?.scrollIntoView({ behavior: 'smooth' });
                }} />
              <button type="submit"
                className="flex shrink-0 items-center gap-2 btn-deep rounded-full px-6 py-2.5 text-sm shadow-glow transition hover:brightness-125 active:scale-95">
                Search
              </button>
            </form>

            <div className="mt-6 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-suvai-muted">Popular:</span>
              {[{ label: 'Biryani', img: '/images/dishes/biryani.jpg' }, { label: 'Dosa', img: '/images/dishes/dosa.jpg' }, { label: 'Filter Coffee', img: '/images/dishes/filter-coffee.jpg' }].map((c) => (
                <button key={c.label}
                  onClick={() => {
                    const category = c.label === 'Dosa' ? 'Idli & Dosa' : c.label;
                    const mapped = CATEGORY_DISH_SEARCH[category];
                    goToDishSearch(c.label.toLowerCase(), mapped.meals, mapped.fallback, category);
                  }}
                  className="flex items-center gap-2 rounded-full border border-suvai-border bg-suvai-surface py-1 pl-1 pr-3.5 font-semibold text-suvai-ink shadow-card transition hover:border-suvai-gold hover:text-suvai-primary active:scale-95">
                  <img src={c.img} alt="" aria-hidden className="h-6 w-6 rounded-full object-cover ring-1 ring-suvai-gold/60" />
                  {c.label}
                </button>
              ))}
              <button onClick={() => setMinOffer(40)}
                className="flex items-center gap-1.5 rounded-full border border-suvai-border bg-suvai-surface px-3.5 py-1.5 font-semibold text-suvai-ink shadow-card transition hover:border-suvai-gold hover:text-suvai-primary active:scale-95">
                <span className="text-suvai-primary"><FlameIcon /></span> Offers
              </button>
            </div>
          </div>

          <div className="animate-fade-up relative mx-auto hidden aspect-square w-full max-w-[540px] lg:block" style={{ animationDelay: '.15s' }}>
            <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className="absolute -left-14 -top-8 h-44 w-44 -rotate-45 text-suvai-accent/25"><path d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16Z" /></svg>
            <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className="absolute -bottom-6 -right-8 h-36 w-36 rotate-[135deg] text-suvai-accent/20"><path d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16Z" /></svg>
            <div className="brass-ring relative h-full w-full overflow-hidden rounded-full">
              <img src="/images/hero-sadhya.jpg" alt="Banana leaf meal with dosa, idli and filter coffee"
                className="h-full w-full scale-105 object-cover transition duration-700 hover:scale-110" />
              <span aria-hidden className="absolute inset-0 rounded-full shadow-[inset_0_0_60px_rgba(60,35,5,0.35)]" />
            </div>
            {/* Rotating heritage badge */}
            <div aria-hidden className="absolute -right-2 top-2 flex h-28 w-28 items-center justify-center rounded-full bg-suvai-deep text-[#F0CD82] shadow-glow ring-2 ring-suvai-gold/70">
              <svg viewBox="0 0 100 100" className="animate-spin-slow absolute inset-0 h-full w-full">
                <defs><path id="badge-circle" d="M50,50 m-36,0 a36,36 0 1,1 72,0 a36,36 0 1,1 -72,0" /></defs>
                <text fontSize="12.5" letterSpacing="2" fill="currentColor" fontFamily="Roboto, Arial, sans-serif" fontWeight="700">
                  <textPath href="#badge-circle" textLength="224" lengthAdjust="spacing">SUVAI • FRESH • HOT •</textPath>
                </text>
              </svg>
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-9 w-9"><path d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16Z" /></svg>
            </div>
            <div className="animate-float absolute -left-8 top-[22%] flex items-center gap-2.5 rounded-2xl stat-chip px-4 py-3 shadow-card backdrop-blur">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-suvai-gold/20 text-suvai-gold"><StarIcon /></span>
              <span className="leading-tight"><span className="block font-display text-lg font-bold text-suvai-ink">4.8</span><span className="text-xs text-suvai-muted">rated</span></span>
            </div>
            <div className="animate-float-slow absolute -left-4 bottom-[24%] flex items-center gap-2.5 rounded-2xl stat-chip px-4 py-3 shadow-card backdrop-blur" style={{ animationDelay: '1.2s' }}>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-suvai-accentSoft text-suvai-accent"><ClockIcon /></span>
              <span className="leading-tight"><span className="block font-display text-base font-bold text-suvai-ink">30 min</span><span className="text-xs text-suvai-muted">avg delivery</span></span>
            </div>
            <div className="animate-float absolute -right-4 bottom-[10%] flex items-center gap-2.5 rounded-2xl stat-chip px-4 py-3 shadow-card backdrop-blur" style={{ animationDelay: '2.1s' }}>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-suvai-primary/15 text-suvai-primary"><ScooterIcon /></span>
              <span className="leading-tight"><span className="block font-display text-base font-bold text-suvai-ink">Free delivery</span><span className="text-xs text-suvai-muted">on ₹299+</span></span>
            </div>
          </div>
        </section>

        {/* ---------- Meal intelligence + group order ---------- */}
        <MealIntelligenceBanner context={mealContext} fasting={fasting}
          onFastingChange={setFasting}
          fallbackTitle={`${mealTime.greeting} — ${MEAL_TABS.find((t) => t.meal === mealTime.meal)?.picksLabel} time in Chennai`}
          onRecommendedMeal={applyRecommendedMeal} />
        {onGroupOrder && (
          <button onClick={onGroupOrder}
            className="card-lift animate-fade-up mt-3 flex w-full items-center gap-4 rounded-3xl border border-suvai-border bg-suvai-surface px-5 py-4 text-left shadow-card">
            <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[#F0CD82]"
              style={{ background: 'linear-gradient(135deg,#124A2A,#176B34)' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-[17px] font-extrabold text-suvai-ink">Ordering with friends?</span>
              <span className="block truncate text-sm text-suvai-muted">Start a group order, share the code, split the bill.</span>
            </span>
            <span className="btn-deep shrink-0 rounded-full px-4 py-2 text-sm font-bold shadow transition">Group order →</span>
          </button>
        )}

        {/* ---------- Categories ---------- */}
        <section className="mt-8 lg:mt-2">
          <div className="flex items-center gap-3">
            <span aria-hidden className="h-px w-8 bg-gradient-to-r from-transparent to-suvai-gold" />
            <h2 className="font-display text-xs font-semibold uppercase tracking-[0.28em] text-suvai-gold">What&rsquo;s craving today?</h2>
          </div>
          <ScrollRow label="categories" className="-mx-4 mt-4 sm:mx-0"
            innerClassName="gap-3 px-4 pb-2 sm:px-0 lg:grid lg:grid-cols-8 lg:overflow-visible">
            {categories.map((c, i) => {
              const selected = selectedCat === c.name;
              return (
                <button key={c.name}
                  onClick={() => onCategoryClick(c.name)}
                  className="card-lift animate-fade-up group flex w-24 shrink-0 flex-col items-center gap-2.5 rounded-3xl py-2 lg:w-auto"
                  style={{ animationDelay: `${i * 0.06}s` }}>
                  <span className={`relative block h-24 w-24 overflow-hidden rounded-full transition duration-300 lg:h-28 lg:w-28 ${
                    selected
                      ? 'shadow-glow ring-[3px] ring-suvai-gold ring-offset-2 ring-offset-suvai-cream'
                      : 'ring-2 ring-suvai-gold/50 ring-offset-2 ring-offset-suvai-cream group-hover:ring-suvai-gold'}`}>
                    <SmartImage src={localImage(c.imageUrl, c.name)} alt={c.name}
                      className="zoom h-full w-full object-cover" />
                    {selected && (
                      <span aria-hidden className="absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-suvai-deep text-[#F0CD82] shadow">
                        <ArrowRightIcon />
                      </span>
                    )}
                  </span>
                  <span className={`font-display text-sm font-semibold ${selected ? 'text-suvai-primary' : 'text-suvai-ink'}`}>{c.name}</span>
                </button>
              );
            })}
            {categories.length === 0 && Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton h-28 w-24 shrink-0 rounded-full lg:w-auto" />
            ))}
          </ScrollRow>
        </section>

        {/* ---------- Meal-time dish picks ---------- */}
        <section id="meal-picks" className="mt-10 scroll-mt-28">
          <div className="flex items-center gap-3">
            <span aria-hidden className="h-px w-8 bg-gradient-to-r from-transparent to-suvai-gold" />
            <span className="text-[11px] font-bold uppercase tracking-[0.28em] text-suvai-gold">Meal time</span>
          </div>
          <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-suvai-ink sm:text-[28px]">
            {dishSearch
              ? <>Results for <span className="text-suvai-primary">“{dishSearch}”</span></>
              : <>{mealTime.greeting}{user ? `, ${user.name.split(' ')[0]}` : ''} — {MEAL_TABS.find((t) => t.meal === meal)?.picksLabel} picks</>}
          </h2>
          <p className="mt-1 text-sm text-suvai-muted">
            South Indian veg &amp; non-veg {area ? `in ${area}, Chennai` : 'across Chennai'}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
            <div role="tablist" aria-label="Meal" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
              {MEAL_TABS.map((t) => (
                <button key={t.meal} role="tab" aria-selected={meal === t.meal} onClick={() => setMeal(t.meal)}
                  className={`shrink-0 rounded-full border px-4 py-2 text-sm transition duration-300 active:scale-95 ${
                    meal === t.meal
                      ? 'btn-deep border-transparent shadow-glow'
                      : 'border-suvai-border bg-suvai-surface text-suvai-muted shadow-card hover:border-suvai-gold hover:text-suvai-ink'}`}>
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex rounded-full border border-suvai-border bg-suvai-surface p-1 shadow-card" aria-label="Veg preference">
              {([
                { value: 'all', label: 'All', dot: null },
                { value: 'veg', label: 'Veg', dot: '#1F9D4D' },
                { value: 'nonveg', label: 'Non-veg', dot: '#D64541' },
              ] as { value: VegFilter; label: string; dot: string | null }[]).map((o) => (
                <button key={o.value} aria-pressed={vegFilter === o.value} onClick={() => setVegFilter(o.value)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm transition duration-300 active:scale-95 ${
                    vegFilter === o.value ? 'btn-deep shadow-glow' : 'text-suvai-muted hover:text-suvai-ink'}`}>
                  {o.dot && <span aria-hidden className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: o.dot }} />}
                  {o.label}
                </button>
              ))}
            </div>

            <NutritionFilters value={nutrition} onChange={setNutrition} />
            {dishSearch && (
              <button onClick={clearDishSearch}
                className="animate-pop shrink-0 rounded-full bg-suvai-primary px-3.5 py-2 text-xs font-bold text-white shadow-glow transition active:scale-95">
                Showing “{dishSearch}” × clear
              </button>
            )}
          </div>

          {dishesLoading ? (
            <><p className="mt-3 flex items-center gap-2 font-bold text-suvai-ink"><SuvaiSpinner size={24} tone="gold" />Loading dishes…</p><div className="no-scrollbar -mx-4 mt-3 flex gap-4 overflow-x-auto px-4 pb-3 pt-2 sm:mx-0 sm:px-0" aria-label="Loading dishes">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="w-[240px] shrink-0 overflow-hidden rounded-3xl border border-suvai-border bg-suvai-surface sm:w-[260px]">
                  <div className="skeleton h-40" />
                  <div className="space-y-2.5 p-4">
                    <div className="skeleton h-4 w-3/4 rounded-full" />
                    <div className="skeleton h-3.5 w-1/2 rounded-full" />
                    <div className="flex items-center justify-between pt-1">
                      <div className="skeleton h-5 w-14 rounded-full" />
                      <div className="skeleton h-9 w-20 rounded-full" />
                    </div>
                  </div>
                </div>
              ))}
            </div></>
          ) : dishesError ? (
            <div className="mt-5 rounded-3xl border border-suvai-border bg-suvai-surface px-5 py-6 text-center shadow-card">
              <p className="font-display font-semibold text-suvai-ink">Dish picks are still warming up</p>
              <p className="mt-1 text-sm text-suvai-muted">
                We couldn&rsquo;t load dishes just now — the restaurants below are ready to order from.
              </p>
              <button onClick={() => setDishRetry((r) => r + 1)}
                className="btn-deep mt-4 rounded-full px-5 py-2 text-sm shadow-glow transition hover:brightness-125 active:scale-95">
                Try again
              </button>
            </div>
          ) : dishes.length === 0 ? (
            <div className="mt-5 rounded-3xl border border-suvai-border bg-suvai-surface px-5 py-6 text-center shadow-card">
              <p className="font-display font-semibold text-suvai-ink">
                No {MEAL_TABS.find((t) => t.meal === meal)?.picksLabel.toLowerCase()} dishes
                {dishSearch ? ` for “${dishSearch}”` : ''}{area ? ` in ${area}` : ''} yet
              </p>
              <p className="mt-1 text-sm text-suvai-muted">
                Try another meal{vegFilter !== 'all' ? ', the All filter' : ''}{dishSearch ? ' or clear the search' : ''}.
              </p>
              {(dishSearch || vegFilter !== 'all' || fasting) && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {dishSearch && (
                    <button onClick={clearDishSearch}
                      className="btn-deep rounded-full px-5 py-2 text-sm shadow-glow transition hover:brightness-125 active:scale-95">
                      Clear search
                    </button>
                  )}
                  {fasting && (
                    <button onClick={() => setFasting(false)}
                      className="rounded-full border border-suvai-border bg-suvai-surface px-5 py-2 text-sm text-suvai-ink shadow-card transition hover:border-suvai-gold active:scale-95">
                      Turn off fasting filter
                    </button>
                  )}
                  {vegFilter !== 'all' && (
                    <button onClick={() => setVegFilter('all')}
                      className="rounded-full border border-suvai-border bg-suvai-surface px-5 py-2 text-sm text-suvai-ink shadow-card transition hover:border-suvai-gold active:scale-95">
                      Show veg &amp; non-veg
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <ScrollRow label={`${MEAL_TABS.find((t) => t.meal === meal)?.picksLabel ?? 'Meal'} picks`}
              resetKey={`${meal}|${vegFilter}|${dishSearch}|${area}|${fasting}|${JSON.stringify(nutrition)}`}
              className="-mx-4 mt-3 sm:mx-0" innerClassName="gap-4 px-4 pb-3 pt-2 sm:px-0">
              {dishes.map((d, i) => (
                <article key={`${d.restaurantId}-${d.id}`}
                  className="card-lift animate-fade-up w-[240px] shrink-0 snap-start overflow-hidden rounded-3xl border border-suvai-gold/40 bg-suvai-surface shadow-card sm:w-[260px]"
                  style={{ animationDelay: `${Math.min(i, 10) * 0.05}s` }}>
                  <div className="relative cursor-pointer overflow-hidden" onMouseEnter={() => prefetchMenu(d.restaurantId)} onClick={() => onOpenRestaurant(d.restaurantId)}>
                    <div className="h-40"><SmartImage src={localImage(d.imageUrl, d.name)} alt={d.name} className="zoom h-full w-full object-cover" /></div>
                    <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
                    <span title={d.veg ? 'Veg' : 'Non-veg'} aria-label={d.veg ? 'Veg' : 'Non-veg'}
                      className="absolute left-3 top-3 flex h-6 w-6 items-center justify-center rounded-md border-2 shadow"
                      style={{ borderColor: d.veg ? '#1F9D4D' : '#D64541', background: 'rgb(var(--suvai-surface) / 0.95)' }}>
                      <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: d.veg ? '#1F9D4D' : '#D64541' }} />
                    </span>
                    {d.bestseller && (
                      <span className="absolute right-3 top-3 rounded-full bg-gradient-to-r from-suvai-terra to-suvai-primary px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-white shadow-lg">
                        Bestseller
                      </span>
                    )}
                  </div>
                  <div className="p-4">
                    <button onClick={() => onOpenRestaurant(d.restaurantId)}
                      className="block w-full truncate text-left font-display text-[16px] font-semibold leading-snug text-suvai-ink transition hover:text-suvai-primary">
                      {d.name}
                    </button>
                    <div className="mt-1 truncate text-sm text-suvai-muted">{d.restaurantName} · {d.area}</div>
                    <div className="mt-2.5 flex items-center gap-2">
                      {d.rating != null && (
                        <span className="flex items-center gap-1 rounded-lg bg-suvai-deep px-1.5 py-0.5 text-xs font-bold text-white">
                          <StarIcon size={12} />{d.rating.toFixed(1)}
                        </span>
                      )}
                      <span className="ml-auto truncate text-xs text-suvai-muted">{d.category}</span>
                    </div>
                    <div className="mt-2 empty:hidden"><NutritionBadges dish={d} /></div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="font-display text-lg font-bold text-suvai-ink">
                        ₹{Number.isInteger(d.price) ? d.price : d.price.toFixed(2)}
                      </span>
                      <button onClick={() => onOpenRestaurant(d.restaurantId)}
                        aria-label={`Order ${d.name} from ${d.restaurantName}`}
                        className="btn-deep rounded-full px-5 py-2 text-sm shadow-glow transition hover:brightness-125 active:scale-95">
                        Order
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </ScrollRow>
          )}
        </section>

        {/* ---------- Offer banner + filter chips ---------- */}
        <section className="mt-6 grid items-center gap-4 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="offer-shine kolam-gold relative overflow-hidden rounded-3xl border border-suvai-gold/50 shadow-card">
            <div className="flex transition-transform duration-700 ease-[cubic-bezier(.22,.9,.3,1)]"
              style={{ transform: `translateX(-${offerIdx * 100}%)` }}>
              {OFFERS.map((offer) => (
                <button key={offer.title} onClick={() => setMinOffer(offer.minOffer)}
                  className={`relative w-full shrink-0 overflow-hidden bg-gradient-to-r ${offer.bg} px-6 py-6 text-left text-white`}>
                  <img src={offer.img} alt="" aria-hidden loading="lazy"
                    className="absolute -right-4 top-0 h-full w-2/5 object-cover opacity-80 [mask-image:linear-gradient(to_left,black_55%,transparent)]" />
                  <span className="relative block text-[11px] font-bold uppercase tracking-[0.28em] text-[#F0CD82]">Limited Offer</span>
                  <span className="relative mt-1 block font-display text-3xl font-extrabold tracking-tight text-[#F6E3B4] sm:text-4xl">{offer.title}</span>
                  <span className="relative mt-1 block text-sm text-white/85">{offer.sub} · tap to filter</span>
                  <span className="relative mt-4 inline-flex items-center gap-2 rounded-full bg-[#FFF3E2] px-4 py-1.5 text-sm font-semibold text-[#124A2A] transition group-hover:gap-3">
                    Order Now <ArrowRightIcon />
                  </span>
                </button>
              ))}
            </div>
            <div className="absolute bottom-3 right-4 flex gap-1.5">
              {OFFERS.map((_, i) => (
                <button key={i} aria-label={`Offer ${i + 1}`} onClick={() => setOfferIdx(i)}
                  className={`h-1.5 rounded-full transition-all duration-500 ${i === offerIdx ? 'w-6 bg-[#F0CD82]' : 'w-1.5 bg-white/40 hover:bg-white/70'}`} />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            {CHIPS.map((c) => (
              <button key={c.sort} onClick={() => setChip(c.sort)}
                className={`shrink-0 rounded-full border px-4 py-2 text-sm transition duration-300 active:scale-95 ${
                  chip === c.sort
                    ? 'border-transparent bg-suvai-deep text-white shadow-glow'
                    : 'border-suvai-border bg-suvai-surface text-suvai-muted shadow-card hover:border-suvai-gold hover:text-suvai-ink'}`}>
                {c.sort === 'veg' && <span aria-hidden className="mr-1.5 inline-block h-2 w-2 rounded-full bg-green-500 align-middle" />}
                {c.label}
                {c.sort === 'rating' && <span aria-hidden className="ml-1 inline-flex align-middle"><ChevronDownIcon /></span>}
              </button>
            ))}
            {minOffer && (
              <button onClick={() => setMinOffer(null)}
                className="animate-pop shrink-0 rounded-full bg-suvai-primary px-3.5 py-2 text-xs font-bold text-white shadow-glow transition active:scale-95">
                Offers {minOffer}%+ × clear
              </button>
            )}
          </div>
        </section>

        {/* ---------- Restaurants ---------- */}
        <section id="restaurants" className="relative z-0 mt-9 scroll-mt-32">
          <div className="flex items-end justify-between gap-3">
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-suvai-ink sm:text-[28px]">
              {tab === 'favourites' ? 'Your favourites' : `Restaurants in ${area || 'Chennai'}`}
              <span className="ml-3 align-middle text-sm font-medium text-suvai-muted">{visible.length} places</span>
            </h2>
            <button onClick={() => { setSearch(''); setMinOffer(null); setChip('rating'); }}
              className="shrink-0 text-sm font-semibold text-suvai-primary transition hover:brightness-125">
              View all <span className="inline-flex align-middle"><ArrowRightIcon /></span>
            </button>
          </div>

          {loading && (
            <><p className="mt-5 flex items-center gap-2 font-bold text-suvai-ink"><SuvaiSpinner size={24} tone="gold" />Loading restaurants…</p><div className="mt-3 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading restaurants">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="overflow-hidden rounded-3xl border border-suvai-border bg-suvai-surface">
                  <div className="skeleton h-44" />
                  <div className="space-y-2.5 p-4">
                    <div className="skeleton h-4 w-2/3 rounded-full" />
                    <div className="skeleton h-3.5 w-1/2 rounded-full" />
                    <div className="skeleton h-3.5 w-3/5 rounded-full" />
                  </div>
                </div>
              ))}
            </div></>
          )}
          {error && !loading && (
            <div className="mt-6 rounded-3xl tone-danger px-5 py-4 text-sm font-medium">
              {error}
              <span className="block text-xs text-red-500/80">Start the gateway (8080) and catalog-service (8082), then refresh.</span>
            </div>
          )}
          {!loading && !error && visible.length === 0 && (
            <div className="mt-10 text-center text-suvai-muted">
              {tab === 'favourites' ? 'No favourites yet — tap a heart to add one.' : 'No restaurants match. Try clearing search or filters.'}
            </div>
          )}

          <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((r, i) => (
              <article key={r.id}
                className="card-lift animate-fade-up overflow-hidden rounded-3xl border border-suvai-gold/40 bg-suvai-surface shadow-card"
                style={{ animationDelay: `${Math.min(i, 8) * 0.06}s` }}>
                <div className="relative cursor-pointer overflow-hidden" onMouseEnter={() => prefetchMenu(r.id)} onClick={() => onOpenRestaurant(r.id)}>
                  <div className="h-44"><SmartImage src={localImage(r.imageUrl, `${r.name} ${r.cuisines}`)} alt={r.name} className="zoom h-full w-full object-cover" /></div>
                  <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
                  {r.offerText && (
                    <span className="absolute bottom-3 left-0 rounded-r-lg bg-gradient-to-r from-suvai-terra to-suvai-primary py-1 pl-3 pr-2.5 font-display text-xs font-bold text-white shadow-lg">
                      {r.offerText}
                    </span>
                  )}
                  {!r.openNow && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/60 font-display font-bold text-white backdrop-blur-[1px]">Closed</span>
                  )}
                </div>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <button onClick={() => onOpenRestaurant(r.id)} className="text-left font-display text-[17px] font-semibold leading-tight text-suvai-ink transition hover:text-suvai-primary">
                      {r.name}
                    </button>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="flex items-center gap-1 rounded-lg bg-suvai-deep px-1.5 py-0.5 text-xs font-bold text-white"><StarIcon size={12} />{r.rating}</span>
                      <button onClick={() => toggleFavourite(r.id, r.name)} aria-label="Favourite"
                        className={`flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur transition active:scale-125 ${
                          favourites.includes(r.id)
                            ? 'border-red-500/50 bg-red-500/15 text-red-500'
                            : 'border-suvai-border bg-suvai-surface text-suvai-muted hover:text-red-500'}`}>
                        <HeartIcon filled={favourites.includes(r.id)} />
                      </button>
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-sm text-suvai-muted">
                    <span>({r.ratingCount}+)</span>
                    <span aria-hidden>•</span><span>{deliveryTimeLabel(r.deliveryTime)}</span>
                    <span aria-hidden>•</span><span>{r.distanceKm} km</span>
                  </div>
                  <div className="mt-1 truncate text-sm text-suvai-muted">{r.cuisines}</div>
                  <div className="mt-1.5 flex items-center gap-2 text-sm text-suvai-muted">
                    <span>₹{r.costForTwo} for two</span>
                    <span aria-hidden>•</span><span>{r.area}</span>
                    {r.pureVeg && <span className="ml-auto flex items-center gap-1.5 font-semibold text-suvai-accent"><span aria-hidden className="h-2 w-2 rounded-full bg-suvai-accent" />Pure Veg</span>}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="mx-auto mt-14 flex max-w-7xl flex-col items-center gap-2 px-4 pb-4 text-center sm:px-6">
        <img src="/suvai-icon.webp" alt="Suvai" width={56} height={56} loading="lazy"
          className="h-14 w-14 rounded-2xl object-cover shadow-card ring-1 ring-suvai-gold/60" />
        <div className="font-logo text-xl font-extrabold tracking-tight text-suvai-ink">Suvai</div>
        <p className="text-xs font-medium tracking-wide text-suvai-muted">Taste • Freshness • Happiness — Chennai, served hot</p>
      </footer>

      <BottomNav active={tab === 'favourites' ? 'favourites' : 'home'}
        onNavigate={(t) => {
          if (t === 'home') { setTab('home'); onNavigate('home'); }
          else if (t === 'search') { window.scrollTo({ top: 0, behavior: 'smooth' }); searchRef.current?.focus(); }
          else if (t === 'favourites' && !user) setTab('favourites');
          else onNavigate(t);
        }} />
    </div>
  );
}
