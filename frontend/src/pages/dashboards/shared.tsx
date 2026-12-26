/**
 * Shared building blocks for the Admin / Restaurant / Delivery
 * dashboards. Additive only: reuses the app theme (heritage green /
 * gold / terracotta, Fraunces headings), existing API client and
 * order types. No existing screen or style is modified.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api, ApiClientError, type UserView } from '../../api/client';
import {
  statusLabel, type AdminOrderDetail, type AreaView, type OrderEventView,
  type OrderView, type PageResponse, type RestaurantView,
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
export const errText = (e: unknown, fallback: string) => {
  if (!(e instanceof ApiClientError)) return fallback;
  // Never surface technical network wording (hosts, ports, env vars).
  if (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504
    || /VITE_|localhost|port 8080|API gateway/i.test(e.message)) {
    return 'We could not reach Suvai just now — the kitchen may be waking up. Please try again in a moment.';
  }
  return e.message || fallback;
};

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

        <header className={`suvai-dash-hero suvai-dash-hero--${kind} mt-4 overflow-hidden rounded-card p-5 text-[#FFF3E2] shadow-card sm:p-7`}>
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
              <span className="text-suvai-muted">Your partner data, orders and actions load from your {requiredRole.toLowerCase()} account once you sign in.</span>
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
            {requiredRole.toLowerCase()} accounts, so partner data below will not load for this account.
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

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-suvai-border px-4 py-8 text-center">
      <img src="/suvai-icon.webp" alt="" width={48} height={48} loading="lazy"
        className="mx-auto h-12 w-12 rounded-2xl object-cover ring-1 ring-suvai-gold/60" />
      <p className="mt-3 font-display font-extrabold">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-suvai-muted">{body}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/** Friendly cold-start banner shown while a slow read retries. */
export function WakingBanner({ label = 'Waking up your kitchen…' }: { label?: string }) {
  return (
    <div role="status" className="suvai-waking flex items-center gap-3 rounded-card border border-suvai-gold/60 bg-[#FFF3E2] px-4 py-3 text-sm font-semibold text-[#8A5A00] shadow-card">
      <span aria-hidden className="suvai-waking-steam"><i /><i /><i /></span>
      <span>{label} This can take up to a minute after a quiet spell — hang tight, no need to refresh.</span>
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


/** Prominent assigned-delivery-partner card for an order. Shows the
 *  partner's name, phone, vehicle, area, online state and assigned
 *  time, or the waiting state when nobody is assigned yet. */
export function DeliveryPartnerCard({ order }: { order: OrderView }) {
  const partner = order.deliveryPartner;
  if (!partner) {
    const finished = ['DELIVERED', 'CANCELLED'].includes(order.status);
    return (
      <div className={`mt-3 rounded-card border px-4 py-3 ${finished
        ? 'border-suvai-border bg-suvai-surface text-suvai-muted'
        : 'border-[#E5B7AE] bg-[#FDF1EF] text-[#9C2B1B]'}`}>
        <p className="text-[11px] font-extrabold uppercase tracking-wide">Delivery partner</p>
        <p className="mt-0.5 font-display text-base font-extrabold">
          {finished ? 'No delivery partner was assigned'
            : 'Waiting for partner assignment'}
        </p>
        {!finished && (
          <p className="text-xs font-semibold">
            Admin will assign a partner; their details will appear here.
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="mt-3 rounded-card border border-[#B9D2C0] bg-[#EEF6F0] px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#176B34]">
            Delivery partner
          </p>
          <p className="mt-0.5 truncate font-display text-lg font-extrabold text-suvai-ink">
            {partner.name}
          </p>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${partner.online
          ? 'bg-[#176B34] text-white' : 'bg-suvai-cream text-suvai-muted'}`}>
          <span aria-hidden className={`h-2 w-2 rounded-full ${partner.online ? 'bg-white' : 'bg-suvai-muted'}`} />
          {partner.online ? 'Online' : 'Offline'}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <span className="text-suvai-muted">Phone</span>
        <a className="text-right font-bold underline" href={`tel:${partner.phone}`}>{partner.phone}</a>
        <span className="text-suvai-muted">Vehicle</span>
        <span className="text-right font-semibold">{partner.vehicle || '—'}</span>
        <span className="text-suvai-muted">Area</span>
        <span className="text-right font-semibold">{partner.area || '—'}</span>
        {order.assignedAt && (<>
          <span className="text-suvai-muted">Assigned</span>
          <span className="text-right font-semibold">{timeLabel(order.assignedAt)}</span>
        </>)}
      </div>
    </div>
  );
}

export function OrderCard({ order, actions, footer, onOpen, showPartner }: {
  order: OrderView;
  actions?: ReactNode;
  footer?: ReactNode;
  /** Opens the complete order detail (partner detail endpoint). */
  onOpen?: () => void;
  /** Show the prominent delivery-partner card (restaurant orders). */
  showPartner?: boolean;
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
        <span className="flex items-center gap-3">
          <span className="font-display text-base font-extrabold">{money(order.total)}</span>
          {onOpen && (
            <button type="button" onClick={onOpen}
              className="rounded-full border border-suvai-border bg-suvai-surface px-3.5 py-1.5 font-display text-xs font-extrabold transition active:scale-95">
              Details →
            </button>
          )}
        </span>
      </div>
      {showPartner && <DeliveryPartnerCard order={order} />}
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

export function Notice({ text, onClose, timeoutMs = 3500, kind = 'success' }: {
  text: string | null;
  onClose?: () => void;
  timeoutMs?: number;
  kind?: 'success' | 'error';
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
    <div role={kind === 'error' ? 'alert' : 'status'} className={`suvai-notice-in flex items-start gap-3 rounded-card border px-4 py-3 text-sm font-semibold shadow-card ${kind === 'error' ? 'border-[#E5B7AE] bg-[#FDF1EF] text-[#9C2B1B]' : 'border-suvai-gold/50 bg-suvai-surface'}`}>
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

/* ================= partner upgrade: modal, charts, detail ================= */

export const inputCls = 'w-full rounded-card border border-suvai-border bg-suvai-surface px-3.5 py-2.5 text-base outline-none transition focus:border-suvai-gold sm:text-sm';
export const labelCls = 'mb-1 block text-sm font-semibold';

/** Notice state with kind + sequence so repeats re-trigger auto-dismiss. */
export function useNotice() {
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeKind, setNoticeKind] = useState<'success' | 'error'>('success');
  const [noticeSeq, setNoticeSeq] = useState(0);
  const show = useCallback((text: string) => {
    setNoticeKind('success'); setNoticeSeq((n) => n + 1); setNotice(text);
  }, []);
  const showError = useCallback((text: string) => {
    setNoticeKind('error'); setNoticeSeq((n) => n + 1); setNotice(text);
  }, []);
  const clear = useCallback(() => setNotice(null), []);
  return { notice, noticeKind, noticeSeq, show, showError, clear };
}

/** Portal modal: bottom-sheet on mobile, centred card on larger screens.
 *  Portalled to <body> so `fixed` anchors to the viewport, not the
 *  transformed screen container. */
export function Modal({ title, subtitle, onClose, wide, bare, fullHeightMobile, children }: {
  title: string; subtitle?: string; onClose: () => void; wide?: boolean;
  /** Bare: no built-in header/padding — children own the full sheet design. */
  bare?: boolean;
  /** Full-height sheet on mobile (centred card on larger screens). */
  fullHeightMobile?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return createPortal(
    <div className="suvai-modal-backdrop fixed inset-0 z-[200] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
      role="dialog" aria-modal="true" aria-label={title}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`suvai-modal-sheet w-full ${wide ? 'max-w-3xl' : 'max-w-2xl'} overflow-y-auto overscroll-contain bg-suvai-surface text-suvai-ink shadow-card ${fullHeightMobile ? 'h-[100dvh] max-h-[100dvh] rounded-none sm:h-auto sm:max-h-[94dvh] sm:rounded-card' : 'max-h-[94dvh] rounded-t-3xl sm:rounded-card'} ${bare ? '' : 'p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5'}`}>
        {bare ? children : (<>
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-suvai-border sm:hidden" aria-hidden />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-xl font-extrabold sm:text-2xl">{title}</h3>
            {subtitle && <p className="mt-0.5 text-sm text-suvai-muted">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close"
            className="shrink-0 rounded-full border border-suvai-border px-3 py-1.5 font-display text-sm font-bold transition active:scale-95">
            ✕
          </button>
        </div>
        <div className="mt-4">{children}</div>
        </>)}
      </div>
    </div>,
    document.body,
  );
}

export function Toggle({ checked, onChange, label, busy, disabled }: {
  checked: boolean; onChange: (next: boolean) => void; label: string;
  busy?: boolean; disabled?: boolean;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      disabled={busy || disabled} onClick={() => onChange(!checked)}
      className="flex shrink-0 items-center gap-2 rounded-full border border-suvai-border bg-suvai-cream/60 py-1.5 pl-3 pr-1.5 text-sm font-bold transition active:scale-95 disabled:opacity-50">
      {busy ? 'Saving…' : checked ? 'On' : 'Off'}
      <span aria-hidden className={`relative h-6 w-11 rounded-full transition ${checked ? 'bg-[#176B34]' : 'bg-suvai-border'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

export function ChartCard({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="suvai-chart-card rounded-card border border-suvai-border bg-suvai-surface p-4 shadow-card sm:p-5">
      <h3 className="font-display text-base font-extrabold">{title}</h3>
      {sub && <p className="mb-3 mt-0.5 text-xs text-suvai-muted">{sub}</p>}
      <div className={sub ? '' : 'mt-3'}>{children}</div>
    </section>
  );
}

export interface ChartPoint { label: string; value: number; sub?: string }

/** Animated SVG area/line trend (e.g. 14-day revenue). */
export function TrendChart({ points, format = money, color = '#B5441A', emptyText }: {
  points: ChartPoint[]; format?: (n: number) => string; color?: string; emptyText?: string;
}) {
  const W = 640; const H = 210; const padL = 8; const padR = 8; const padT = 18; const padB = 30;
  const max = Math.max(...points.map((p) => p.value), 0);
  if (points.length === 0 || max <= 0) {
    return <EmptyState title="No data yet" body={emptyText ?? 'Once orders come in, the trend will draw itself here.'} />;
  }
  const x = (i: number) => padL + (i / Math.max(points.length - 1, 1)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - v / max) * (H - padT - padB);
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const area = `${line} L${x(points.length - 1).toFixed(1)},${H - padB} L${x(0).toFixed(1)},${H - padB} Z`;
  const peak = points.reduce((a, p) => (p.value > a.value ? p : a), points[0]);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img"
        aria-label={`Trend chart, peak ${format(peak.value)} on ${peak.label}`}>
        <defs>
          <linearGradient id="suvai-trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.38" />
            <stop offset="100%" stopColor={color} stopOpacity="0.03" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={padL} x2={W - padR} y1={y(max * f)} y2={y(max * f)}
            stroke="currentColor" strokeOpacity="0.12" strokeDasharray="3 5" />
        ))}
        <path d={area} fill="url(#suvai-trend-fill)" className="suvai-chart-fade" />
        <path d={line} fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round"
          strokeLinecap="round" className="suvai-chart-line" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.value)} r={p === peak ? 5 : 3.2}
            fill={p === peak ? '#C48A1A' : color} stroke="#FFF3E2" strokeWidth="1.6" className="suvai-chart-fade">
            <title>{`${p.label}: ${format(p.value)}${p.sub ? ` · ${p.sub}` : ''}`}</title>
          </circle>
        ))}
        <text x={x(points.indexOf(peak))} y={Math.max(y(peak.value) - 10, 12)} textAnchor="middle"
          fontSize="15" fontWeight="800" fill="currentColor">{format(peak.value)}</text>
        {points.map((p, i) => (i % 2 === 0 || i === points.length - 1) && (
          <text key={`l${i}`} x={x(i)} y={H - 8} textAnchor="middle" fontSize="12.5" fill="currentColor" opacity="0.65">
            {p.label}
          </text>
        ))}
      </svg>
      <p className="mt-1 text-xs text-suvai-muted">
        Peak {format(peak.value)} on {peak.label} · latest {format(points[points.length - 1].value)}
      </p>
    </div>
  );
}

/** Animated vertical bar chart (e.g. 14-day earnings). */
export function BarChart({ points, format = money, color = '#176B34', emptyText }: {
  points: ChartPoint[]; format?: (n: number) => string; color?: string; emptyText?: string;
}) {
  const max = Math.max(...points.map((p) => p.value), 0);
  if (points.length === 0 || max <= 0) {
    return <EmptyState title="No data yet" body={emptyText ?? 'Completed work will show up here day by day.'} />;
  }
  const peak = points.reduce((a, p) => (p.value > a.value ? p : a), points[0]);
  return (
    <div>
      <div className="flex h-44 items-end gap-1.5 sm:gap-2.5" role="img"
        aria-label={`Bar chart, peak ${format(peak.value)} on ${peak.label}`}>
        {points.map((p, i) => (
          <div key={i} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5 self-stretch">
            <span className={`text-[10px] font-extrabold ${p === peak ? '' : 'opacity-0'}`}>{format(p.value)}</span>
            <div title={`${p.label}: ${format(p.value)}${p.sub ? ` · ${p.sub}` : ''}`}
              className="suvai-chart-column w-full max-w-9 rounded-t-lg"
              style={{
                height: `${Math.max((p.value / max) * 72, p.value > 0 ? 4 : 1.5)}%`,
                background: p === peak
                  ? 'linear-gradient(180deg,#C48A1A,#B5441A)'
                  : `linear-gradient(180deg, ${color}, ${color}99)`,
                animationDelay: `${i * 45}ms`,
                opacity: p.value > 0 ? 1 : 0.35,
              }} />
            <span className="w-full truncate text-center text-[10px] text-suvai-muted">
              {i % 2 === 0 || i === points.length - 1 ? p.label : ' '}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-1 text-xs text-suvai-muted">
        Peak {format(peak.value)} on {peak.label} · total {format(points.reduce((a, p) => a + p.value, 0))}
      </p>
    </div>
  );
}

export interface DonutSlice { label: string; value: number; color: string }

/** Animated SVG donut with legend. */
export function DonutChart({ slices, centerValue, centerLabel, format = (n) => String(n), emptyText }: {
  slices: DonutSlice[]; centerValue: string; centerLabel: string;
  format?: (n: number) => string; emptyText?: string;
}) {
  const visible = slices.filter((s) => s.value > 0);
  const total = visible.reduce((a, s) => a + s.value, 0);
  if (total <= 0) {
    return <EmptyState title="No data yet" body={emptyText ?? 'The split will appear once there is activity to count.'} />;
  }
  const R = 62; const C = 2 * Math.PI * R;
  let offset = 0;
  const arcs = visible.map((s) => {
    const frac = s.value / total;
    const arc = { ...s, frac, dash: `${Math.max(frac * C - 2.5, 0)} ${C}`, start: -offset * C };
    offset += frac;
    return arc;
  });
  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg viewBox="0 0 160 160" className="h-36 w-36 shrink-0" role="img"
        aria-label={`${centerLabel}: ${centerValue}`}>
        <circle cx="80" cy="80" r={R} fill="none" stroke="currentColor" strokeOpacity="0.08" strokeWidth="20" />
        {arcs.map((a) => (
          <circle key={a.label} cx="80" cy="80" r={R} fill="none" stroke={a.color} strokeWidth="20"
            strokeDasharray={a.dash} strokeDashoffset={a.start}
            transform="rotate(-90 80 80)" className="suvai-donut-seg">
            <title>{`${a.label}: ${format(a.value)} (${Math.round(a.frac * 100)}%)`}</title>
          </circle>
        ))}
        <text x="80" y="78" textAnchor="middle" fontSize="24" fontWeight="800" fill="currentColor">{centerValue}</text>
        <text x="80" y="98" textAnchor="middle" fontSize="11.5" fill="currentColor" opacity="0.65">{centerLabel}</text>
      </svg>
      <ul className="min-w-44 flex-1 space-y-2 text-sm">
        {arcs.map((a) => (
          <li key={a.label} className="flex items-center gap-2.5">
            <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: a.color }} />
            <span className="min-w-0 flex-1 truncate font-semibold">{a.label}</span>
            <span className="shrink-0 font-display font-extrabold">{format(a.value)}</span>
            <span className="w-10 shrink-0 text-right text-xs text-suvai-muted">{Math.round(a.frac * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Horizontal ranked bars (top dishes, workload). */
export function BarList({ items, format = (n) => String(n), emptyText }: {
  items: { label: string; value: number; sub?: string; color?: string }[];
  format?: (n: number) => string; emptyText?: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 0);
  if (items.length === 0 || max <= 0) {
    return <EmptyState title="Nothing ranked yet" body={emptyText ?? 'Rankings appear once orders come in.'} />;
  }
  return (
    <ul className="space-y-3">
      {items.map((item, i) => (
        <li key={`${item.label}-${i}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-semibold">
              <span className="mr-1.5 font-display font-extrabold text-suvai-gold">{i + 1}.</span>
              {item.label}
              {item.sub && <span className="ml-2 text-xs font-normal text-suvai-muted">{item.sub}</span>}
            </span>
            <span className="shrink-0 font-display font-extrabold">{format(item.value)}</span>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-suvai-cream">
            <div className="suvai-chart-bar h-full rounded-full"
              style={{
                width: `${Math.max((item.value / max) * 100, 2)}%`,
                background: item.color ?? 'linear-gradient(90deg,#124A2A,#C48A1A,#B5441A)',
                animationDelay: `${i * 70}ms`,
              }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Last `days` calendar-day buckets (oldest first) summed from orders. */
export function dayBuckets<T>(
  rows: T[], days: number, dateOf: (row: T) => string, valueOf: (row: T) => number,
): (ChartPoint & { count: number })[] {
  const out: (ChartPoint & { count: number })[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const dayRows = rows.filter((r) => {
      const rd = new Date(dateOf(r));
      return `${rd.getFullYear()}-${rd.getMonth()}-${rd.getDate()}` === key;
    });
    out.push({
      label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
      value: dayRows.reduce((a, r) => a + valueOf(r), 0),
      count: dayRows.length,
      sub: `${dayRows.length} order${dayRows.length === 1 ? '' : 's'}`,
    });
  }
  return out;
}

/** Monday 00:00 of the current week, local time. */
export function startOfWeek(): Date {
  const now = new Date();
  const sinceMonday = (now.getDay() + 6) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday);
}
export const inThisWeek = (iso: string) => new Date(iso).getTime() >= startOfWeek().getTime();

export const STATUS_COLORS: Record<string, string> = {
  PLACED: '#C48A1A', ACCEPTED: '#176B34', PREPARING: '#B5441A',
  WAITING_PARTNER_ASSIGNMENT: '#9C2B1B', PARTNER_ASSIGNED: '#274B8F',
  PICKED_UP: '#3E6FB5', ON_THE_WAY: '#124A2A', NEARBY: '#7A4E9E',
  DELIVERED: '#124A2A', CANCELLED: '#9C2B1B', PAYMENT_PENDING: '#8A5E12',
};
export function statusSlices(orders: OrderView[]): DonutSlice[] {
  const counts = new Map<string, number>();
  for (const o of orders) counts.set(o.status, (counts.get(o.status) ?? 0) + 1);
  return [...counts.entries()]
    .map(([status, value]) => ({ label: statusLabel(status), value, color: STATUS_COLORS[status] ?? '#8A5E12' }))
    .sort((a, b) => b.value - a.value);
}

export function StatusTimeline({ events, status }: { events?: OrderEventView[] | null; status: string }) {
  const list = [...(events ?? [])].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  if (list.length === 0) {
    return (
      <p className="text-sm text-suvai-muted">
        Current status: <b className="text-suvai-ink">{statusLabel(status)}</b>. No status events were
        returned for this order.
      </p>
    );
  }
  return (
    <ol className="relative space-y-4 border-l-2 border-dashed border-suvai-border pl-5">
      {list.map((e, i) => (
        <li key={`${e.toStatus}-${e.createdAt}-${i}`} className="relative">
          <span aria-hidden className="absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-suvai-surface"
            style={{ background: STATUS_COLORS[e.toStatus] ?? '#C48A1A' }} />
          <p className="text-sm font-bold">{statusLabel(e.toStatus)}</p>
          <p className="text-xs text-suvai-muted">
            {timeLabel(e.createdAt)}{e.fromStatus ? ` · from ${statusLabel(e.fromStatus)}` : ''}
          </p>
          {e.note && <p className="mt-0.5 text-sm text-suvai-muted">{e.note}</p>}
        </li>
      ))}
    </ol>
  );
}

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-sm">
      <span className="shrink-0 text-suvai-muted">{label}</span>
      <span className="min-w-0 text-right font-semibold">{value ?? '—'}</span>
    </div>
  );
}
function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-card border border-suvai-border bg-suvai-cream/50 p-4">
      <h4 className="font-display text-base font-extrabold">{title}</h4>
      <div className="mt-2">{children}</div>
    </section>
  );
}
const prettyEnum = (v: string | null | undefined) =>
  v ? v.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—';

/** Complete order detail body shared by restaurant + delivery modals. */
export function OrderDetailView({ detail }: { detail: AdminOrderDetail }) {
  const o = detail.order;
  const cod = detail.codCollectAmount > 0 || o.paymentStatus === 'COD_PENDING';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={o.status} />
        <span className="text-sm text-suvai-muted">{timeLabel(o.createdAt)} · ETA {o.etaMinutes} mins</span>
        {o.contactless && <span className="rounded-full bg-suvai-cream px-2.5 py-1 text-[11px] font-extrabold">Contactless</span>}
        {o.couponCode && <span className="rounded-full bg-[#FFF3E2] px-2.5 py-1 text-[11px] font-extrabold text-[#8A5A00]">Coupon {o.couponCode}</span>}
      </div>
      {cod && o.status !== 'DELIVERED' && o.status !== 'CANCELLED' && (
        <p className="rounded-card border border-suvai-gold/60 bg-[#FFF3E2] px-4 py-3 font-display text-base font-extrabold text-[#8A5A00]">
          Collect {money(detail.codCollectAmount > 0 ? detail.codCollectAmount : o.total)} in cash on delivery
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <DetailSection title="Items">
          <ul className="space-y-2 text-sm">
            {o.items.map((i, idx) => (
              <li key={`${i.dishId}-${idx}`} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-full ${i.veg ? 'bg-[#176B34]' : 'bg-[#9C2B1B]'}`} />
                  <b>{i.quantity} × {i.name}</b>
                  <span className="block text-xs text-suvai-muted">
                    {money(i.unitPrice)} each
                    {i.addons?.length ? ` · add-ons: ${i.addons.join(', ')} (+${money(i.addonTotal)})` : ''}
                    {i.spiceLevel ? ` · ${prettyEnum(i.spiceLevel)}` : ''}
                    {i.instructions ? ` · “${i.instructions}”` : ''}
                  </span>
                </span>
                <span className="shrink-0 font-semibold">{money(i.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 border-t border-suvai-border pt-2">
            <DetailRow label="Item subtotal" value={money(o.itemSubtotal)} />
            {o.couponDiscount > 0 && <DetailRow label="Coupon discount" value={`−${money(o.couponDiscount)}`} />}
            <DetailRow label="Delivery fee" value={money(o.deliveryFee)} />
            <DetailRow label="GST" value={money(o.gst)} />
            <DetailRow label="Platform fee" value={money(o.platformFee)} />
            {o.tip > 0 && <DetailRow label="Tip" value={money(o.tip)} />}
            <DetailRow label="Total" value={<span className="font-display text-base font-extrabold">{money(o.total)}</span>} />
          </div>
        </DetailSection>
        <div className="space-y-4">
          <DetailSection title="Customer & delivery">
            <DetailRow label="Receiver" value={detail.customer.receiverName ?? o.receiverName} />
            <DetailRow label="Phone" value={detail.customer.receiverPhone ?? o.receiverPhone} />
            {detail.customer.accountName && <DetailRow label="Account" value={detail.customer.accountName} />}
            {detail.customer.email && <DetailRow label="Email" value={detail.customer.email} />}
            <DetailRow label="Address" value={detail.address.fullAddress || o.address} />
            {detail.address.label && <DetailRow label="Label" value={detail.address.label} />}
            {o.scheduledAt && <DetailRow label="Scheduled" value={timeLabel(o.scheduledAt)} />}
            {o.instructions && <DetailRow label="Instructions" value={o.instructions} />}
          </DetailSection>
          <DetailSection title="Restaurant & payment">
            <DetailRow label="Restaurant" value={`${detail.restaurant.name}${detail.restaurant.area ? ` · ${detail.restaurant.area}` : ''}`} />
            {detail.restaurant.cuisines && <DetailRow label="Cuisines" value={detail.restaurant.cuisines} />}
            {detail.restaurant.phone && <DetailRow label="Restaurant phone" value={detail.restaurant.phone} />}
            <DetailRow label="Payment" value={`${prettyEnum(o.paymentMethod)} · ${prettyEnum(o.paymentStatus)}`} />
            {o.paymentRef && <DetailRow label="Payment ref" value={o.paymentRef} />}
          </DetailSection>
        </div>
      </div>
      <DeliveryPartnerCard order={o} />
      {detail.group && (
        <DetailSection title={`Group order ${detail.group.code}`}>
          <DetailRow label="Host" value={detail.group.hostName} />
          <DetailRow label="Members" value={detail.group.memberCount} />
          <DetailRow label="Group total" value={money(detail.group.grandTotal)} />
          <ul className="mt-2 space-y-1 text-sm">
            {detail.group.members.map((m) => (
              <li key={m.userId} className="flex justify-between gap-3">
                <span>{m.displayName}{m.host ? ' (host)' : ''} · {m.itemCount} items</span>
                <span className="font-semibold">{money(m.subtotal)}</span>
              </li>
            ))}
          </ul>
        </DetailSection>
      )}
      <DetailSection title="Status timeline">
        <StatusTimeline events={o.events} status={o.status} />
      </DetailSection>
      <p className="text-xs text-suvai-muted">Last updated {timeLabel(detail.updatedAt)}</p>
    </div>
  );
}

/** Hook: fetch complete detail for a partner order endpoint prefix. */
export function useOrderDetail(endpointPrefix: string, showError: (t: string) => void) {
  const [detail, setDetail] = useState<AdminOrderDetail | null>(null);
  const [detailCode, setDetailCode] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const openDetail = useCallback(async (order: OrderView) => {
    setDetailCode(order.orderCode); setDetail(null); setDetailLoading(true);
    try {
      const data = await api.getFresh<AdminOrderDetail>(
        `${endpointPrefix}/${encodeURIComponent(order.orderCode)}`);
      // Defensive: accept a bare OrderView if the service returns one.
      setDetail(data && (data as AdminOrderDetail).order ? data : {
        order: data as unknown as OrderView,
        customer: { userId: order.userId ?? 0, accountName: null, email: null, mobile: null,
          receiverName: order.receiverName, receiverPhone: order.receiverPhone },
        address: { label: order.addressLabel, flat: null, street: null, landmark: null,
          city: null, pinCode: null, fullAddress: order.address },
        restaurant: { id: order.restaurantId, name: order.restaurantName, area: null,
          cuisines: null, rating: null, ratingCount: null, deliveryTime: null,
          costForTwo: null, pureVeg: null, openNow: null, phone: null },
        group: null,
        codCollectAmount: order.paymentStatus === 'COD_PENDING' ? order.total : 0,
        updatedAt: order.createdAt,
      });
    } catch (e) {
      showError(errText(e, `Could not load details for order ${order.orderCode}.`));
      setDetailCode(null);
    } finally { setDetailLoading(false); }
  }, [endpointPrefix, showError]);
  const closeDetail = useCallback(() => { setDetailCode(null); setDetail(null); }, []);
  const detailModal = detailCode ? (
    <Modal wide title={`Order ${detailCode}`} subtitle="Complete order details" onClose={closeDetail}>
      {detailLoading && !detail
        ? <LoadingRows label="Loading complete order details" />
        : detail ? <OrderDetailView detail={detail} /> : null}
    </Modal>
  ) : null;
  return { openDetail, closeDetail, detailModal, detail };
}

export const useMemoSlices = (orders: OrderView[]) => useMemo(() => statusSlices(orders), [orders]);
