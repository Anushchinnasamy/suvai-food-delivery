import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiClientError } from '../api/client';
import { ACTIVE_STATUSES, statusLabel, type OrderView, type TrackingView } from '../api/types';
import { downloadInvoicePdf, type InvoiceData } from '../api/invoicePdf';
import { BottomNav, type NavTab } from '../components/BottomNav';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { localImage } from '../utils/images';
import { SmartImage, SuvaiSpinner } from '../components/Spinner';
import { useAutoDismiss } from '../hooks/useAutoDismiss';
import { liveEta, fmtEtaTime } from '../utils/eta';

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
  check: 'M20 6 9 17l-5-5',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-14v6l4 2',
  home: 'm3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  refresh: 'M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6',
  receipt: 'M5 2h14v20l-2-1.5L15 22l-2-1.5L11 22l-2-1.5L7 22l-2-1.5V2Zm4 6h6M9 12h6',
  star: 'm12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1Z',
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.13.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.45c.9.34 1.84.57 2.8.7A2 2 0 0 1 22 16.9Z',
  chef: 'M6 13.9A4 4 0 0 1 7.4 6a5.5 5.5 0 0 1 9.2 0A4 4 0 0 1 18 13.9V21H6Z',
  scooter: 'M5 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0Zm10 0a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM7 17h6l2-6h4M13 5h3l2 6',
};

type Tab = 'all' | 'active' | 'past' | 'cancelled';
const LIVE_STATUSES = [...ACTIVE_STATUSES, 'PAYMENT_PENDING'];
const CANCELLABLE_STATUSES = ['PLACED', 'ACCEPTED', 'PAYMENT_PENDING'];
const STEP_LABELS = ['Order confirmed', 'Preparing', 'On the way', 'Delivered'];
function stepIndex(status: string): number {
  if (status === 'DELIVERED') return 3;
  if (['PICKED_UP', 'ON_THE_WAY', 'NEARBY'].includes(status)) return 2;
  if (['PREPARING', 'WAITING_PARTNER_ASSIGNMENT', 'PARTNER_ASSIGNED'].includes(status)) return 1;
  return 0;
}
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Orders: live tracking card + past orders, all from order/tracking services. */
export function OrdersScreen({ onTrack, onReorder, onNavigate }: {
  onTrack: (orderCode: string) => void;
  onReorder: (order: OrderView) => Promise<void>;
  onNavigate: (t: NavTab) => void;
}) {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [tracking, setTracking] = useState<Record<string, TrackingView>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('all');
  const [pendingCancel, setPendingCancel] = useState<OrderView | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(t);
  }, []);

  const load = useCallback(async () => {
    try {
      const list = await api.get<OrderView[]>('/api/v1/orders');
      setOrders(list); setError(null);
      const act = list.filter((o) => LIVE_STATUSES.includes(o.status));
      const entries = await Promise.all(act.map(async (o) => {
        try { return [o.orderCode, await api.get<TrackingView>(`/api/v1/tracking/orders/${o.orderCode}`)] as const; }
        catch { return null; }
      }));
      setTracking(Object.fromEntries(entries.filter(Boolean) as [string, TrackingView][]));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Could not load orders');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = window.setInterval(load, 15000); return () => window.clearInterval(t); }, [load]);
  const noticeFading = useAutoDismiss(notice, () => setNotice(null));

  const active = useMemo(() => orders.filter((o) => LIVE_STATUSES.includes(o.status)), [orders]);
  const cancelled = useMemo(() => orders.filter((o) => o.status === 'CANCELLED'), [orders]);
  const past = useMemo(() => orders.filter((o) => o.status === 'DELIVERED'), [orders]);
  const shownPast = tab === 'all' || tab === 'past' ? past : tab === 'cancelled' ? cancelled : [];
  const showActive = tab === 'all' || tab === 'active';

  async function invoice(order: OrderView) {
    setBusy(`inv-${order.orderCode}`);
    try {
      const inv = await api.get<InvoiceData>(`/api/v1/orders/${order.orderCode}/invoice`);
      downloadInvoicePdf(inv); setNotice(`Invoice ${inv.invoiceNo} downloaded`);
    } catch (e) { setNotice(e instanceof ApiClientError ? e.message : 'Could not download invoice'); }
    finally { setBusy(null); }
  }
  async function reorder(order: OrderView) {
    setBusy(`re-${order.orderCode}`);
    try { await onReorder(order); }
    catch (e) { setNotice(e instanceof ApiClientError ? e.message : 'Could not reorder'); }
    finally { setBusy(null); }
  }
  async function cancelOrder(order: OrderView) {
    setBusy(`cancel-${order.orderCode}`);
    try {
      await api.post<TrackingView>(`/api/v1/tracking/orders/${order.orderCode}/cancel`, {});
      setNotice(order.paymentStatus === 'WALLET_DEBITED' || order.paymentStatus.startsWith('WALLET')
        ? `Order cancelled. ₹${order.total} refunded to your Suvai wallet.`
        : order.paymentStatus === 'PAID'
          ? `Order cancelled. ₹${order.total} refund is on its way to your payment method.`
          : 'Order cancelled. No payment was taken.');
      await load();
      setTab('cancelled');
    } catch (e) {
      setNotice(e instanceof ApiClientError ? e.message : 'Could not cancel order');
      await load();
    } finally { setBusy(null); setPendingCancel(null); }
  }

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'all', label: 'All Orders', count: orders.length },
    { id: 'active', label: 'Active', count: active.length },
    { id: 'past', label: 'Past Orders', count: past.length },
    { id: 'cancelled', label: 'Cancelled', count: cancelled.length },
  ];

  return (
    <div className="min-h-dvh pb-24 md:pb-12" style={{ color: ink }}>
      <main className="animate-slide-in mx-auto max-w-7xl px-4 pt-8 sm:px-6">
        <p className="text-xs font-bold uppercase tracking-[0.25em]" style={{ color: gold }}>Your order history</p>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-4xl font-black sm:text-5xl" style={{ color: ink }}>My Orders</h1>
            <p className="mt-1" style={{ color: muted }}>Track your cravings, revisit favourites — all your delicious history in one place.</p>
          </div>
          <button onClick={load} className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold"
            style={{ borderColor: 'rgb(var(--suvai-border))', color: ink }}>
            <Icon d={P.refresh} size={15} /> Refresh
          </button>
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold transition active:scale-95"
              style={tab === t.id
                ? { background: deep, color: '#FFF3E2', borderColor: deep }
                : { borderColor: 'rgb(var(--suvai-border))', color: ink, background: 'rgb(var(--suvai-surface))' }}>
              {t.label}
              <span className="rounded-full px-1.5 text-xs" style={tab === t.id
                ? { background: 'rgba(255,243,226,.25)' } : { background: 'rgb(var(--suvai-accent-soft))', color: deep }}>{t.count}</span>
            </button>
          ))}
        </div>

        {loading && (
          <div className="mt-6 space-y-4" aria-label="Loading orders"><p className="flex items-center gap-2 font-bold" style={{ color: ink }}><SuvaiSpinner size={26} tone="gold" />Loading your orders…</p>
            {[0, 1].map((i) => (
              <div key={i} className="overflow-hidden rounded-card border shadow-card" style={{ borderColor: 'rgb(var(--suvai-border))' }}>
                <div className="skeleton h-40" />
                <div className="space-y-2.5 p-5">
                  <div className="skeleton h-5 w-1/3 rounded-full" />
                  <div className="skeleton h-3.5 w-1/2 rounded-full" />
                  <div className="skeleton h-10 w-40 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        )}
        {error && !loading && <div className="tone-danger mt-6 rounded-card px-4 py-4 text-sm font-medium">{error}</div>}
        {!loading && !error && orders.length === 0 && (
          <div className="mt-8 rounded-card px-5 py-14 text-center shadow-card" style={{ background: 'rgb(var(--suvai-surface))' }}>
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full" style={{ background: 'rgb(var(--suvai-accent-soft))', color: deep }}>
              <Icon d={P.receipt} size={28} />
            </div>
            <h2 className="font-display mt-4 text-2xl font-bold">No orders yet</h2>
            <p className="mt-1 text-sm" style={{ color: muted }}>Your live and past orders will appear here.</p>
            <button onClick={() => onNavigate('home')} className="mt-5 rounded-full px-6 py-3 font-bold text-white" style={{ background: deep }}>
              Browse restaurants
            </button>
          </div>
        )}

        {showActive && active.map((o) => {
          const tr = tracking[o.orderCode];
          const step = stepIndex(o.status);
          const eta = liveEta(tr ?? o, now);
          return (
            <article key={o.orderCode} className="animate-fade-up mt-6 overflow-hidden rounded-card border shadow-card"
              style={{ background: 'rgb(var(--suvai-surface))', borderColor: 'rgb(var(--suvai-gold) / .55)' }}>
              <div className="flex flex-wrap items-center gap-3 border-b px-5 py-3" style={{ borderColor: 'rgb(var(--suvai-border))' }}>
                <span className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-black uppercase tracking-wide"
                  style={{ background: 'rgb(var(--suvai-accent-soft))', color: deep }}>
                  <span className="relative flex h-2 w-2">
                    <span className="absolute h-full w-full animate-ping rounded-full opacity-60" style={{ background: deep }} />
                    <span className="h-2 w-2 rounded-full" style={{ background: deep }} />
                  </span>
                  Live · {o.status === 'PAYMENT_PENDING' ? 'Payment pending' : statusLabel(o.status)}
                </span>
                <span className="text-sm" style={{ color: muted }}>Order <b style={{ color: ink }}>#{o.orderCode}</b> · Placed {fmtDate(o.createdAt)}, {fmtTime(o.createdAt)}</span>
                <span className="ml-auto inline-flex flex-wrap items-center gap-1.5 text-sm font-bold" style={{ color: ink }}>
                  <Icon d={P.clock} size={16} />
                  {eta.delayed ? 'Revised arrival' : 'Arriving'} by {fmtEtaTime(eta.etaAt)} · ~{eta.etaMinutes} min
                  {eta.delayed && (
                    <span className="rounded-full px-2 py-0.5 text-[11px] font-extrabold"
                      style={{ background: '#FEF3C7', color: '#92400E' }}>
                      Delayed by {eta.delayMinutes} min
                      {eta.originalEtaAt ? ` · was ${fmtEtaTime(eta.originalEtaAt)}` : ''}
                    </span>
                  )}
                </span>
                <button onClick={() => onTrack(o.orderCode)} className="rounded-full border px-4 py-1.5 text-sm font-bold"
                  style={{ borderColor: gold, color: ink }}>View details</button>
              </div>
              <div className="grid gap-6 px-5 py-5 lg:grid-cols-[1fr_1.6fr]">
                <div>
                  <div className="flex -space-x-3">
                    {o.items.slice(0, 3).map((i) => (
                      <img key={i.dishId} src={localImage(null, i.name)} alt={i.name}
                        className="h-14 w-14 rounded-full border-2 object-cover" style={{ borderColor: 'rgb(var(--suvai-surface))' }} />
                    ))}
                  </div>
                  <h3 className="font-display mt-3 text-2xl font-bold">{o.restaurantName}</h3>
                  <ul className="mt-1 text-sm" style={{ color: muted }}>
                    {o.items.map((i) => <li key={i.dishId}>{i.name} × {i.quantity}</li>)}
                  </ul>
                  <p className="mt-3 font-bold">Total paid ₹{o.total} <span className="text-xs font-medium" style={{ color: muted }}>· {o.paymentMethod}</span></p>
                </div>
                <div>
                  <div className="flex items-start">
                    {STEP_LABELS.map((label, idx) => (
                      <div key={label} className="relative flex flex-1 flex-col items-center text-center">
                        {idx > 0 && <span className="absolute left-[-50%] top-5 h-0.5 w-full" style={{ background: idx <= step ? deep : 'rgb(var(--suvai-border))' }} />}
                        <span className="relative z-10 flex h-10 w-10 items-center justify-center rounded-full border-2"
                          style={idx <= step
                            ? { background: deep, color: '#FFF3E2', borderColor: idx === step ? gold : deep }
                            : { background: 'rgb(var(--suvai-surface))', color: muted, borderColor: 'rgb(var(--suvai-border))' }}>
                          <Icon d={idx < step ? P.check : idx === 1 ? P.chef : idx === 2 ? P.scooter : idx === 3 ? P.home : P.check} size={18} />
                        </span>
                        <span className="mt-2 text-xs font-bold sm:text-sm" style={{ color: idx <= step ? ink : muted }}>{label}</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 h-1.5 overflow-hidden rounded-full" style={{ background: 'rgb(var(--suvai-border))' }}>
                    <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(8, (tr?.progress ?? step / 3) * 100)}%`, background: `linear-gradient(90deg, ${deep}, ${gold})` }} />
                  </div>
                  {tr?.partner ? (
                    <div className="mt-4 flex items-center gap-3 rounded-card border px-4 py-3" style={{ borderColor: 'rgb(var(--suvai-border))' }}>
                      <span className="flex h-11 w-11 items-center justify-center rounded-full font-display text-lg font-black"
                        style={{ background: 'rgb(var(--suvai-accent-soft))', color: deep }}>{tr.partner.name.charAt(0)}</span>
                      <div className="min-w-0">
                        <p className="font-bold">{tr.partner.name}</p>
                        <p className="text-xs" style={{ color: muted }}>Your delivery partner · {tr.partner.vehicle} · {tr.partner.trips} trips</p>
                      </div>
                      <span className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold"
                        style={{ background: 'rgb(var(--suvai-accent-soft))', color: deep }}>
                        <Icon d={P.star} size={12} filled /> {tr.partner.rating}
                      </span>
                      {tr.partner.phone && (
                        <a href={`tel:${tr.partner.phone}`} aria-label="Call delivery partner"
                          className="flex h-10 w-10 items-center justify-center rounded-full text-white" style={{ background: deep }}>
                          <Icon d={P.phone} size={17} />
                        </a>
                      )}
                    </div>
                  ) : (
                    <p className="mt-4 text-sm" style={{ color: muted }}>Delivery partner will be assigned shortly. Track live for updates.</p>
                  )}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button onClick={() => onTrack(o.orderCode)} className="rounded-full px-6 py-2.5 font-bold text-white" style={{ background: deep }}>
                      Track order
                    </button>
                    {CANCELLABLE_STATUSES.includes(o.status) && (
                      <button onClick={() => setPendingCancel(o)} disabled={busy === `cancel-${o.orderCode}`}
                        className="rounded-full border px-6 py-2.5 font-bold transition active:scale-95 disabled:opacity-60"
                        style={{ borderColor: '#C4502B', color: '#C4502B', background: 'transparent' }}>
                        {busy === `cancel-${o.orderCode}` ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={18} tone="gold" />Cancelling…</span> : 'Cancel order'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          );
        })}

        {shownPast.length > 0 && (
          <section className="mt-10">
            <h2 className="font-display text-3xl font-bold">{tab === 'cancelled' ? 'Cancelled Orders' : 'Past Orders'}</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shownPast.map((o) => (
                <article key={o.orderCode} className="animate-fade-up overflow-hidden rounded-card border shadow-card"
                  style={{ background: 'rgb(var(--suvai-surface))', borderColor: 'rgb(var(--suvai-border))' }}>
                  <div className="relative">
                    <div className="h-40"><SmartImage src={localImage(null, `${o.items[0]?.name ?? ''} ${o.restaurantName}`)} alt={o.restaurantName}
                      className="h-full w-full object-cover" /></div>
                    <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black"
                      style={o.status === 'DELIVERED'
                        ? { background: 'rgb(var(--suvai-accent-soft))', color: deep }
                        : { background: '#F6DDD3', color: '#9A3B14' }}>
                      {o.status === 'DELIVERED' && <Icon d={P.check} size={12} />}{statusLabel(o.status)}
                    </span>
                  </div>
                  <div className="p-4">
                    <p className="text-xs" style={{ color: muted }}>Order #{o.orderCode} · {fmtDate(o.createdAt)}, {fmtTime(o.createdAt)}</p>
                    <h3 className="font-display mt-1 text-xl font-bold leading-tight">{o.restaurantName}</h3>
                    <ul className="mt-1 text-sm" style={{ color: muted }}>
                      {o.items.slice(0, 2).map((i) => <li key={i.dishId} className="truncate">{i.name} × {i.quantity}</li>)}
                      {o.items.length > 2 && <li style={{ color: gold }}>+{o.items.length - 2} more</li>}
                    </ul>
                    <div className="mt-4 flex items-center gap-2 border-t pt-3" style={{ borderColor: 'rgb(var(--suvai-border))' }}>
                      <div className="mr-auto">
                        <p className="text-lg font-black">₹{o.total}</p>
                        <p className="text-xs" style={{ color: muted }}>for {o.items.reduce((a, i) => a + i.quantity, 0)} items</p>
                      </div>
                      {o.status === 'DELIVERED' && (
                        <>
                          <button onClick={() => reorder(o)} disabled={busy === `re-${o.orderCode}`}
                            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-bold disabled:opacity-60"
                            style={{ borderColor: gold, color: ink }}>
                            {busy === `re-${o.orderCode}` ? <><SuvaiSpinner size={18} tone="gold" />Adding…</> : <><Icon d={P.refresh} size={14} /> Reorder</>}
                          </button>
                          <button onClick={() => onTrack(o.orderCode)} aria-label="Rate order"
                            className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: 'rgb(var(--suvai-border))', color: gold }}>
                            <Icon d={P.star} size={16} />
                          </button>
                        </>
                      )}
                      <button onClick={() => invoice(o)} disabled={busy === `inv-${o.orderCode}`}
                        className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-bold disabled:opacity-60"
                        style={{ borderColor: 'rgb(var(--suvai-border))', color: ink }}>
                        {busy === `inv-${o.orderCode}` ? <><SuvaiSpinner size={18} tone="gold" />Preparing…</> : <><Icon d={P.receipt} size={14} /> Invoice</>}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {!loading && !error && orders.length > 0 && ((tab === 'active' && active.length === 0) || (tab !== 'active' && shownPast.length === 0 && !(tab === 'all' && active.length > 0))) && (
          <p className="mt-10 text-center" style={{ color: muted }}>No {tab === 'all' ? '' : tab} orders here yet.</p>
        )}

        <ConfirmDialog
          open={pendingCancel !== null}
          title="Cancel this order?"
          message={pendingCancel ? <>Your order from <b style={{ color: ink }}>{pendingCancel.restaurantName}</b> will be cancelled and the kitchen will stop preparing it.</> : undefined}
          details={pendingCancel ? (
            <div className="space-y-1.5">
              <div className="flex justify-between gap-3"><span style={{ color: muted }}>Order</span><b>#{pendingCancel.orderCode}</b></div>
              <div className="flex justify-between gap-3"><span style={{ color: muted }}>Items</span><span className="text-right font-medium">{pendingCancel.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}</span></div>
              <div className="flex justify-between gap-3 border-t border-dashed pt-1.5" style={{ borderColor: 'rgb(var(--suvai-border))' }}>
                <span style={{ color: muted }}>Total · {pendingCancel.paymentMethod}</span><b>₹{pendingCancel.total}</b>
              </div>
            </div>
          ) : undefined}
          note={pendingCancel
            ? pendingCancel.paymentStatus === 'WALLET_DEBITED' || pendingCancel.paymentStatus.startsWith('WALLET')
              ? <>₹{pendingCancel.total} will be refunded to your Suvai wallet.</>
              : pendingCancel.paymentStatus === 'PAID'
                ? <>₹{pendingCancel.total} will be refunded to your original payment method.</>
                : 'No payment was taken for this order, so there is nothing to refund.'
            : undefined}
          confirmLabel="Yes, cancel order"
          cancelLabel="Keep order"
          busy={pendingCancel !== null && busy === `cancel-${pendingCancel.orderCode}`}
          busyLabel="Cancelling…"
          onConfirm={() => { if (pendingCancel) void cancelOrder(pendingCancel); }}
          onCancel={() => setPendingCancel(null)}
        />

        {notice && (
          <button onClick={() => setNotice(null)}
            className={`animate-fade-up fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md rounded-xl border px-4 py-3 text-sm font-semibold text-white shadow-card md:bottom-6 ${noticeFading ? 'toast-fading' : ''}`}
            style={{ background: deep, borderColor: 'rgb(var(--suvai-border))' }}>
            {notice}
          </button>
        )}
      </main>
      <BottomNav active="orders" onNavigate={onNavigate} />
    </div>
  );
}
