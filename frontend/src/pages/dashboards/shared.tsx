/**
 * Shared building blocks for the Admin / Restaurant / Delivery
 * dashboards. Additive only: reuses the app theme (heritage green /
 * gold / terracotta, Fraunces headings), existing API client and
 * order types. No existing screen or style is modified.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiClientError, type UserView } from '../../api/client';
import {
  statusLabel, type AreaView, type OrderView, type PageResponse, type RestaurantView,
} from '../../api/types';
import '../../styles/dashboards.css';

export type DashboardKind = 'admin' | 'restaurant' | 'delivery';

/** Partner roles see ONLY their own dashboard — never customer screens.
 *  PLATFORM_ADMIN is the seeded first-admin role; ADMIN is issued
 *  through Partner Accounts. Both are the admin dashboard. */
export const isAdminRole = (role?: string | null) => role === 'ADMIN' || role === 'PLATFORM_ADMIN';
export function dashboardKindForRole(role?: string | null): DashboardKind | null {
  if (isAdminRole(role)) return 'admin';
  if (role === 'RESTAURANT') return 'restaurant';
  if (role === 'DELIVERY') return 'delivery';
  return null;
}

export const money = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
export const isToday = (iso: string) => {
  const d = new Date(iso); const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
};
export const timeLabel = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const errText = (e: unknown, fallback: string) =>
  e instanceof ApiClientError ? e.message : fallback;

/** Orders visible to the signed-in account (GET /api/v1/orders).
 *  Status changes go through the existing advance/cancel endpoints,
 *  which enforce the order state machine on the server. */
export function useOrders(enabled: boolean) {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) { setOrders([]); setLoading(false); return; }
    setLoading(true);
    try {
      setOrders(await api.getFresh<OrderView[]>('/api/v1/orders'));
      setError(null);
    } catch (e) {
      setError(errText(e, 'Could not load orders. Please try again.'));
    } finally { setLoading(false); }
  }, [enabled]);

  useEffect(() => { void refresh(); }, [refresh]);

  const act = useCallback(async (order: OrderView, run: () => Promise<OrderView>, done: string) => {
    setBusyCode(order.orderCode); setNotice(null);
    try {
      const updated = await run();
      setOrders((prev) => prev.map((o) => (o.orderCode === updated.orderCode ? updated : o)));
      setNotice(done);
      return true;
    } catch (e) {
      setNotice(errText(e, 'That update could not be saved. Please refresh and try again.'));
      return false;
    } finally { setBusyCode(null); }
  }, []);

  const advance = useCallback((order: OrderView, toStatus: string, done: string) =>
    act(order, () => api.post<OrderView>(`/api/v1/orders/${order.orderCode}/advance`, { toStatus }), done), [act]);
  const cancel = useCallback((order: OrderView, done: string) =>
    act(order, () => api.post<OrderView>(`/api/v1/orders/${order.orderCode}/cancel`), done), [act]);

  return { orders, loading, error, refresh, advance, cancel, busyCode, notice, setNotice };
}

/** Public catalog snapshot: every restaurant in Chennai + areas. */
export function useCatalog() {
  const [restaurants, setRestaurants] = useState<RestaurantView[]>([]);
  const [areas, setAreas] = useState<AreaView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [page, areaList] = await Promise.all([
        api.get<PageResponse<RestaurantView>>('/api/v1/catalog/restaurants?area=Chennai&size=100&sort=rating'),
        api.get<AreaView[]>('/api/v1/catalog/areas'),
      ]);
      setRestaurants(page.items); setAreas(areaList); setError(null);
    } catch (e) {
      setError(errText(e, 'Could not load the catalog. The service may be waking up — try again in a minute.'));
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return { restaurants, areas, loading, error, refresh };
}

const TABS: { kind: DashboardKind; label: string }[] = [
  { kind: 'admin', label: 'Admin' },
  { kind: 'restaurant', label: 'Restaurant' },
  { kind: 'delivery', label: 'Delivery' },
];

export function DashboardShell({ kind, title, script, subtitle, user, requiredRole, onBack, onSwitch, onLogin, onLogout, sections, activeSection, onSectionSelect, children }: {
  kind: DashboardKind;
  title: string;
  script: string;
  subtitle: string;
  user: UserView | null;
  /** JWT role this dashboard is built for, e.g. 'ADMIN'. */
  requiredRole: string;
  onBack: () => void;
  onSwitch: (kind: DashboardKind) => void;
  onLogin: () => void;
  onLogout?: () => void;
  /** In-dashboard section anchors (admin shell navigation). */
  sections?: { id: string; label: string }[];
  /** When set with onSectionSelect, section buttons act as tabs. */
  activeSection?: string;
  onSectionSelect?: (id: string) => void;
  children: ReactNode;
}) {
  const roleOk = !!user && dashboardKindForRole(user.role) === kind;
  // Signed-in partner on their own dashboard: isolated shell only —
  // no Back into customer screens, no switching to other dashboards.
  const isolated = roleOk;
  const shellName = kind === 'admin' ? 'Suvai Admin' : kind === 'restaurant' ? 'Suvai Restaurant' : 'Suvai Delivery';
  return (
    <div className="suvai-dash min-h-dvh w-full bg-suvai-cream text-suvai-ink">
      <div className={`mx-auto w-full max-w-7xl px-4 pt-5 sm:px-6 lg:px-8 ${isolated ? 'pb-14' : 'pb-28 lg:pb-14'}`}>
        {isolated ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-2.5 font-display text-lg font-extrabold">
              <img src="/suvai-icon.webp" alt="" width={36} height={36}
                className="h-9 w-9 rounded-xl object-cover ring-1 ring-suvai-gold/60" />
              {shellName}
            </p>
            <div className="flex items-center gap-3">
              <span className="hidden text-sm text-suvai-muted sm:block">
                {user?.name}{user?.username ? ` · @${user.username}` : ''}
              </span>
              {onLogout && (
                <button onClick={onLogout}
                  className="rounded-full border border-suvai-border bg-suvai-surface px-4 py-2 font-display text-sm font-bold shadow-card transition active:scale-95">
                  Logout
                </button>
              )}
            </div>
          </div>
        ) : (
          <button onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-full border border-suvai-border bg-suvai-surface px-3.5 py-1.5 font-display text-sm font-bold shadow-card transition active:scale-95">
            <span aria-hidden>←</span> Back
          </button>
        )}

        <header className="suvai-dash-hero mt-4 overflow-hidden rounded-card p-5 text-[#FFF3E2] shadow-card sm:p-7">
          <p className="font-script text-xl text-[#EBCB8B] sm:text-2xl">{script}</p>
          <h1 className="mt-1 font-display text-3xl font-extrabold sm:text-4xl">{title}</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-[#FFF3E2]/85 sm:text-base">{subtitle}</p>
          {isolated && sections && sections.length > 0 ? (
            <nav aria-label={`${shellName} sections`} className="mt-5 flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap">
              {sections.map((s) => (
                <button key={s.id}
                  aria-current={activeSection === s.id ? 'page' : undefined}
                  onClick={() => onSectionSelect
                    ? onSectionSelect(s.id)
                    : document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 font-display text-sm font-bold transition active:scale-95 ${
                    activeSection === s.id
                      ? 'bg-[#FFF3E2] text-[#124A2A] shadow-card'
                      : 'bg-white/10 text-[#FFF3E2] hover:bg-white/20'}`}>
                  {s.label}
                </button>
              ))}
            </nav>
          ) : !isolated && (
          <nav aria-label="Dashboards" className="mt-5 flex flex-wrap gap-2">
            {TABS.map((t) => (
              <button key={t.kind} onClick={() => onSwitch(t.kind)} aria-current={t.kind === kind ? 'page' : undefined}
                className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 font-display text-sm font-bold transition active:scale-95 ${
                  t.kind === kind ? 'bg-[#FFF3E2] text-[#124A2A] shadow-card' : 'bg-white/10 text-[#FFF3E2] hover:bg-white/20'}`}>
                {t.label}
              </button>
            ))}
          </nav>
          )}
        </header>

        {!user && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-card border border-suvai-gold/50 bg-suvai-surface p-4 shadow-card">
            <p className="min-w-0 flex-1 text-sm">
              <b>Sign in to load account data.</b>{' '}
              <span className="text-suvai-muted">Catalog figures below are public; orders and actions need your {requiredRole.toLowerCase()} account.</span>
            </p>
            <button onClick={onLogin}
              className="rounded-full bg-suvai-primary px-5 py-2.5 font-display text-sm font-bold text-white shadow-card transition active:scale-95">
              Login
            </button>
          </div>
        )}
        {user && !roleOk && (
          <div className="mt-4 rounded-card border border-suvai-border bg-suvai-surface p-4 text-sm shadow-card" role="note">
            Signed in as <b>{user.name}</b> ({user.role.toLowerCase()} account). This dashboard is built for{' '}
            {requiredRole.toLowerCase()} accounts, so figures below cover only the orders and catalog data
            visible to your account.
          </div>
        )}
        {user && roleOk && (
          <p className="mt-4 text-sm text-suvai-muted">
            Signed in as <b className="text-suvai-ink">{user.name}</b> · {user.role.toLowerCase()} account
          </p>
        )}

        <div className="mt-5 space-y-5">{children}</div>
      </div>
    </div>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">{children}</section>;
}

export function StatCard({ value, label, sub, bg }: { value: string; label: string; sub: string; bg: string }) {
  return (
    <div className="flex items-center gap-3 rounded-card border border-suvai-border bg-suvai-surface p-4 shadow-card">
      <span aria-hidden className="h-11 w-1.5 shrink-0 rounded-full" style={{ background: bg }} />
      <span className="min-w-0">
        <span className="block truncate font-display text-2xl font-extrabold">{value}</span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block truncate text-xs text-suvai-muted">{sub}</span>
      </span>
    </div>
  );
}

export function Section({ title, action, id, children }: { title: string; action?: ReactNode; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-5 rounded-card border border-suvai-border bg-suvai-surface p-4 shadow-card sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-extrabold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-card border border-dashed border-suvai-border px-4 py-8 text-center">
      <img src="/suvai-icon.webp" alt="" width={48} height={48} loading="lazy"
        className="mx-auto h-12 w-12 rounded-2xl object-cover ring-1 ring-suvai-gold/60" />
      <p className="mt-3 font-display font-extrabold">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-suvai-muted">{body}</p>
    </div>
  );
}

export function LoadingRows({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="space-y-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="suvai-dash-skeleton h-20 rounded-card border border-suvai-border" />
      ))}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  PLACED: 'bg-[#FFF3E2] text-[#8A5A00]',
  ACCEPTED: 'bg-[#E4F2E4] text-[#176B34]',
  PREPARING: 'bg-[#FDEBD7] text-[#B5441A]',
  WAITING_PARTNER_ASSIGNMENT: 'bg-[#F6E3E0] text-[#9C2B1B] ring-1 ring-[#9C2B1B]/40',
  PARTNER_ASSIGNED: 'bg-[#E7EEFB] text-[#274B8F]',
  PICKED_UP: 'bg-[#E7EEFB] text-[#274B8F]',
  ON_THE_WAY: 'bg-[#E7EEFB] text-[#274B8F]',
  NEARBY: 'bg-[#E7EEFB] text-[#274B8F]',
  DELIVERED: 'bg-[#124A2A] text-[#FFF3E2]',
  CANCELLED: 'bg-[#F6E3E0] text-[#9C2B1B]',
  PAYMENT_PENDING: 'bg-[#FFF3E2] text-[#8A5A00]',
};

export function StatusPill({ status }: { status: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold ${STATUS_STYLES[status] ?? 'bg-suvai-cream text-suvai-muted'}`}>
      {statusLabel(status)}
    </span>
  );
}

export function OrderCard({ order, actions, footer }: {
  order: OrderView;
  actions?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <article className="rounded-card border border-suvai-border bg-suvai-cream/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display font-extrabold">{order.restaurantName}</p>
          <p className="text-xs text-suvai-muted">
            {order.orderCode} · {timeLabel(order.createdAt)} · {order.receiverName}
          </p>
        </div>
        <StatusPill status={order.status} />
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {order.items.map((i, idx) => (
          <li key={`${i.dishId}-${idx}`} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">
              <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-full ${i.veg ? 'bg-[#176B34]' : 'bg-[#9C2B1B]'}`} />
              {i.quantity} × {i.name}
              {i.addons?.length ? <span className="text-suvai-muted"> ({i.addons.join(', ')})</span> : null}
            </span>
            <span className="shrink-0 font-semibold">{money(i.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-suvai-border pt-3 text-sm">
        <span className="text-suvai-muted">
          {order.paymentMethod} · {order.paymentStatus.replace(/_/g, ' ').toLowerCase()}
        </span>
        <span className="font-display text-base font-extrabold">{money(order.total)}</span>
      </div>
      {footer}
      {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
    </article>
  );
}

export function ActionButton({ children, onClick, busy, tone = 'primary' }: {
  children: ReactNode;
  onClick: () => void;
  busy?: boolean;
  tone?: 'primary' | 'ghost' | 'danger';
}) {
  const cls = tone === 'primary'
    ? 'bg-suvai-primary text-white shadow-card'
    : tone === 'danger'
      ? 'border border-[#E5B7AE] bg-[#FDF1EF] text-[#9C2B1B]'
      : 'border border-suvai-border bg-suvai-surface text-suvai-ink';
  return (
    <button onClick={onClick} disabled={busy}
      className={`rounded-full px-4 py-2 font-display text-sm font-bold transition active:scale-95 disabled:opacity-50 ${cls}`}>
      {busy ? 'Saving…' : children}
    </button>
  );
}

export function Notice({ text, onClose, timeoutMs = 3500 }: {
  text: string | null;
  onClose?: () => void;
  timeoutMs?: number;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!text || !closeRef.current) return undefined;
    const timer = window.setTimeout(() => closeRef.current?.(), timeoutMs);
    return () => window.clearTimeout(timer);
  }, [text, timeoutMs]);

  if (!text) return null;
  return (
    <div role="status" className="flex items-start gap-3 rounded-card border border-suvai-gold/50 bg-suvai-surface px-4 py-3 text-sm font-semibold shadow-card">
      <p className="min-w-0 flex-1">{text}</p>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Dismiss notification"
          className="-mr-1 shrink-0 rounded-full px-2 py-0.5 text-base leading-none text-suvai-muted transition hover:bg-suvai-cream hover:text-suvai-ink active:scale-95">
          ×
        </button>
      )}
    </div>
  );
}

export function RefreshButton({ onClick, busy }: { onClick: () => void; busy?: boolean }) {
  return (
    <button onClick={onClick} disabled={busy}
      className="rounded-full border border-suvai-border bg-suvai-cream px-3.5 py-1.5 font-display text-sm font-bold transition active:scale-95 disabled:opacity-50">
      {busy ? 'Refreshing…' : 'Refresh'}
    </button>
  );
}
