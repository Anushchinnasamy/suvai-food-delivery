import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { OrderView } from '../api/types';
import { SuvaiSpinner } from './Spinner';

const COLORS = ['#B5441A', '#176B34', '#D9A441', '#E86A33', '#7C4A12', '#4CC26B'];

/** Full-screen celebration shown immediately after payment / COD order. */
export function OrderPlacedCelebration({ order, onTrack, onOrders, onHome }: {
  order: OrderView;
  onTrack: () => void;
  onOrders: () => void;
  onHome: () => void;
}) {
  const [seconds, setSeconds] = useState(6);
  const acted = useRef(false);
  const trackRef = useRef(onTrack);
  trackRef.current = onTrack;
  const burst = useMemo(() => Array.from({ length: 42 }, (_, i) => ({
    angle: `${(360 / 42) * i + (i % 5) * 3}deg`,
    delay: `${(i % 9) * 0.045}s`,
    color: COLORS[i % COLORS.length],
    round: i % 4 === 0,
  })), []);
  const falling = useMemo(() => Array.from({ length: 44 }, (_, i) => ({
    left: `${(i * 89) % 100}%`, delay: `${(i % 14) * 0.09}s`, color: COLORS[i % COLORS.length],
  })), []);

  useEffect(() => {
    const tick = window.setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    const go = window.setTimeout(() => { if (!acted.current) { acted.current = true; trackRef.current(); } }, 6000);
    return () => { window.clearInterval(tick); window.clearTimeout(go); };
  }, []);

  const choose = (fn: () => void) => { acted.current = true; fn(); };
  const eta = order.scheduledAt
    ? `Scheduled for ${new Date(order.scheduledAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    : `Arriving in about ${order.etaMinutes} mins`;

  return (
    <div className="kolam-bg relative min-h-dvh overflow-hidden px-5 py-8" role="status" aria-live="polite">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {falling.map((c, i) => (
          <span key={i} className="confetti-piece" style={{ left: c.left, background: c.color, animationDelay: c.delay }} />
        ))}
      </div>
      <div className="animate-fade-up relative mx-auto max-w-lg text-center">
        <div className="relative mx-auto h-36 w-36">
          {burst.map((c, i) => (
            <span key={i} aria-hidden="true" className="confetti-burst"
              style={{ background: c.color, animationDelay: c.delay, borderRadius: c.round ? '999px' : 3,
                '--burst-angle': c.angle } as CSSProperties} />
          ))}
          <span className="celebration-ring absolute inset-3 rounded-full border-4 border-suvai-gold/60" aria-hidden="true" />
          <span className="celebration-ring absolute inset-3 rounded-full border-2 border-suvai-accent/50"
            style={{ animationDelay: '.55s' }} aria-hidden="true" />
          <div className="animate-pop absolute inset-4 flex items-center justify-center rounded-full bg-suvai-accentSoft shadow-card ring-2 ring-suvai-gold/60">
            <svg viewBox="0 0 72 72" className="h-20 w-20" aria-hidden="true">
              <circle className="check-circle-draw" cx="36" cy="36" r="30" fill="none"
                stroke="rgb(var(--suvai-accent))" strokeWidth="4" strokeLinecap="round" />
              <path className="check-draw" fill="none" stroke="rgb(var(--suvai-accent))" strokeWidth="6"
                strokeLinecap="round" strokeLinejoin="round" d="M21 37l10 10 20-23" />
            </svg>
          </div>
          <img src="/suvai-icon.webp" alt="" width={44} height={44}
            className="animate-float absolute -bottom-1 -right-2 h-11 w-11 rounded-2xl object-cover shadow-card ring-2 ring-suvai-gold/70" />
        </div>

        <p className="font-script mt-2 text-2xl text-suvai-primary">payment done, with love</p>
        <h1 className="font-display mt-1 text-4xl font-extrabold text-suvai-ink">Your order is placed!</h1>
        <p className="mt-2 text-suvai-muted">{eta} · Order <b className="text-suvai-ink">{order.orderCode}</b></p>

        <div className="mt-6 rounded-card border border-suvai-border bg-suvai-surface p-5 text-left shadow-card">
          <div className="font-display text-lg font-extrabold text-suvai-ink">{order.restaurantName}</div>
          <div className="mt-1 text-sm text-suvai-muted">{order.address}</div>
          <div className="mt-3 divide-y divide-suvai-border text-sm text-suvai-ink">
            {order.items.map((i) => (
              <div key={i.dishId} className="flex justify-between gap-4 py-2">
                <span>{i.quantity} × {i.name}</span><span className="font-semibold">₹{i.lineTotal}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex justify-between border-t border-dashed border-suvai-border pt-3 font-extrabold text-suvai-ink">
            <span>{order.paymentMethod === 'COD' ? 'To pay on delivery' : 'Paid'} · {order.paymentMethod}</span>
            <span>₹{order.total}</span>
          </div>
        </div>

        <button onClick={() => choose(onTrack)}
          className="btn-deep mt-6 w-full rounded-full py-3.5 font-bold shadow-lg transition hover:brightness-125 active:scale-[0.99]">
          Track order →
        </button>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button onClick={() => choose(onOrders)}
            className="rounded-full border border-suvai-border bg-suvai-surface py-3 font-semibold text-suvai-ink shadow-card">
            View orders
          </button>
          <button onClick={() => choose(onHome)}
            className="rounded-full border border-suvai-border bg-suvai-surface py-3 font-semibold text-suvai-primary shadow-card">
            Back to Home
          </button>
        </div>
        <p className="mt-4 flex items-center justify-center gap-2 text-xs font-medium text-suvai-muted">
          <SuvaiSpinner size={18} tone="gold" /> Taking you to live tracking in {seconds}s…
        </p>
      </div>
    </div>
  );
}
