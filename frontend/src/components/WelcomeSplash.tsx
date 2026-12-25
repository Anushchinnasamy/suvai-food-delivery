import { SuvaiSpinner } from './Spinner';

/** Post-login welcome splash while the account/cart load and home opens. */
export function WelcomeSplash({ name }: { name?: string | null }) {
  const first = name?.trim().split(/\s+/)[0];
  return (
    <div className="animate-splash kolam-gold fixed inset-0 z-[90] flex flex-col items-center justify-center overflow-hidden px-6 text-center"
      style={{ background: 'radial-gradient(900px 520px at 50% -10%, rgba(217,164,65,.35), transparent 58%), linear-gradient(160deg,#124A2A,#0D3520 62%,#102018)' }}
      role="status" aria-live="polite" aria-label="Login successful, entering Suvai">
      <div className="relative">
        <span className="celebration-ring absolute inset-0 rounded-[2rem] border-2 border-[#D9A441]/70" aria-hidden="true" />
        <img src="/suvai-icon.webp" alt="Suvai" width={112} height={112}
          className="animate-pop relative h-28 w-28 rounded-[2rem] object-cover shadow-2xl ring-2 ring-[#D9A441]/80" />
      </div>
      <p className="font-script mt-7 text-3xl text-[#F0CD82]">suvai with love</p>
      <h1 className="font-display mt-1 text-4xl font-extrabold text-[#FFF3E2]">
        Welcome{first ? `, ${first}` : ''}!
      </h1>
      <p className="mt-2 flex items-center gap-2 text-sm font-medium text-[#FFF3E2]/85">
        <SuvaiSpinner size={24} tone="cream" /> Login successful — entering Suvai…
      </p>
      <div className="mt-7 h-1.5 w-56 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
        <div className="animate-progress h-full rounded-full bg-gradient-to-r from-[#D9A441] via-[#F0CD82] to-[#E86A33]" />
      </div>
      <p className="mt-4 text-xs uppercase tracking-[0.28em] text-[#FFF3E2]/60">Taste • Freshness • Happiness</p>
    </div>
  );
}
