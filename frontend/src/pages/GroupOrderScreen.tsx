import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiClientError } from '../api/client';
import type { CartView, DishCardView, PageResponse } from '../api/types';
import { BottomNav, type NavTab } from '../components/BottomNav';
import { NutritionBadges } from '../components/Nutrition';
import { SmartImage, SuvaiSpinner } from '../components/Spinner';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { localImage } from '../utils/images';
import { useTransientMessage } from '../hooks/useAutoDismiss';
import { normalizeSearchQuery } from '../utils/searchNormalize';

/**
 * Group order: create / join with a share code, everyone adds dishes,
 * host locks, bill splits per person.
 *   POST   /api/v1/cart/groups                 {displayName}
 *   POST   /api/v1/cart/groups/join            {code, displayName}
 *   GET    /api/v1/cart/groups/{code}
 *   POST   /api/v1/cart/groups/{code}/items    {dishId, quantity}
 *   DELETE /api/v1/cart/groups/{code}/items/{itemId}
 *   POST   /api/v1/cart/groups/{code}/lock
 *   POST   /api/v1/cart/groups/{code}/unlock     (host, before ordered)
 *   POST   /api/v1/cart/groups/{code}/checkout   (host: lock + transfer
 *          group items into host cart, then normal address/payment checkout)
 *   POST   /api/v1/cart/groups/{code}/ordered    (host, after checkout)
 *   GET    /api/v1/cart/groups/{code}/split
 * The view shape is normalised defensively (field-name variants,
 * members/items as objects or strings, split as array or envelope)
 * so small backend naming differences never break the screen.
 */

type Raw = Record<string, unknown>;
const asRaw = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});
const num = (...vals: unknown[]): number | null => {
  for (const v of vals) {
    const n = typeof v === 'string' ? Number(v) : (v as number);
    if (typeof n === 'number' && Number.isFinite(n)) return n;
  }
  return null;
};
const str = (...vals: unknown[]): string | null => {
  for (const v of vals) if (typeof v === 'string' && v.trim()) return v;
  return null;
};
const money = (n: number) => `₹${Number.isInteger(n) ? n : n.toFixed(2)}`;

interface GroupMember { key: string; userId: number | null; name: string; host: boolean; itemCount: number | null; subtotal: number | null }
interface GroupItem {
  key: string; itemId: string | null; dishId: number | null; name: string; veg: boolean | null;
  quantity: number; unitPrice: number | null; lineTotal: number; addedBy: string | null;
  imageUrl: string | null; restaurantName: string | null;
}
interface GroupView {
  code: string; status: string; locked: boolean; ordered: boolean;
  hostUserId: number | null; hostName: string | null; orderCode: string | null;
  members: GroupMember[]; items: GroupItem[];
  subtotal: number; grandTotal: number;
  deliveryFee: number | null; gst: number | null; discount: number | null;
}
interface SplitEntry { name: string; amount: number; detail: string | null }

function normalizeGroup(data: unknown, fallbackCode = ''): GroupView {
  const g = asRaw(data);
  const inner = asRaw(g.group ?? g.cart ?? g.data);
  const root: Raw = Object.keys(inner).length ? { ...inner, ...g } : g;

  const membersRaw = (root.members ?? root.participants ?? root.people ?? []) as unknown[];
  const members: GroupMember[] = (Array.isArray(membersRaw) ? membersRaw : []).map((m, i) => {
    if (typeof m === 'string') return { key: `${m}-${i}`, userId: null, name: m, host: i === 0, itemCount: null, subtotal: null };
    const r = asRaw(m);
    return {
      key: String(r.id ?? r.userId ?? r.memberId ?? i),
      userId: num(r.userId, r.memberUserId),
      name: str(r.displayName, r.name, r.memberName, r.userName) ?? `Guest ${i + 1}`,
      host: Boolean(r.host ?? r.isHost ?? r.owner ?? r.isOwner ?? (str(r.role)?.toUpperCase() === 'HOST')),
      itemCount: num(r.itemCount, r.itemsCount, r.quantity),
      subtotal: num(r.subtotal, r.itemSubtotal, r.total, r.amount),
    };
  });

  const itemsRaw = (root.items ?? root.cartItems ?? root.lines ?? []) as unknown[];
  const items: GroupItem[] = (Array.isArray(itemsRaw) ? itemsRaw : []).map((it, i) => {
    const r = asRaw(it);
    const dish = asRaw(r.dish);
    const quantity = num(r.quantity, r.qty, r.count) ?? 1;
    const unitPrice = num(r.unitPrice, r.price, dish.price);
    const lineTotal = num(r.lineTotal, r.total, r.amount)
      ?? (unitPrice != null ? unitPrice * quantity : 0);
    const itemId = r.id ?? r.itemId ?? r.lineId;
    return {
      key: String(itemId ?? `${r.dishId ?? dish.id ?? i}-${i}`),
      itemId: itemId != null ? String(itemId) : null,
      dishId: num(r.dishId, dish.id),
      name: str(r.name, r.dishName, dish.name) ?? 'Dish',
      veg: typeof (r.veg ?? dish.veg) === 'boolean' ? Boolean(r.veg ?? dish.veg) : null,
      quantity, unitPrice, lineTotal,
      addedBy: str(r.addedBy, r.addedByName, r.displayName, r.memberName, r.ownerName,
        asRaw(r.member).displayName, asRaw(r.member).name),
      imageUrl: str(r.imageUrl, dish.imageUrl),
      restaurantName: str(r.restaurantName, dish.restaurantName),
    };
  });

  const bill = asRaw(root.bill ?? root.totals);
  const subtotal = num(root.subtotal, root.itemSubtotal, bill.itemSubtotal, bill.subtotal)
    ?? items.reduce((a, i) => a + i.lineTotal, 0);
  const grandTotal = num(root.grandTotal, root.total, root.payable, bill.total, bill.grandTotal) ?? subtotal;
  const status = (str(root.status, root.state) ?? 'OPEN').toUpperCase();

  return {
    code: str(root.code, root.groupCode, root.joinCode, root.id) ?? fallbackCode,
    status,
    locked: Boolean(root.locked ?? root.isLocked) || ['LOCKED', 'ORDERED', 'PLACED', 'CLOSED', 'COMPLETED'].includes(status),
    ordered: status === 'ORDERED' || status === 'PLACED',
    hostUserId: num(root.hostUserId, root.hostId, root.ownerId),
    hostName: str(root.hostName, root.ownerName),
    orderCode: str(root.orderCode, root.placedOrderCode),
    members, items, subtotal, grandTotal,
    deliveryFee: num(root.deliveryFee, bill.deliveryFee),
    gst: num(root.gst, root.tax, bill.gst, bill.tax),
    discount: num(root.discount, root.couponDiscount, bill.discount),
  };
}

/** True when a mutation response is a full group view (vs a single item). */
function looksLikeGroup(data: unknown): boolean {
  const r = asRaw(data);
  return ['items', 'members', 'participants', 'code', 'groupCode', 'status', 'subtotal', 'grandTotal']
    .some((k) => k in r);
}

function normalizeSplit(data: unknown, group: GroupView): { entries: SplitEntry[]; perPerson: number | null } {
  const root = asRaw(data);
  const listRaw = Array.isArray(data)
    ? data
    : ((root.members ?? root.split ?? root.shares ?? root.entries ?? root.perMember ?? []) as unknown[]);
  const entries: SplitEntry[] = (Array.isArray(listRaw) ? listRaw : []).map((e, i) => {
    const r = asRaw(e);
    const amount = num(r.amount, r.total, r.share, r.equalShare, r.payable, r.perPerson, r.subtotal) ?? 0;
    const itemTotal = num(r.itemSubtotal, r.itemsTotal, r.subtotal);
    return {
      name: str(r.displayName, r.name, r.memberName, r.userName) ?? group.members[i]?.name ?? `Guest ${i + 1}`,
      amount,
      detail: itemTotal != null && Math.abs(itemTotal - amount) > 0.5
        ? `items ${money(itemTotal)} + share of fees`
        : null,
    };
  });
  const perPerson = num(root.perPerson, root.perPersonAmount, root.each, root.amountPerPerson)
    ?? (entries.length ? null
      : group.members.length ? group.grandTotal / group.members.length : null);
  return { entries, perPerson };
}

/** Local split estimate when the split endpoint is unavailable. */
function localSplit(group: GroupView): SplitEntry[] {
  if (!group.members.length) return [];
  const byName = new Map<string, number>();
  let attributed = 0;
  for (const item of group.items) {
    if (item.addedBy) {
      byName.set(item.addedBy, (byName.get(item.addedBy) ?? 0) + item.lineTotal);
      attributed += item.lineTotal;
    }
  }
  const fees = Math.max(0, group.grandTotal - group.subtotal);
  if (attributed > 0 && byName.size > 0) {
    return group.members.map((m) => {
      const own = byName.get(m.name) ?? 0;
      const unattributedShare = (group.subtotal - attributed) / group.members.length;
      return {
        name: m.name,
        amount: own + unattributedShare + fees / group.members.length,
        detail: own > 0 ? `items ${money(own)} + shared fees` : 'shared items + fees',
      };
    });
  }
  const each = group.grandTotal / group.members.length;
  return group.members.map((m) => ({ name: m.name, amount: each, detail: 'equal split' }));
}

const CODE_KEY = 'suvai.groupCode';
const NAME_KEY = 'suvai.groupName';
const HOST_CODES_KEY = 'suvai.groupHostCodes';
function readHostCodes(): string[] {
  try { const v = JSON.parse(localStorage.getItem(HOST_CODES_KEY) || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}
function rememberHostCode(code: string) {
  try { const codes = [...new Set([code.toUpperCase(), ...readHostCodes()])].slice(0, 20); localStorage.setItem(HOST_CODES_KEY, JSON.stringify(codes)); } catch { /* noop */ }
}

export function GroupOrderScreen({ userName, userId, loggedIn, onBack, onLogin, onNavigate, onGroupCheckout, onTrack }: {
  userName?: string | null;
  userId?: number | null;
  loggedIn: boolean;
  onBack: () => void;
  onLogin: () => void;
  onNavigate: (t: NavTab) => void;
  /** Host cart now holds the group items: go to address/payment checkout. */
  onGroupCheckout: (cart: CartView, groupCode: string) => void;
  onTrack: (orderCode: string) => void;
}) {
  const [displayName, setDisplayName] = useState(
    () => userName || localStorage.getItem(NAME_KEY) || '',
  );
  const [joinCode, setJoinCode] = useState('');
  const [group, setGroup] = useState<GroupView | null>(null);
  const [split, setSplit] = useState<SplitEntry[] | null>(null);
  const [perPerson, setPerPerson] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Single-slot banner: a new warning/success replaces the previous
  // one immediately and auto-disappears after 4s with a fade, so an
  // old error and a new success are never both stuck on screen.
  const banner = useTransientMessage();
  const setError = banner.showError;
  const setNotice = banner.showSuccess;
  const [copied, setCopied] = useState(false);
  const [confirmLock, setConfirmLock] = useState(false);
  const [confirmCheckout, setConfirmCheckout] = useState(false);
  const [dishSearch, setDishSearch] = useState('');
  const [dishResults, setDishResults] = useState<DishCardView[]>([]);
  const [dishesLoading, setDishesLoading] = useState(false);
  const groupRef = useRef<GroupView | null>(null);
  groupRef.current = group;

  const remember = useCallback((code: string, name: string) => {
    try {
      localStorage.setItem(CODE_KEY, code);
      if (name) localStorage.setItem(NAME_KEY, name);
    } catch { /* private mode */ }
  }, []);

  const applyGroup = useCallback((data: unknown, fallbackCode = '') => {
    const g = normalizeGroup(data, fallbackCode);
    setGroup(g);
    if (g.code) remember(g.code, displayName.trim());
    return g;
  }, [displayName, remember]);

  // Refresh always bypasses the GET cache (getFresh) so members/items/
  // status/split are truly live; manual refresh shows spinner + toast.
  const fetchSplit = useCallback(async (g: GroupView, manual = false) => {
    if (manual) setBusy('split');
    try {
      const data = await api.getFresh<unknown>(`/api/v1/cart/groups/${encodeURIComponent(g.code)}/split`);
      const { entries, perPerson: pp } = normalizeSplit(data, g);
      setSplit(entries.length ? entries : localSplit(g));
      setPerPerson(pp);
      if (manual) setNotice('Split updated ✓');
    } catch {
      setSplit(localSplit(g));
      setPerPerson(g.members.length ? g.grandTotal / g.members.length : null);
      if (manual) setError('Could not refresh the split — showing the latest known shares');
    } finally { if (manual) setBusy(null); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(async (code: string, quiet = false, manual = false) => {
    if (manual) setBusy('refresh');
    try {
      const data = await api.getFresh<unknown>(`/api/v1/cart/groups/${encodeURIComponent(code)}`);
      const g = applyGroup(data, code);
      if (g.locked || manual) void fetchSplit(g);
      if (manual) setNotice('Group updated ✓');
      return g;
    } catch (e) {
      if (!quiet) setError(e instanceof ApiClientError ? e.message : 'Could not load that group');
      return null;
    } finally { if (manual) setBusy(null); }
  }, [applyGroup, fetchSplit]); // eslint-disable-line react-hooks/exhaustive-deps

  // Restore the last group on mount.
  useEffect(() => {
    const saved = localStorage.getItem(CODE_KEY);
    if (saved) void refresh(saved, true).then((g) => { if (!g) localStorage.removeItem(CODE_KEY); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live auto-refresh while open or locked, so members see new dishes
  // and the ORDERED state + order code without tapping Refresh.
  useEffect(() => {
    if (!group || group.ordered) return;
    const t = window.setInterval(() => { void refresh(group.code, true); }, 5000);
    return () => window.clearInterval(t);
  }, [group?.code, group?.ordered, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (group?.locked) void fetchSplit(group);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group?.locked, group?.code]);

  // Dish search for adding to the group.
  useEffect(() => {
    if (!group || group.locked) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      setDishesLoading(true);
      const params = new URLSearchParams({ limit: '24' });
      const q = normalizeSearchQuery(dishSearch);
      if (q) params.set('search', q);
      api.get<DishCardView[] | PageResponse<DishCardView>>(`/api/v1/catalog/dishes?${params}`)
        .then((data) => {
          if (cancelled) return;
          const list = Array.isArray(data) ? data : (data?.items ?? []);
          const seen = new Set<string>();
          setDishResults(list.filter((d) => {
            const key = `${d.restaurantId}-${d.id}`;
            return seen.has(key) ? false : (seen.add(key), true);
          }).slice(0, 12));
        })
        .catch(() => { if (!cancelled) setDishResults([]); })
        .finally(() => { if (!cancelled) setDishesLoading(false); });
    }, 300);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [dishSearch, group?.code, group?.locked]); // eslint-disable-line react-hooks/exhaustive-deps

  function requireName(): string | null {
    const name = displayName.trim();
    if (!name) { setError('Tell us your name first — it labels your dishes in the group.'); return null; }
    banner.clear();
    return name;
  }

  async function createGroup() {
    const name = requireName();
    if (!name) return;
    setBusy('create');
    try {
      const data = await api.post<unknown>('/api/v1/cart/groups', { displayName: name });
      const g = applyGroup(data);
      if (g.code) rememberHostCode(g.code);
      setSplit(null); setPerPerson(null);
      setNotice(`Group created — share code ${g.code} with your gang 🎉`);
      if (!g.members.length || !g.items) void refresh(g.code, true);
    } catch (e) { handleError(e, 'Could not create the group'); }
    finally { setBusy(null); }
  }

  async function joinGroup() {
    const name = requireName();
    const code = joinCode.trim().toUpperCase();
    if (!name) return;
    if (!code) { setError('Enter the group code your friend shared.'); return; }
    setBusy('join');
    try {
      const data = await api.post<unknown>('/api/v1/cart/groups/join', { code, displayName: name });
      const g = applyGroup(data, code);
      setSplit(null); setPerPerson(null);
      setNotice(`You joined group ${g.code} — add your dishes!`);
      void refresh(g.code, true);
    } catch (e) { handleError(e, 'Could not join that group — check the code'); }
    finally { setBusy(null); }
  }

  function handleError(e: unknown, fallback: string) {
    if (e instanceof ApiClientError && e.status === 401) {
      setError('Group orders need a quick login first.');
    } else if (e instanceof ApiClientError) {
      // Surface the backend's exact reason (+ code/status), never a
      // generic "something went wrong" on its own.
      const detail = e.details?.exception && !e.message.includes(e.details.exception)
        ? ` (${e.details.exception})` : '';
      setError(`${e.message}${detail} [${e.code} ${e.status}]`);
    } else {
      setError(fallback);
    }
  }

  async function addDish(d: DishCardView) {
    if (!group) return;
    setBusy(`add-${d.id}`);
    try {
      const data = await api.post<unknown>(
        `/api/v1/cart/groups/${encodeURIComponent(group.code)}/items`,
        { dishId: d.id, quantity: 1 },
      );
      if (looksLikeGroup(data)) setGroup(normalizeGroup(data, group.code));
      else await refresh(group.code, true);
      setNotice(`${d.name} added to the group`);
    } catch (e) { handleError(e, 'Could not add that dish'); }
    finally { setBusy(null); }
  }

  async function removeItem(item: GroupItem) {
    if (!group || !item.itemId) return;
    setBusy(`del-${item.key}`);
    try {
      const data = await api.delete<unknown>(
        `/api/v1/cart/groups/${encodeURIComponent(group.code)}/items/${encodeURIComponent(item.itemId)}`,
      );
      if (looksLikeGroup(data)) setGroup(normalizeGroup(data, group.code));
      else await refresh(group.code, true);
    } catch (e) { handleError(e, 'Could not remove that item'); }
    finally { setBusy(null); }
  }

  async function lockGroup() {
    if (!group) return;
    setBusy('lock');
    try {
      const data = await api.post<unknown>(
        `/api/v1/cart/groups/${encodeURIComponent(group.code)}/lock`, {},
      );
      const g = looksLikeGroup(data) ? applyGroup(data, group.code) : await refresh(group.code, true);
      setConfirmLock(false);
      setNotice('Group locked — here is everyone’s share 🔒');
      if (g) void fetchSplit(g);
    } catch (e) { handleError(e, 'Could not lock the group'); }
    finally { setBusy(null); }
  }

  async function unlockGroup() {
    if (!group) return;
    setBusy('unlock');
    try {
      const data = await api.post<unknown>(
        `/api/v1/cart/groups/${encodeURIComponent(group.code)}/unlock`, {},
      );
      if (looksLikeGroup(data)) applyGroup(data, group.code);
      else await refresh(group.code, true);
      setSplit(null); setPerPerson(null);
      setNotice('Group reopened — everyone can add dishes again');
    } catch (e) { handleError(e, 'Could not reopen the group'); }
    finally { setBusy(null); }
  }

  async function placeGroupOrder() {
    if (!group) return;
    setBusy('checkout');
    try {
      const data = await api.post<{ group: unknown; cart: CartView }>(
        `/api/v1/cart/groups/${encodeURIComponent(group.code)}/checkout`, {},
      );
      setConfirmCheckout(false);
      if (data.group) applyGroup(data.group, group.code);
      // Hand the transferred host cart to the normal checkout screen
      // (saved address, payment methods, celebration, tracking).
      onGroupCheckout(data.cart, group.code);
    } catch (e) { setConfirmCheckout(false); handleError(e, 'Could not start group checkout'); }
    finally { setBusy(null); }
  }

  async function copyCode() {
    if (!group) return;
    const text = `Join my Suvai group order! Code: ${group.code}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  function leaveGroup() {
    setGroup(null); setSplit(null); setPerPerson(null); setConfirmLock(false);
    try { localStorage.removeItem(CODE_KEY); } catch { /* noop */ }
  }

  const splitEntries = useMemo(
    () => split ?? (group ? localSplit(group) : []),
    [split, group],
  );
  const sameId = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b);
  const myNames = [userName, displayName].map((n) => (n || '').trim().toLowerCase()).filter(Boolean);
  const hostMember = group?.members.find((m) => m.host) ?? null;
  const isHost = !!group && loggedIn && (
    sameId(group.hostUserId, userId)
    || group.members.some((m) => m.host && sameId(m.userId, userId))
    // Fallbacks for older stored sessions / id type mismatches: the
    // backend still enforces host-only checkout, so showing the
    // button to the named host is safe.
    || readHostCodes().includes(group.code.toUpperCase())
    || (!!hostMember && myNames.includes(hostMember.name.trim().toLowerCase()))
    || (!!group.hostName && myNames.includes(group.hostName.trim().toLowerCase())));
  const effectivePerPerson = perPerson
    ?? (group && group.members.length ? group.grandTotal / group.members.length : null);

  return (
    <div className="kolam-bg min-h-dvh pb-24 text-suvai-ink md:pb-12">
      <main className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
        <button onClick={onBack} className="font-semibold text-suvai-primary transition hover:brightness-125">
          ← Back
        </button>
        <div className="mt-3 flex items-center gap-3">
          <span aria-hidden className="h-px w-8 bg-gradient-to-r from-transparent to-suvai-gold" />
          <span className="text-[11px] font-bold uppercase tracking-[0.28em] text-suvai-gold">Order together</span>
        </div>
        <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
          Group order <span className="font-script font-normal text-suvai-primary">sapadu for all</span>
        </h1>
        <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-suvai-muted">
          Create a group, share the code, and everyone adds their own dishes.
          Lock it when you are ready and we split the bill fairly.
        </p>

        {banner.message && (
          <div key={banner.message.seq} role={banner.message.kind === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={`animate-pop mt-5 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold ${
              banner.message.kind === 'error'
                ? 'tone-danger'
                : 'bg-suvai-accentSoft font-bold text-suvai-accent'
            } ${banner.fading ? 'toast-fading' : ''}`}>
            <span>
              {banner.message.text}
              {banner.message.kind === 'error' && !loggedIn && (
                <button onClick={onLogin} className="ml-3 font-extrabold underline">Login</button>
              )}
            </span>
            <button onClick={banner.clear} aria-label="Dismiss message"
              className="shrink-0 rounded-full px-2 py-0.5 font-extrabold opacity-70 transition hover:opacity-100">
              ✕
            </button>
          </div>
        )}

        {!group ? (
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <section className="animate-fade-up rounded-3xl border border-suvai-gold/40 bg-suvai-surface p-6 shadow-card">
              <h2 className="font-display text-xl font-extrabold">Start a group</h2>
              <p className="mt-1 text-sm text-suvai-muted">You host, friends join with your code.</p>
              <label className="mt-4 block text-sm font-bold">
                Your name
                <input value={displayName} onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Anush" autoComplete="name"
                  className="mt-1.5 w-full rounded-2xl border border-suvai-border bg-suvai-cream px-4 py-3 text-[15px] outline-none transition focus:border-suvai-gold" />
              </label>
              <button onClick={() => void createGroup()} disabled={busy !== null}
                className="btn-deep mt-4 w-full rounded-full py-3.5 font-bold shadow-glow transition hover:brightness-125 active:scale-[0.98] disabled:opacity-60">
                {busy === 'create'
                  ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="cream" />Creating…</span>
                  : 'Create group order'}
              </button>
            </section>

            <section className="animate-fade-up rounded-3xl border border-suvai-border bg-suvai-surface p-6 shadow-card" style={{ animationDelay: '.08s' }}>
              <h2 className="font-display text-xl font-extrabold">Join with a code</h2>
              <p className="mt-1 text-sm text-suvai-muted">Got a code from a friend? Hop in.</p>
              <label className="mt-4 block text-sm font-bold">
                Group code
                <input value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="e.g. SUVAI42" autoCapitalize="characters" autoComplete="off"
                  className="mt-1.5 w-full rounded-2xl border border-suvai-border bg-suvai-cream px-4 py-3 text-[15px] font-bold tracking-[0.2em] outline-none transition focus:border-suvai-gold" />
              </label>
              <label className="mt-3 block text-sm font-bold">
                Your name
                <input value={displayName} onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Priya" autoComplete="name"
                  className="mt-1.5 w-full rounded-2xl border border-suvai-border bg-suvai-cream px-4 py-3 text-[15px] outline-none transition focus:border-suvai-gold" />
              </label>
              <button onClick={() => void joinGroup()} disabled={busy !== null}
                className="mt-4 w-full rounded-full border-2 border-suvai-deep py-3 font-bold text-suvai-ink transition hover:border-suvai-gold active:scale-[0.98] disabled:opacity-60">
                {busy === 'join'
                  ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="gold" />Joining…</span>
                  : 'Join group'}
              </button>
            </section>
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            {/* Code + status */}
            <section className="kolam-gold animate-fade-up relative overflow-hidden rounded-3xl border border-suvai-gold/60 px-6 py-5 shadow-card"
              style={{ background: 'linear-gradient(120deg,#124A2A,#0E3A21 55%,#082A17)' }}>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-[#F0CD82]">
                    {group.ordered ? 'Order placed' : group.locked ? 'Group locked' : 'Share this code'}
                  </p>
                  <p className="font-display text-4xl font-extrabold tracking-[0.18em] text-[#F6E3B4]">{group.code}</p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide ${
                  group.ordered ? 'bg-[#176B34] text-white'
                  : group.locked ? 'bg-[#B5441A] text-white' : 'bg-[#E3F0DF] text-[#176B34]'}`}>
                  {group.ordered ? '✓ Ordered' : group.locked ? '🔒 Locked' : '● Open — adding dishes'}
                </span>
                <div className="ml-auto flex flex-wrap gap-2">
                  <button onClick={() => void copyCode()}
                    className="rounded-full bg-[#FFF3E2] px-4 py-2 text-sm font-bold text-[#124A2A] shadow transition hover:brightness-105 active:scale-95">
                    {copied ? 'Copied ✓' : 'Copy invite'}
                  </button>
                  <button onClick={() => void refresh(group.code, false, true)} disabled={busy === 'refresh'}
                    className="rounded-full border border-white/40 px-4 py-2 text-sm font-bold text-white transition hover:bg-white/10 active:scale-95 disabled:opacity-60">
                    {busy === 'refresh'
                      ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={16} tone="cream" />Refreshing…</span>
                      : 'Refresh'}
                  </button>
                  <button onClick={leaveGroup}
                    className="rounded-full border border-white/40 px-4 py-2 text-sm font-bold text-white/85 transition hover:bg-white/10 active:scale-95">
                    Leave
                  </button>
                </div>
              </div>
            </section>

            <div className="grid items-start gap-5 lg:grid-cols-[1fr_360px]">
              <div className="space-y-5">
                {/* Members */}
                <section className="rounded-3xl border border-suvai-border bg-suvai-surface p-5 shadow-card">
                  <h2 className="font-display text-lg font-extrabold">
                    Members <span className="text-sm font-semibold text-suvai-muted">({group.members.length})</span>
                  </h2>
                  {group.members.length === 0 ? (
                    <p className="mt-2 text-sm text-suvai-muted">Waiting for friends to join with code <b>{group.code}</b>…</p>
                  ) : (
                    <ul className="mt-3 flex flex-wrap gap-2">
                      {group.members.map((m) => (
                        <li key={m.key} className="flex items-center gap-2 rounded-full border border-suvai-border bg-suvai-cream py-1 pl-1 pr-3.5">
                          <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full font-display text-sm font-bold text-[#2A1B05]"
                            style={{ background: 'linear-gradient(135deg,#D9A441,#B07C1E)' }}>
                            {m.name.charAt(0).toUpperCase()}
                          </span>
                          <span className="text-sm font-bold">{m.name}</span>
                          {m.host && <span className="rounded-full bg-suvai-accentSoft px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-suvai-accent">Host</span>}
                          {m.itemCount != null && <span className="text-xs text-suvai-muted">{m.itemCount} items</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Items */}
                <section className="rounded-3xl border border-suvai-border bg-suvai-surface p-5 shadow-card">
                  <h2 className="font-display text-lg font-extrabold">
                    Group cart <span className="text-sm font-semibold text-suvai-muted">
                      ({group.items.reduce((a, i) => a + i.quantity, 0)} items)</span>
                  </h2>
                  {group.items.length === 0 ? (
                    <p className="mt-2 text-sm text-suvai-muted">
                      Nothing added yet — search below and add the first dish.
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-suvai-border">
                      {group.items.map((item) => (
                        <li key={item.key} className="flex items-center gap-3 py-3">
                          <img src={localImage(item.imageUrl, item.name)} alt="" loading="lazy"
                            className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              {item.veg != null && (
                                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{ background: item.veg ? '#1F9D4D' : '#D64541' }} />
                              )}
                              <span className="truncate font-bold">{item.name}</span>
                            </div>
                            <div className="truncate text-xs text-suvai-muted">
                              {item.quantity} × {item.unitPrice != null ? money(item.unitPrice) : '—'}
                              {item.restaurantName ? ` · ${item.restaurantName}` : ''}
                              {item.addedBy ? ` · added by ${item.addedBy}` : ''}
                            </div>
                          </div>
                          <span className="font-display font-bold">{money(item.lineTotal)}</span>
                          {!group.locked && item.itemId && (
                            <button onClick={() => void removeItem(item)}
                              disabled={busy === `del-${item.key}`}
                              aria-label={`Remove ${item.name}`}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-suvai-border font-bold text-suvai-muted transition hover:border-red-400 hover:text-red-500 active:scale-95 disabled:opacity-60">
                              {busy === `del-${item.key}` ? <SuvaiSpinner size={16} tone="gold" /> : '✕'}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Add dishes */}
                {!group.locked && (
                  <section className="rounded-3xl border border-suvai-border bg-suvai-surface p-5 shadow-card">
                    <h2 className="font-display text-lg font-extrabold">Add your dishes</h2>
                    <input value={dishSearch} onChange={(e) => setDishSearch(e.target.value)}
                      placeholder="Search dosa, biryani, filter coffee…"
                      aria-label="Search dishes to add to the group"
                      className="mt-3 w-full rounded-full border border-suvai-border bg-suvai-cream px-4 py-3 text-[15px] outline-none transition focus:border-suvai-gold" />
                    {dishesLoading ? (
                      <p className="mt-4 flex items-center gap-2 font-bold">
                        <SuvaiSpinner size={22} tone="gold" />Loading dishes…
                      </p>
                    ) : dishResults.length === 0 ? (
                      <p className="mt-4 text-sm text-suvai-muted">No dishes match “{dishSearch}”.</p>
                    ) : (
                      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                        {dishResults.map((d) => (
                          <li key={`${d.restaurantId}-${d.id}`}
                            className="flex gap-3 rounded-2xl border border-suvai-border bg-suvai-cream p-3">
                            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl">
                              <SmartImage src={localImage(d.imageUrl, d.name)} alt={d.name} className="h-full w-full object-cover" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-bold">{d.name}</div>
                              <div className="truncate text-xs text-suvai-muted">{d.restaurantName} · {d.area}</div>
                              <div className="mt-1"><NutritionBadges dish={d} showFlags={false} /></div>
                              <div className="mt-1.5 flex items-center justify-between">
                                <span className="font-display font-bold">{money(d.price)}</span>
                                <button onClick={() => void addDish(d)}
                                  disabled={busy === `add-${d.id}`}
                                  aria-label={`Add ${d.name} to group`}
                                  className="btn-deep rounded-full px-4 py-1.5 text-[13px] font-bold shadow transition hover:brightness-125 active:scale-95 disabled:opacity-70">
                                  {busy === `add-${d.id}`
                                    ? <span className="inline-flex items-center gap-1.5"><SuvaiSpinner size={16} tone="cream" />Adding</span>
                                    : 'Add +'}
                                </button>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
              </div>

              {/* Bill + split */}
              <aside className="space-y-5 lg:sticky lg:top-24">
                <section className="rounded-3xl border border-suvai-gold/40 bg-suvai-surface p-5 shadow-card">
                  <h2 className="font-display text-lg font-extrabold">Bill</h2>
                  <dl className="mt-3 space-y-1.5 text-sm">
                    <div className="flex justify-between"><dt className="text-suvai-muted">Item subtotal</dt><dd className="font-semibold">{money(group.subtotal)}</dd></div>
                    {group.deliveryFee != null && (
                      <div className="flex justify-between"><dt className="text-suvai-muted">Delivery</dt>
                        <dd className="font-semibold">{group.deliveryFee === 0 ? 'FREE' : money(group.deliveryFee)}</dd></div>
                    )}
                    {group.gst != null && (
                      <div className="flex justify-between"><dt className="text-suvai-muted">GST & taxes</dt><dd className="font-semibold">{money(group.gst)}</dd></div>
                    )}
                    {group.discount != null && group.discount > 0 && (
                      <div className="flex justify-between text-suvai-accent"><dt>Discount</dt><dd className="font-semibold">−{money(group.discount)}</dd></div>
                    )}
                    <div className="flex items-baseline justify-between border-t border-dashed border-suvai-border pt-2.5">
                      <dt className="font-display font-bold">Grand total</dt>
                      <dd className="font-display text-2xl font-extrabold">{money(group.grandTotal)}</dd>
                    </div>
                    {effectivePerPerson != null && group.members.length > 1 && (
                      <div className="flex justify-between text-suvai-muted">
                        <dt>≈ per person ({group.members.length} members)</dt>
                        <dd className="font-bold text-suvai-ink">{money(Math.round(effectivePerPerson))}</dd>
                      </div>
                    )}
                  </dl>

                  {!group.locked ? (
                    confirmLock ? (
                      <div className="animate-pop mt-4 rounded-2xl bg-suvai-cream p-3.5 text-sm">
                        <p className="font-bold">Lock the group?</p>
                        <p className="mt-0.5 text-suvai-muted">No one can add or remove dishes after locking.</p>
                        <div className="mt-3 flex gap-2">
                          <button onClick={() => setConfirmLock(false)}
                            className="flex-1 rounded-full border border-suvai-border py-2.5 font-bold transition active:scale-95">
                            Keep open
                          </button>
                          <button onClick={() => void lockGroup()} disabled={busy === 'lock'}
                            className="btn-deep flex-1 rounded-full py-2.5 font-bold shadow transition hover:brightness-125 active:scale-95 disabled:opacity-60">
                            {busy === 'lock' ? 'Locking…' : 'Yes, lock'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4 space-y-2.5">
                        <button onClick={() => setConfirmCheckout(true)}
                          disabled={!isHost || busy !== null || group.items.length === 0}
                          title={!loggedIn ? 'Login to place the group order' : !isHost ? `Only the host${hostMember ? ` (${hostMember.name})` : ''} can place this order` : group.items.length === 0 ? 'Add at least one dish first' : 'Lock the group and go to checkout'}
                          className="btn-deep w-full rounded-full py-3.5 font-bold shadow-glow transition hover:brightness-125 active:scale-[0.98] disabled:opacity-50">
                          {busy === 'checkout'
                            ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="cream" />Preparing checkout…</span>
                            : 'Lock & place group order'}
                        </button>
                        {!isHost && (
                          <p className="text-center text-xs font-semibold text-suvai-muted">
                            {!loggedIn ? 'Login as the host to place this order.' : `Only the host${hostMember ? ` (${hostMember.name})` : ''} can place this order — you can keep adding dishes.`}
                          </p>
                        )}
                        {isHost && group.items.length === 0 && (
                          <p className="text-center text-xs font-semibold text-suvai-muted">Add at least one dish to place the order.</p>
                        )}
                        <button onClick={() => setConfirmLock(true)} disabled={group.items.length === 0}
                          className={`w-full rounded-full py-3 font-bold transition active:scale-[0.98] disabled:opacity-50 ${
                            isHost ? 'border border-suvai-border hover:border-suvai-gold'
                            : 'btn-deep shadow-glow hover:brightness-125'}`}>
                          🔒 Lock group & split bill
                        </button>
                      </div>
                    )
                  ) : group.ordered ? (
                    <div className="mt-4 rounded-2xl bg-suvai-accentSoft px-4 py-3.5 text-center">
                      <p className="font-display text-lg font-extrabold text-suvai-accent">✓ Order placed!</p>
                      {group.orderCode && (
                        <p className="mt-0.5 text-sm font-bold">Order {group.orderCode}</p>
                      )}
                      {isHost && group.orderCode ? (
                        <button onClick={() => onTrack(group.orderCode!)}
                          className="btn-deep mt-3 w-full rounded-full py-3 font-bold shadow transition hover:brightness-125 active:scale-[0.98]">
                          Track order
                        </button>
                      ) : (
                        <p className="mt-1 text-xs text-suvai-muted">
                          Your host placed the order — settle your share below 🙏
                        </p>
                      )}
                    </div>
                  ) : isHost ? (
                    <div className="mt-4 space-y-2.5">
                      <button onClick={() => setConfirmCheckout(true)} disabled={busy !== null || group.items.length === 0}
                        className="btn-deep w-full rounded-full py-3.5 font-bold shadow-glow transition hover:brightness-125 active:scale-[0.98] disabled:opacity-50">
                        {busy === 'checkout'
                          ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="cream" />Preparing checkout…</span>
                          : 'Place group order'}
                      </button>
                      <button onClick={() => void unlockGroup()} disabled={busy !== null}
                        className="w-full rounded-full border border-suvai-border py-2.5 text-sm font-bold transition hover:border-suvai-gold active:scale-[0.98] disabled:opacity-60">
                        {busy === 'unlock' ? 'Reopening…' : 'Unlock — add more dishes'}
                      </button>
                      <p className="text-center text-xs text-suvai-muted">
                        You pay at checkout; everyone settles their share below.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-2.5">
                      <button disabled title={`Only the host${hostMember ? ` (${hostMember.name})` : ''} can place this order`}
                        className="btn-deep w-full rounded-full py-3.5 font-bold shadow-glow opacity-50">
                        Place group order
                      </button>
                      <p className="rounded-2xl bg-suvai-accentSoft px-4 py-3 text-center text-sm font-bold text-suvai-accent">
                        Locked — only the host{hostMember ? ` (${hostMember.name})` : ''} can place the order. Your share is below 🙏
                      </p>
                    </div>
                  )}
                  <button onClick={() => void fetchSplit(group, true)} disabled={busy === 'split'}
                    className="mt-2.5 w-full rounded-full border border-suvai-border py-2.5 text-sm font-bold transition hover:border-suvai-gold active:scale-[0.98] disabled:opacity-60">
                    {busy === 'split'
                      ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={16} tone="gold" />Refreshing split…</span>
                      : split ? 'Refresh split' : 'View split'}
                  </button>
                </section>

                {(split || group.locked) && splitEntries.length > 0 && (
                  <section className="animate-fade-up rounded-3xl border border-suvai-border bg-suvai-surface p-5 shadow-card"
                    aria-label="Bill split">
                    <h2 className="font-display text-lg font-extrabold">Split the bill</h2>
                    <ul className="mt-3 space-y-2.5">
                      {splitEntries.map((e, i) => (
                        <li key={`${e.name}-${i}`} className="flex items-center gap-3">
                          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-sm font-bold text-[#2A1B05]"
                            style={{ background: 'linear-gradient(135deg,#D9A441,#B07C1E)' }}>
                            {e.name.charAt(0).toUpperCase()}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-bold">{e.name}</span>
                            {e.detail && <span className="block truncate text-xs text-suvai-muted">{e.detail}</span>}
                          </span>
                          <span className="font-display text-lg font-extrabold">{money(Math.round(e.amount))}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 border-t border-dashed border-suvai-border pt-2.5 text-xs text-suvai-muted">
                      Shares include each person’s dishes plus an equal share of delivery & taxes.
                    </p>
                  </section>
                )}
              </aside>
            </div>
          </div>
        )}
      </main>
      <ConfirmDialog
        open={confirmCheckout && !!group}
        title="Place group order?"
        message={group ? `All ${group.items.reduce((a, i) => a + i.quantity, 0)} group items (${money(group.grandTotal)} incl. delivery) move to your cart and the group locks. You then choose address and payment at checkout.` : ''}
        note="This replaces your current solo cart. Members settle their split share with you."
        confirmLabel="Yes, go to checkout"
        cancelLabel="Not yet"
        busy={busy === 'checkout'}
        busyLabel="Preparing checkout…"
        onConfirm={() => void placeGroupOrder()}
        onCancel={() => setConfirmCheckout(false)}
      />
      {group && !group.ordered && group.items.length > 0 && (
        <div className="fixed inset-x-0 bottom-20 z-40 px-4 md:bottom-6">
          <div className="mx-auto flex max-w-5xl items-center gap-3 rounded-full border border-suvai-gold/50 bg-suvai-surface/95 p-2 pl-5 shadow-card backdrop-blur">
            <span className="min-w-0 flex-1 truncate text-sm font-bold">
              {group.items.reduce((a, i) => a + i.quantity, 0)} item(s) · {money(group.grandTotal)}
              {!isHost && <span className="block truncate text-xs font-semibold text-suvai-muted">Only the host{hostMember ? ` (${hostMember.name})` : ''} can place this order</span>}
            </span>
            <button onClick={() => setConfirmCheckout(true)}
              disabled={!isHost || busy !== null}
              title={!isHost ? 'Only the host can place this order' : undefined}
              className="btn-deep shrink-0 rounded-full px-6 py-3 font-bold shadow-glow transition hover:brightness-125 active:scale-[0.98] disabled:opacity-50">
              {busy === 'checkout' ? 'Preparing…' : group.locked ? 'Place group order' : 'Lock & place order'}
            </button>
          </div>
        </div>
      )}
      <BottomNav active="home" onNavigate={onNavigate} />
    </div>
  );
}
