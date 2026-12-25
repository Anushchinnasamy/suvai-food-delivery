import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiClientError, prefetchMenu } from '../api/client';
import type { FavouriteView } from '../api/types';
import { BottomNav, type NavTab } from '../components/BottomNav';
import { localImage } from '../utils/images';
import { deliveryTimeLabel } from '../utils/format';
import { useAutoDismiss } from '../hooks/useAutoDismiss';
import { SmartImage, SuvaiSpinner } from '../components/Spinner';

const ink = 'rgb(var(--suvai-ink))';
const muted = 'rgb(var(--suvai-muted))';
const deep = 'rgb(var(--suvai-deep))';
const gold = 'rgb(var(--suvai-gold))';

function Icon({ d, size = 18, filled = false }: { d: string; size?: number; filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
const P = {
  heart: 'M19 14c1.5-1.5 3-3.3 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3.4 1-4.5 2.5C10.9 4 9.3 3 7.5 3A5.5 5.5 0 0 0 2 8.5c0 2.2 1.5 4 3 5.5l7 7Z',
  star: 'm12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1Z',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-14v6l4 2',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  store: 'M4 7v13h16V7M3 7l1.5-4h15L21 7a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Z',
  utensils: 'M7 2v20M7 2v6a2 2 0 0 0 2-2V2M7 8a2 2 0 0 1-2-2V2M17 2c-2 0-3 3-3 6 0 2.5 1.5 4 3 4v10',
};

type Sort = 'recent' | 'rating' | 'time';

/** Favourites: saved restaurants from profile-service (dish favourites not in backend yet). */
export function FavouritesScreen({ onOpenRestaurant, onNavigate }: {
  onOpenRestaurant: (id: number) => void;
  onNavigate: (t: NavTab) => void;
}) {
  const [list, setList] = useState<FavouriteView[] | null>(null);
  const [tab, setTab] = useState<'restaurants' | 'dishes'>('restaurants');
  const [sort, setSort] = useState<Sort>('recent');
  const [notice, setNotice] = useState<string | null>(null);
  const noticeFading = useAutoDismiss(notice, () => setNotice(null));
  const [removing, setRemoving] = useState<number | null>(null);

  const load = useCallback(() => {
    api.get<FavouriteView[]>('/api/v1/profile/favourites').then(setList)
      .catch((e) => { setList([]); setNotice(e instanceof ApiClientError ? e.message : 'Could not load favourites'); });
  }, []);
  useEffect(load, [load]);

  const sorted = useMemo(() => {
    const arr = [...(list ?? [])];
    if (sort === 'rating') arr.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    if (sort === 'time') arr.sort((a, b) => parseInt(a.deliveryTime ?? '99') - parseInt(b.deliveryTime ?? '99'));
    return arr; // 'recent' = API order (createdAt desc)
  }, [list, sort]);

  async function remove(r: FavouriteView) {
    setRemoving(r.restaurantId);
    try {
      await api.delete(`/api/v1/profile/favourites/${r.restaurantId}`);
      setList((l) => (l ?? []).filter((x) => x.restaurantId !== r.restaurantId));
      setNotice(`Removed ${r.name ?? 'restaurant'} from favourites`);
    } catch (e) {
      setNotice(e instanceof ApiClientError ? e.message : 'Could not remove favourite');
    } finally { setRemoving(null); }
  }

  return (
    <div className="min-h-dvh pb-24 md:pb-12" style={{ color: ink }}>
      <main className="animate-slide-in mx-auto max-w-7xl px-4 pt-8 sm:px-6">
        <p className="text-xs font-bold uppercase tracking-[0.25em]" style={{ color: gold }}>Saved by you</p>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display flex items-center gap-3 text-4xl font-black sm:text-5xl">
              My Favourites
              <span className="flex h-11 w-11 items-center justify-center rounded-full border" style={{ borderColor: gold, color: '#B5441A' }}>
                <Icon d={P.heart} size={20} filled />
              </span>
            </h1>
            <p className="mt-1" style={{ color: muted }}>Your saved places for the next craving — handpicked by you, loved by us.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-bold"
              style={{ borderColor: gold, color: ink }}>
              <Icon d={P.heart} size={15} /> {list?.length ?? 0} Saved
            </span>
            <label className="inline-flex items-center gap-2 text-sm font-bold" style={{ color: muted }}>
              Sort
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}
                className="rounded-full border px-3 py-2 text-sm font-bold outline-none"
                style={{ borderColor: 'rgb(var(--suvai-border))', background: 'rgb(var(--suvai-surface))', color: ink }}>
                <option value="recent">Recently saved</option>
                <option value="rating">Top rated</option>
                <option value="time">Fastest delivery</option>
              </select>
            </label>
          </div>
        </div>

        <div className="mt-6 inline-flex rounded-full border p-1" style={{ borderColor: 'rgb(var(--suvai-border))', background: 'rgb(var(--suvai-surface))' }}>
          {([
            { id: 'restaurants' as const, label: 'Restaurants', icon: P.store, count: list?.length ?? 0 },
            { id: 'dishes' as const, label: 'Dishes', icon: P.utensils, count: 0 },
          ]).map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition active:scale-95"
              style={tab === t.id ? { background: deep, color: '#FFF3E2' } : { color: ink }}>
              <Icon d={t.icon} size={15} /> {t.label}
              <span className="rounded-full px-1.5 text-xs" style={tab === t.id
                ? { background: gold, color: '#1B3A28' } : { background: 'rgb(var(--suvai-accent-soft))', color: deep }}>{t.count}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 text-right text-sm" style={{ color: muted }}>Tap the heart to remove a favourite</p>

        {tab === 'dishes' ? (
          <div className="mt-6 rounded-card px-5 py-14 text-center shadow-card" style={{ background: 'rgb(var(--suvai-surface))' }}>
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full" style={{ background: 'rgb(var(--suvai-accent-soft))', color: deep }}>
              <Icon d={P.utensils} size={26} />
            </div>
            <h2 className="font-display mt-4 text-2xl font-bold">No favourite dishes yet</h2>
            <p className="mx-auto mt-1 max-w-md text-sm" style={{ color: muted }}>
              Favourite dishes are coming soon — for now, save whole restaurants and find your dish in one tap.
            </p>
            <button onClick={() => setTab('restaurants')} className="mt-5 rounded-full px-6 py-3 font-bold text-white" style={{ background: deep }}>
              View favourite restaurants
            </button>
          </div>
        ) : list === null ? (
          <><p className="mt-4 flex items-center gap-2 font-bold" style={{ color: ink }}><SuvaiSpinner size={26} tone="gold" />Loading favourites…</p><div className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label="Loading favourites">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="overflow-hidden rounded-card border shadow-card" style={{ borderColor: 'rgb(var(--suvai-border))' }}>
                <div className="skeleton h-44" />
                <div className="space-y-2.5 p-4">
                  <div className="skeleton h-5 w-3/4 rounded-full" />
                  <div className="skeleton h-3.5 w-1/2 rounded-full" />
                  <div className="skeleton h-10 w-full rounded-full" />
                </div>
              </div>
            ))}
          </div></>
        ) : sorted.length === 0 ? (
          <div className="mt-6 rounded-card px-5 py-14 text-center shadow-card" style={{ background: 'rgb(var(--suvai-surface))' }}>
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full" style={{ background: 'rgb(var(--suvai-accent-soft))', color: '#B5441A' }}>
              <Icon d={P.heart} size={26} />
            </div>
            <h2 className="font-display mt-4 text-2xl font-bold">No favourites yet</h2>
            <p className="mt-1 text-sm" style={{ color: muted }}>Tap a heart on any restaurant and it will live here.</p>
            <button onClick={() => onNavigate('home')} className="mt-5 rounded-full px-6 py-3 font-bold text-white" style={{ background: deep }}>
              Browse restaurants
            </button>
          </div>
        ) : (
          <div className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {sorted.map((r) => (
              <article key={r.restaurantId} className="animate-fade-up overflow-hidden rounded-card border shadow-card"
                style={{ background: 'rgb(var(--suvai-surface))', borderColor: 'rgb(var(--suvai-border))' }}>
                <div className="relative cursor-pointer" onMouseEnter={() => prefetchMenu(r.restaurantId)} onClick={() => onOpenRestaurant(r.restaurantId)}>
                  <div className="h-44"><SmartImage src={localImage(r.imageUrl, `${r.name ?? ''} ${r.cuisines ?? ''}`)} alt={r.name ?? ''}
                    className="h-full w-full object-cover" /></div>
                  {r.offerText && (
                    <span className="absolute left-3 top-3 rounded-lg px-2.5 py-1 text-xs font-black text-white" style={{ background: deep }}>
                      {r.offerText}
                    </span>
                  )}
                  {r.rating != null && (
                    <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-xs font-black text-[#124A2A]">
                      <Icon d={P.star} size={12} filled /> {r.rating}
                    </span>
                  )}
                  {r.openNow === false && (
                    <span className="absolute bottom-3 right-3 rounded-full bg-black/70 px-2.5 py-0.5 text-xs font-bold text-white">Closed</span>
                  )}
                </div>
                <button aria-label={`Remove ${r.name ?? 'restaurant'} from favourites`} disabled={removing === r.restaurantId}
                  onClick={() => remove(r)}
                  className="relative z-10 float-right -mt-14 mr-3 flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-card transition active:scale-90 disabled:opacity-50"
                  style={{ color: '#B5441A' }}>
                  {removing === r.restaurantId ? <SuvaiSpinner size={20} tone="gold" /> : <Icon d={P.heart} size={19} filled />}
                </button>
                <div className="clear-both p-4 pt-3">
                  <button onClick={() => onOpenRestaurant(r.restaurantId)} className="text-left">
                    <h3 className="font-display text-xl font-bold leading-tight">{r.name ?? `Restaurant #${r.restaurantId}`}</h3>
                  </button>
                  {r.cuisines && <p className="mt-0.5 truncate text-sm" style={{ color: muted }}>{r.cuisines}{r.area ? ` · ${r.area}` : ''}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" style={{ color: muted }}>
                    {r.deliveryTime && <span className="inline-flex items-center gap-1"><Icon d={P.clock} size={14} /> {deliveryTimeLabel(r.deliveryTime)}</span>}
                    {r.distanceKm != null && <span className="inline-flex items-center gap-1"><Icon d={P.pin} size={14} /> {r.distanceKm} km</span>}
                    {r.costForTwo != null && <span>₹{r.costForTwo} for two</span>}
                    {r.pureVeg && <span className="font-bold" style={{ color: deep }}>Pure Veg</span>}
                  </div>
                  <button onClick={() => onOpenRestaurant(r.restaurantId)}
                    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full py-2.5 font-bold text-white transition active:scale-[0.99]"
                    style={{ background: deep }}>
                    View Menu <Icon d={P.arrow} size={16} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}

        {notice && (
          <button onClick={() => setNotice(null)}
            className={`animate-fade-up fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md rounded-xl border px-4 py-3 text-sm font-semibold text-white shadow-card md:bottom-6 ${noticeFading ? 'toast-fading' : ''}`}
            style={{ background: deep, borderColor: 'rgb(var(--suvai-border))' }}>
            {notice}
          </button>
        )}
      </main>
      <BottomNav active="favourites" onNavigate={onNavigate} />
    </div>
  );
}
