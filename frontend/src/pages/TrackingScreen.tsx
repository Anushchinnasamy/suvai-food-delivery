import { useEffect, useRef, useState } from 'react';
import { api, apiUrl, ApiClientError } from '../api/client';
import type { TrackingView } from '../api/types';
import { BottomNav, type NavTab } from '../components/BottomNav';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PageLoader, SuvaiSpinner } from '../components/Spinner';
import { KitchenAnimation } from '../components/KitchenAnimation';
import { useAutoDismiss } from '../hooks/useAutoDismiss';
import { liveEta, fmtEtaTime } from '../utils/eta';

/**
 * Live tracking (Model 1 design): styled route visual with restaurant /
 * partner / home pins (no external map tiles), animated timeline, ETA +
 * distance, partner card, delivery OTP, cancel, rating + tip.
 * Live updates: SSE via fetch streaming (Authorization header), with
 * 5-second polling fallback if the stream drops.
 */
export function TrackingScreen({ orderCode, onBack, onNavigate, onReorder }: {
  orderCode: string;
  onBack: () => void;
  onNavigate: (t: NavTab) => void;
  onReorder: (orderCode: string) => Promise<void>;
}) {
  const [track, setTrack] = useState<TrackingView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reorderBusy, setReorderBusy] = useState(false);
  const [foodStars, setFoodStars] = useState(0);
  const [partnerStars, setPartnerStars] = useState(0);
  const [comment, setComment] = useState('');
  const [tip, setTip] = useState(0);
  const [rated, setRated] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const lastStatus = useRef<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  // Tick so the ETA countdown/revised arrival updates between polls.
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(t);
  }, []);

  function apply(v: TrackingView) {
    if (lastStatus.current && lastStatus.current !== v.status) setToast(`🔔 ${v.headline}`);
    lastStatus.current = v.status;
    setTrack(v);
    if (v.foodRating) { setRated(true); setFoodStars(v.foodRating); setPartnerStars(v.partnerRating ?? 0); }
  }

  useEffect(() => {
    let cancelled = false;
    let poll: number | undefined;
    async function pollOnce() {
      try {
        const v = await api.get<TrackingView>(`/api/v1/tracking/orders/${orderCode}`);
        if (!cancelled) { apply(v); setError(null); }
        return v;
      } catch (e) {
        if (!cancelled) setError(e instanceof ApiClientError ? e.message : 'Could not load tracking');
        return null;
      }
    }
    async function stream() {
      const first = await pollOnce();
      if (!first || first.status === 'DELIVERED' || first.status === 'CANCELLED') return;
      try {
        const token = localStorage.getItem('suvai.accessToken');
        const res = await fetch(apiUrl(`/api/v1/tracking/orders/${orderCode}/stream`), {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok || !res.body) throw new Error('stream unavailable');
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done || cancelled) break;
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split('\n\n');
          buffer = chunks.pop() ?? '';
          for (const chunk of chunks) {
            const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'));
            if (dataLine) {
              try { apply(JSON.parse(dataLine.slice(5)) as TrackingView); } catch { /* keep polling */ }
            }
          }
        }
      } catch { /* fall through to polling */ }
      if (!cancelled) {
        poll = window.setInterval(async () => {
          const v = await pollOnce();
          if (v && (v.status === 'DELIVERED' || v.status === 'CANCELLED') && poll) window.clearInterval(poll);
        }, 5000);
      }
    }
    stream();
    return () => { cancelled = true; if (poll) window.clearInterval(poll); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderCode]);

  const toastFading = useAutoDismiss(toast, () => setToast(null));

  async function cancelOrder() {
    setBusy(true);
    try {
      apply(await api.post<TrackingView>(`/api/v1/tracking/orders/${orderCode}/cancel`, {}));
      setToast('Order cancelled. Refund is on its way where applicable.');
    } catch (e) {
      setToast(e instanceof ApiClientError ? e.message : 'Could not cancel');
    } finally { setBusy(false); setShowCancel(false); }
  }
  async function submitRating() {
    if (foodStars === 0) { setToast('Tap the stars to rate your food'); return; }
    setBusy(true);
    try {
      apply(await api.post<TrackingView>(`/api/v1/tracking/orders/${orderCode}/rating`,
        { foodRating: foodStars, partnerRating: partnerStars || null, comment, tip }));
      setRated(true);
      setToast('Thanks for your rating! ⭐');
    } catch (e) {
      setToast(e instanceof ApiClientError ? e.message : 'Could not save rating');
    } finally { setBusy(false); }
  }

  if (!track) {
    return (
      <div className="min-h-dvh bg-suvai-cream px-5 py-10 text-center">
        <button onClick={onBack} className="mb-6 flex h-10 w-10 items-center justify-center rounded-full bg-suvai-surface font-semibold shadow-card">←</button>
        {error
          ? <div className="rounded-card tone-danger px-4 py-4 font-medium">{error}
              <span className="block text-sm">Is tracking-service running on port 8086?</span></div>
          : <PageLoader label="Loading live tracking…" />}
      </div>
    );
  }

  const delivered = track.status === 'DELIVERED';
  const cancelledOrder = track.status === 'CANCELLED';
  // Partner position along a quadratic bezier route (restaurant -> home).
  const t = Math.min(1, Math.max(0.04, track.progress));
  const px = (1 - t) * (1 - t) * 40 + 2 * (1 - t) * t * 180 + t * t * 320;
  const py = (1 - t) * (1 - t) * 150 + 2 * (1 - t) * t * 30 + t * t * 120;

  return (
    <div className="min-h-dvh bg-suvai-cream pb-24 md:pb-10">
      <header className="border-b border-suvai-border">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <button onClick={onBack} className="flex h-10 w-10 items-center justify-center rounded-full bg-suvai-surface font-semibold shadow-card">←</button>
          <div>
            <h1 className="font-extrabold leading-tight">{track.headline}</h1>
            <div className="text-xs text-suvai-muted">{track.restaurantName} · {track.orderCode}</div>
          </div>
          <button onClick={() => setShowHelp(true)}
            className="ml-auto rounded-full bg-suvai-surface px-4 py-2 text-sm font-semibold text-suvai-primary shadow-card">Help</button>
        </div>
      </header>

      <main className="animate-slide-in mx-auto max-w-3xl space-y-4 px-4 pt-4">
        <KitchenAnimation status={track.status} restaurantName={track.restaurantName} />
        {/* Styled route visual — no external map tiles */}
        <section className="relative overflow-hidden rounded-card bg-gradient-to-br from-[#124A2A] via-[#0E3A21] to-[#102018] shadow-card">
          <svg viewBox="0 0 360 190" className="block w-full" role="img" aria-label="Delivery route">
            {[30, 70, 110, 150].map((y) => (
              <line key={y} x1="0" y1={y} x2="360" y2={y} stroke="#FFBE82" strokeWidth="7" opacity="0.10" />
            ))}
            {[60, 130, 200, 270].map((x) => (
              <line key={x} x1={x} y1="0" x2={x} y2="190" stroke="#FFBE82" strokeWidth="7" opacity="0.10" />
            ))}
            <path d="M40 150 Q180 30 320 120" fill="none" stroke="#D8C7B2" strokeWidth="5"
              strokeLinecap="round" strokeDasharray="2 9" />
            <path d="M40 150 Q180 30 320 120" fill="none" stroke="#15803D" strokeWidth="5"
              strokeLinecap="round" pathLength={100}
              strokeDasharray={`${track.progress * 100} 100`}
              style={{ transition: 'stroke-dasharray 1.2s ease' }} />
          </svg>
          <div className="absolute" style={{ left: '6%', top: '68%' }}>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-suvai-primary text-lg shadow-card">🍽️</span>
            <span className="mt-0.5 block max-w-24 truncate text-[11px] font-extrabold">{track.restaurantName}</span>
          </div>
          <div className="absolute" style={{ right: '5%', top: '52%' }}>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-suvai-ink text-lg shadow-card">🏠</span>
            <span className="mt-0.5 block text-[11px] font-extrabold">Home</span>
          </div>
          {!delivered && !cancelledOrder && (
            <div className="absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-1000 ease-out"
              style={{ left: `${(px / 360) * 100}%`, top: `${(py / 190) * 100}%` }}>
              <span className="animate-pop flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-suvai-accent text-xl shadow-card">🛵</span>
            </div>
          )}
          {delivered && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/40">
              <div className="animate-pop text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-suvai-accentSoft">
                  <svg viewBox="0 0 52 52" className="h-10 w-10">
                    <path className="check-draw" fill="none" stroke="#15803D" strokeWidth="5"
                      strokeLinecap="round" strokeLinejoin="round" d="M14 27l8 8 16-17" />
                  </svg>
                </div>
                <div className="mt-1 font-extrabold text-suvai-accent">Delivered</div>
              </div>
            </div>
          )}
        </section>

        {!cancelledOrder && (
          <section className="flex items-center justify-between rounded-card bg-suvai-surface px-5 py-4 shadow-card">
            <div>
              {(() => {
                const eta = liveEta(track, now);
                return (<>
                  <div key={eta.etaMinutes} className="animate-pop text-2xl font-extrabold">
                    {delivered ? 'Delivered' : `${eta.etaMinutes} mins`}
                  </div>
                  <div className="text-xs font-semibold text-suvai-muted">
                    {delivered ? 'Enjoy your meal!'
                      : `${eta.delayed ? 'revised arrival' : 'arriving'} by ${fmtEtaTime(eta.etaAt)}`}
                  </div>
                  {!delivered && eta.delayed && (
                    <div className="mt-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-800">
                      Delayed by {eta.delayMinutes} min
                      {eta.originalEtaAt ? ` · originally ${fmtEtaTime(eta.originalEtaAt)}` : ''}
                    </div>
                  )}
                  {!delivered && track.status === 'NEARBY' && (
                    <div className="mt-1 text-[11px] font-semibold text-suvai-muted">
                      Partner nearby — share your OTP; ETA holds until the partner confirms delivery
                    </div>
                  )}
                  {!delivered && track.status === 'WAITING_PARTNER_ASSIGNMENT' && (
                    <div className="mt-1 text-[11px] font-semibold text-suvai-muted">
                      ETA updates until a partner is assigned
                    </div>
                  )}
                </>);
              })()}
            </div>
            <div className="text-right">
              <div className="text-2xl font-extrabold">{delivered ? '0' : track.distanceKm} km</div>
              <div className="text-xs font-semibold text-suvai-muted">distance remaining</div>
            </div>
            {!delivered && (
              <div className="rounded-xl bg-suvai-cream px-3 py-2 text-center">
                <div className="text-[11px] font-bold text-suvai-muted">DELIVERY OTP</div>
                <div className="text-lg font-extrabold tracking-[0.3em] text-suvai-primary">{track.deliveryOtp}</div>
              </div>
            )}
          </section>
        )}

        {track.partner && !cancelledOrder && (
          <section className="animate-fade-up rounded-card bg-suvai-surface p-5 shadow-card">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-suvai-primary text-lg font-extrabold text-white">
                {track.partner.name.charAt(0)}
              </span>
              <div className="flex-1">
                <div className="font-extrabold">{track.partner.name}</div>
                <div className="text-sm text-suvai-muted">
                  ★ {track.partner.rating} · {track.partner.trips.toLocaleString()} trips · {track.partner.vehicle}
                </div>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button onClick={() => setToast(`📞 Calling ${track.partner!.name} (simulated)…`)}
                className="flex-1 rounded-xl bg-suvai-accent py-2.5 font-semibold text-white transition active:scale-95">📞 Call</button>
              <button onClick={() => setToast(`💬 Message sent to ${track.partner!.name} (simulated)`)}
                className="flex-1 rounded-xl border border-suvai-border py-2.5 font-semibold transition active:scale-95">💬 Message</button>
            </div>
          </section>
        )}

        <section className="rounded-card bg-suvai-surface p-5 shadow-card">
          <h2 className="font-extrabold">Order status</h2>
          <ol className="mt-3">
            {track.timeline.map((step, i) => (
              <li key={step.status} className="relative flex gap-3 pb-5 last:pb-0">
                {i < track.timeline.length - 1 && (
                  <span className={`absolute left-[13px] top-7 h-[calc(100%-24px)] w-0.5 rounded transition-colors duration-700 ${
                    step.state === 'done' ? 'bg-suvai-accent' : 'bg-suvai-border'}`} />
                )}
                <span className={`z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold transition ${
                  step.state === 'done' ? 'animate-pop bg-suvai-accent text-white'
                    : step.state === 'current' ? 'animate-pulse bg-suvai-primary text-white'
                    : 'bg-suvai-cream text-suvai-muted'}`}>
                  {step.state === 'done' ? '✓' : i + 1}
                </span>
                <div className="flex flex-1 items-baseline justify-between gap-2">
                  <span className={`font-bold ${step.state === 'pending' ? 'text-suvai-muted' : ''}`}>{step.label}</span>
                  {step.at && (
                    <span className="text-xs font-semibold text-suvai-muted">
                      {new Date(step.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
          {cancelledOrder && <p className="mt-2 font-bold">This order was cancelled.</p>}
        </section>

        <section className="rounded-card bg-suvai-surface p-5 text-sm shadow-card">
          <h2 className="font-extrabold">Order summary</h2>
          <div className="mt-2 divide-y divide-suvai-border">
            {track.items.map((i) => (
              <div key={i.dishId} className="flex justify-between py-2">
                <span>{i.quantity} × {i.name}</span><span className="font-semibold">₹{i.lineTotal}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between border-t border-dashed border-suvai-border pt-2 font-extrabold">
            <span>Total · {track.paymentMethod} ({track.paymentStatus})</span><span>₹{track.total}</span>
          </div>
          <div className="mt-1 text-suvai-muted">📍 {track.address}</div>
          {track.tipAdded > 0 && <div className="mt-1 font-bold text-suvai-accent">Tip added: ₹{track.tipAdded} 🙏</div>}
        </section>

        {track.cancellable && (
          <button onClick={() => setShowCancel(true)} disabled={busy}
            className="w-full rounded-xl tone-danger py-3.5 font-semibold transition active:scale-[0.99] disabled:opacity-60">
            {busy ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="gold" />Cancelling…</span> : 'Cancel order'}
          </button>
        )}

        {delivered && (
          <section className="animate-fade-up rounded-card bg-suvai-surface p-5 shadow-card">
            <h2 className="font-extrabold">{rated ? 'Your rating' : 'Rate your order'}</h2>
            <div className="mt-3 text-sm font-bold text-suvai-muted">Food</div>
            <Stars value={foodStars} onChange={rated ? undefined : setFoodStars} />
            <div className="mt-2 text-sm font-bold text-suvai-muted">Delivery partner</div>
            <Stars value={partnerStars} onChange={rated ? undefined : setPartnerStars} />
            {!rated && (
              <>
                <input value={comment} onChange={(e) => setComment(e.target.value)}
                  placeholder="Tell us more (optional)"
                  className="mt-3 w-full rounded-xl border border-suvai-border px-3.5 py-2.5 outline-none focus:border-suvai-primary" />
                <div className="mt-3 text-sm font-bold text-suvai-muted">Add a tip for your partner</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {[0, 20, 30, 50].map((t) => (
                    <button key={t} onClick={() => setTip(t)}
                      className={`rounded-full border px-4 py-1.5 text-sm font-bold transition ${
                        tip === t ? 'border-suvai-accent bg-suvai-accent text-white' : 'border-suvai-border'}`}>
                      {t === 0 ? 'No tip' : `₹${t}`}
                    </button>
                  ))}
                </div>
                <button onClick={submitRating} disabled={busy}
                  className="mt-4 w-full rounded-xl bg-suvai-primary py-3.5 font-semibold text-white shadow-card transition active:scale-[0.99] disabled:opacity-60">
                  {busy ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="cream" />Submitting…</span> : <>Submit rating{tip > 0 ? ` + ₹${tip} tip` : ''}</>}
                </button>
              </>
            )}
            <button disabled={reorderBusy} onClick={async () => {
                setReorderBusy(true);
                try { await onReorder(orderCode); }
                catch (e) { setToast(e instanceof ApiClientError ? e.message : 'Could not reorder'); }
                finally { setReorderBusy(false); }
              }}
              className="mt-3 w-full rounded-xl bg-suvai-accent py-3.5 font-extrabold text-white shadow-card transition active:scale-[0.99] disabled:opacity-70">
              {reorderBusy ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={20} tone="cream" />Adding items…</span> : 'Reorder same items'}
            </button>
          </section>
        )}
      </main>

      <ConfirmDialog
        open={showCancel}
        title="Cancel this order?"
        message={<>Your order from <b>{track.restaurantName}</b> will be cancelled and the kitchen will stop preparing it.</>}
        details={(
          <div className="space-y-1.5">
            <div className="flex justify-between gap-3"><span className="text-suvai-muted">Order</span><b>#{track.orderCode}</b></div>
            <div className="flex justify-between gap-3"><span className="text-suvai-muted">Items</span><span className="text-right font-medium">{track.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}</span></div>
            <div className="flex justify-between gap-3 border-t border-dashed border-suvai-border pt-1.5">
              <span className="text-suvai-muted">Total · {track.paymentMethod}</span><b>₹{track.total}</b>
            </div>
          </div>
        )}
        note={track.paymentStatus === 'WALLET_DEBITED' || track.paymentStatus.startsWith('WALLET')
          ? <>₹{track.total} will be refunded to your Suvai wallet.</>
          : track.paymentStatus === 'PAID'
            ? <>₹{track.total} will be refunded to your original payment method.</>
            : 'No payment was taken for this order, so there is nothing to refund.'}
        confirmLabel="Yes, cancel order"
        cancelLabel="Keep order"
        busy={busy}
        busyLabel="Cancelling…"
        onConfirm={() => void cancelOrder()}
        onCancel={() => setShowCancel(false)}
      />
      {showHelp && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/45 sm:items-center" onClick={() => setShowHelp(false)}>
          <div className="animate-slide-in w-full max-w-md rounded-t-card bg-suvai-surface p-6 shadow-card sm:rounded-card"
            onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-extrabold">Help with this order</h3>
            <div className="mt-3 space-y-2">
              {['Order is late', 'Missing or wrong item', 'Quality issue', 'Payment / refund issue'].map((issue) => (
                <button key={issue}
                  onClick={() => { setShowHelp(false); setToast(`Support ticket raised: ${issue} (simulated)`); }}
                  className="w-full rounded-xl border border-suvai-border px-4 py-3 text-left font-bold transition active:scale-[0.99]">
                  {issue}
                </button>
              ))}
            </div>
            <button onClick={() => setShowHelp(false)}
              className="mt-4 w-full rounded-xl bg-suvai-cream py-3 font-semibold">Close</button>
          </div>
        </div>
      )}
      {toast && (
        <button onClick={() => setToast(null)}
          className={`animate-fade-up fixed inset-x-4 bottom-24 z-[60] mx-auto max-w-md rounded-xl bg-suvai-deep border border-suvai-border px-4 py-3 text-sm font-semibold text-white shadow-card md:bottom-6 ${toastFading ? 'toast-fading' : ''}`}>
          {toast}
        </button>
      )}
      <BottomNav active="orders" onNavigate={onNavigate} />
    </div>
  );
}

function Stars({ value, onChange }: { value: number; onChange?: (v: number) => void }) {
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((s) => (
        <button key={s} disabled={!onChange} onClick={() => onChange?.(s)} aria-label={`${s} stars`}
          className={`text-3xl leading-none transition active:scale-125 ${s <= value ? 'text-amber-500' : 'text-suvai-border'}`}>
          ★
        </button>
      ))}
    </div>
  );
}
