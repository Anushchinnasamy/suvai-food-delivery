import { useState, type ImgHTMLAttributes } from 'react';

/** Branded Suvai spinner: gold ring, banana-leaf mark, rising steam. */
export function SuvaiSpinner({ size = 22, label, tone = 'current' }: {
  size?: number; label?: string; tone?: 'current' | 'gold' | 'cream';
}) {
  const color = tone === 'gold' ? 'rgb(var(--suvai-gold))' : tone === 'cream' ? '#FFF3E2' : 'currentColor';
  return (
    <span role="status" aria-live="polite" aria-label={label ?? 'Loading'}
      className="inline-flex shrink-0 items-center gap-2 align-middle">
      <span className="suvai-spinner" style={{ width: size, height: size, color }} aria-hidden="true">
        <svg viewBox="0 0 48 48" fill="none" className="h-full w-full">
          <circle cx="24" cy="24" r="20" stroke="currentColor" strokeOpacity=".22" strokeWidth="4" />
          <path className="suvai-spinner-arc" d="M44 24a20 20 0 0 0-20-20" stroke="rgb(var(--suvai-gold))"
            strokeWidth="4" strokeLinecap="round" />
          <path d="M33.5 14.5c-7.8-.4-14.2 3.2-16.6 9.4-1.4 3.6-1.1 7-.8 8.4.1.6.9.8 1.4.4 1.2-1 3.4-2.4 5.9-3.6-2 1.8-3.8 3.9-4.9 6-.2.4.1.9.6.9.4 0 .7-.3.9-.9 1-3 3.2-5.7 6.1-7.7 3.8-2.7 6.4-6.4 7.4-11.2.1-.5-.3-.9-.8-.7Z"
            fill="rgb(var(--suvai-accent))" />
          <path className="suvai-spinner-steam" d="M20 15c-1.5-2 1.5-3 0-5M27 15c-1.5-2 1.5-3 0-5"
            stroke="currentColor" strokeOpacity=".65" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </span>
      {label && <span>{label}</span>}
    </span>
  );
}

export function PageLoader({ label = 'Loading…', compact = false }: { label?: string; compact?: boolean }) {
  return (
    <div className={`kolam-bg flex flex-col items-center justify-center gap-4 px-5 text-center ${compact ? 'min-h-48 py-8' : 'min-h-[55dvh] py-16'}`}
      role="status" aria-live="polite">
      <img src="/suvai-icon.webp" alt="" width={72} height={72}
        className="animate-float h-[72px] w-[72px] rounded-[1.4rem] object-cover shadow-card ring-2 ring-suvai-gold/50" />
      <SuvaiSpinner size={42} tone="gold" />
      <p className="font-display text-lg font-bold text-suvai-ink">{label}</p>
      <p className="font-script text-xl text-suvai-primary">served hot, soon</p>
    </div>
  );
}

/** Image with branded shimmer + spinner until loaded, fade-in after. */
export function SmartImage({ className = '', wrapperClassName = '', alt = '', ...props }:
  ImgHTMLAttributes<HTMLImageElement> & { wrapperClassName?: string }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <span className={`skeleton relative block h-full w-full overflow-hidden ${wrapperClassName}`}>
      {!loaded && !failed && (
        <span className="absolute inset-0 z-10 flex items-center justify-center" aria-hidden="true">
          <SuvaiSpinner size={30} tone="gold" />
        </span>
      )}
      <img {...props} alt={alt} loading={props.loading ?? 'lazy'}
        onLoad={(e) => { setLoaded(true); props.onLoad?.(e); }}
        onError={(e) => { setFailed(true); props.onError?.(e); }}
        className={`${className} transition-opacity duration-500 ${loaded ? 'opacity-100' : 'opacity-0'}`} />
    </span>
  );
}
