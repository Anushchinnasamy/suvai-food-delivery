import type { MealContextView } from '../api/types';

const LeafIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16Z" />
  </svg>
);
const SunIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" aria-hidden>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);

/**
 * Home meal-intelligence banner from GET /api/v1/catalog/meal-context:
 * time-aware title/subtitle, tiffin-time + festival callouts, and the
 * fasting (vratham) toggle that refetches dish picks with fasting=true.
 * Falls back to a local greeting when the endpoint is unavailable.
 */
export function MealIntelligenceBanner({ context, fasting, onFastingChange, fallbackTitle, onRecommendedMeal }: {
  context: MealContextView | null;
  fasting: boolean;
  onFastingChange: (fasting: boolean) => void;
  fallbackTitle: string;
  onRecommendedMeal?: (meal: string) => void;
}) {
  const title = context?.bannerTitle?.trim() || fallbackTitle;
  const subtitle = context?.bannerSubtitle?.trim()
    || (fasting
      ? 'Fasting-friendly picks — light, sattvic and easy on the stomach.'
      : 'Fresh picks matched to this time of day in Chennai.');
  const recommended = context?.recommendedMeal?.trim();
  const festivalName = context?.festivalName || context?.festival?.name;
  const festivalMessage = context?.festivalMessage || context?.festival?.greeting || context?.festival?.subtitle;

  return (
    <section aria-label="Meal suggestions for now" className="mt-8 space-y-3">
      {festivalName && (
        <div className="animate-fade-up kolam-gold relative overflow-hidden rounded-3xl border border-suvai-gold/60 px-5 py-4 shadow-card"
          style={{ background: 'linear-gradient(120deg,#124A2A,#0E3A21 55%,#082A17)' }}>
          <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-[#F0CD82]">Festival special</p>
          <h3 className="mt-1 font-display text-xl font-extrabold text-[#F6E3B4] sm:text-2xl">
            {festivalName}
          </h3>
          {festivalMessage && (
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-white/85">{festivalMessage}</p>
          )}
        </div>
      )}

      <div className="animate-fade-up flex flex-wrap items-center gap-x-5 gap-y-3 rounded-3xl border border-suvai-gold/40 bg-suvai-surface px-5 py-4 shadow-card">
        <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-suvai-accentSoft text-suvai-accent">
          {context?.tiffinTime ? <LeafIcon /> : <SunIcon />}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-extrabold leading-snug text-suvai-ink sm:text-xl">
            {title}
            {context?.tiffinTime && (
              <span className="ml-2.5 align-middle rounded-full bg-suvai-accentSoft px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-suvai-accent">
                Tiffin time
              </span>
            )}
            {fasting && (
              <span className="tone-warn ml-2 align-middle rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide">
                Fasting
              </span>
            )}
          </h3>
          <p className="mt-0.5 text-sm leading-relaxed text-suvai-muted">{subtitle}</p>
          {recommended && onRecommendedMeal && (
            <button type="button" onClick={() => onRecommendedMeal(recommended)}
              className="mt-1.5 text-sm font-bold text-suvai-primary transition hover:brightness-125">
              See {recommended.toLowerCase()} picks →
            </button>
          )}
        </div>

        <button type="button" role="switch" aria-checked={fasting}
          aria-label="Fasting friendly dishes"
          onClick={() => onFastingChange(!fasting)}
          className="flex shrink-0 items-center gap-2.5 rounded-full border border-suvai-border bg-suvai-cream py-1.5 pl-3.5 pr-1.5 shadow-card transition hover:border-suvai-gold active:scale-95">
          <span className="text-left leading-tight">
            <span className="block text-[13px] font-bold text-suvai-ink">Fasting today?</span>
            <span className="block text-[11px] text-suvai-muted">vratham-friendly picks</span>
          </span>
          <span aria-hidden className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${fasting ? 'bg-suvai-accent' : ''}`}
            style={fasting ? undefined : { background: 'rgb(var(--suvai-muted) / 0.35)' }}>
            <span className="absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all"
              style={{ left: fasting ? 22 : 2 }} />
          </span>
        </button>
      </div>
    </section>
  );
}
