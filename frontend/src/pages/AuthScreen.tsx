import { useMemo, useState } from 'react';
import { api, saveSession, ApiClientError, type AuthTokens } from '../api/client';
import type { OtpIssued } from '../api/types';
import { SuvaiSpinner } from '../components/Spinner';
import { useAutoDismiss } from '../hooks/useAutoDismiss';

const BANNER = '/images/auth-hero.jpg'; // bundled locally (proxy-safe)

type Mode = 'login' | 'register';
type Step = 'form' | 'otp' | 'success';

/* ---------- small inline icons (no external assets) ---------- */
const Leaf = ({ className = 'h-4 w-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
    <path d="M20.5 3.5c-6.8-.6-13.4 2.2-15.9 8C2.9 15.5 3.4 19 3.6 20.4c.1.6.8.9 1.3.5 1.2-1 3.6-2.4 6.3-3.6-2.3 1.8-4.4 3.9-5.7 6-.2.4.1 1 .6 1 .4 0 .8-.3 1-1 1-3.1 3.4-6 6.4-8.2 3.8-2.8 6.6-6.6 7.4-11 .1-.4-.2-.7-.6-.6Z" />
  </svg>
);
const ChefHat = ({ className = 'h-5 w-5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
    <path d="M12 2.5a5.2 5.2 0 0 0-5 3.7A4.6 4.6 0 0 0 4 10.8c0 2 1.3 3.7 3.1 4.3V19a2 2 0 0 0 2 2h5.8a2 2 0 0 0 2-2v-3.9c1.8-.6 3.1-2.3 3.1-4.3a4.6 4.6 0 0 0-3-4.6 5.2 5.2 0 0 0-5-3.7ZM9.2 17.2h5.6v1.6H9.2v-1.6Z" />
  </svg>
);
const Shield = ({ className = 'h-4 w-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
    <path d="M12 2 4.5 4.8v6.1c0 4.9 3.2 8.7 7.5 10.6 4.3-1.9 7.5-5.7 7.5-10.6V4.8L12 2Zm-1.2 13.6-3-3 1.4-1.4 1.6 1.6 4-4 1.4 1.4-5.4 5.4Z" />
  </svg>
);
const Arrow = ({ className = 'h-5 w-5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d="M4 12h15M13 5l7 7-7 7" />
  </svg>
);

/**
 * Auth screen — split layout matching the approved reference:
 * dark moody food photo left with brand + headline, cream panel
 * right with a curved edge, red Login/Register toggle, mobile OTP.
 * All auth flows (register / OTP / password) unchanged.
 */
export function AuthScreen({ onDone, onGuest, onPartnerLogin }: {
  onDone: () => void; onGuest: () => void; onPartnerLogin?: () => void;
}) {
  const [mode, setMode] = useState<Mode>('login');
  const [step, setStep] = useState<Step>('form');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [password, setPassword] = useState('');
  const [usePassword, setUsePassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [welcomeName, setWelcomeName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorFading = useAutoDismiss(error, () => setError(null));

  const confetti = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        left: `${(i * 97) % 100}%`,
        delay: `${(i % 12) * 0.07}s`,
        color: ['#C2410C', '#15803D', '#F59E0B', '#DC2626', '#0EA5E9'][i % 5],
      })),
    [],
  );

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  function submitForm() {
    run(async () => {
      if (mode === 'register') {
        const issued = await api.post<OtpIssued>('/api/v1/auth/register', {
          name, email, mobile,
          referralCode: referralCode || undefined,
          password: password || undefined,
        });
        setDemoOtp(issued.demoOtp);
        setStep('otp');
      } else if (usePassword) {
        const tokens = await api.post<AuthTokens>('/api/v1/auth/login', { mobile, password });
        finish(tokens);
      } else {
        const issued = await api.post<OtpIssued>('/api/v1/auth/otp/request', { mobile });
        setDemoOtp(issued.demoOtp);
        setStep('otp');
      }
    });
  }

  function submitOtp() {
    run(async () => {
      const tokens = await api.post<AuthTokens>('/api/v1/auth/otp/verify', {
        mobile, code: otp,
      });
      finish(tokens);
    });
  }

  function finish(tokens: AuthTokens) {
    saveSession(tokens);
    setWelcomeName(tokens.user.name.split(' ')[0]);
    setStep('success');
    window.setTimeout(onDone, 850);
  }

  const inputCls =
    'w-full rounded-2xl border border-suvai-border bg-suvai-cream px-5 py-3.5 text-[15px] text-suvai-ink placeholder:text-suvai-muted shadow-[0_2px_10px_rgba(90,50,20,0.04)] outline-none transition focus:border-[#e0341f] focus:ring-4 focus:ring-[#e0341f]/10';
  const primaryBtn =
    'flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#d81f12] via-[#e83a1c] to-[#f0562a] py-4 font-display text-[17px] font-semibold text-white shadow-[0_14px_28px_-10px_rgba(216,31,18,0.65)] transition hover:brightness-105 active:scale-[0.99] disabled:opacity-50 disabled:shadow-none';

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[#170d08] lg:h-dvh lg:flex-row">
      {/* ---------- Left: dark food photo + brand ---------- */}
      <section className="relative h-[36dvh] min-h-64 shrink-0 overflow-hidden lg:h-auto lg:w-[57%]">
        <img src={BANNER} alt="Freshly grilled food" className="absolute inset-0 h-full w-full object-cover object-[68%_center]" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/35 to-black/5" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/45" />

        <div className="relative z-10 flex h-full flex-col px-6 py-6 sm:px-10 lg:px-14 lg:py-10">
          <div>
            <div className="flex items-center gap-3">
              <img src="/suvai-icon.webp" alt="Suvai" width={52} height={52}
                className="h-[52px] w-[52px] shrink-0 rounded-2xl object-cover shadow-glow ring-1 ring-white/40 lg:h-14 lg:w-14" />
              <div className="flex items-start font-logo text-4xl font-extrabold tracking-tight text-white lg:text-[44px]">
                Suvai
                <Leaf className="ml-0.5 mt-1 h-5 w-5 rotate-12 text-[#57c84b]" />
              </div>
            </div>
            <p className="mt-1 text-[13px] font-medium tracking-wide text-white/85">
              Taste&nbsp;&nbsp;•&nbsp;&nbsp;Freshness&nbsp;&nbsp;•&nbsp;&nbsp;Happiness
            </p>
          </div>

          <div className="mt-auto lg:mb-[16dvh]">
            <h2 className="font-display text-4xl font-bold leading-[1.08] text-white sm:text-5xl lg:text-[64px]">
              Good Food,
              <span className="relative block w-fit font-script font-normal tracking-normal text-[#ff6a55]">
                Good Mood
                <svg viewBox="0 0 220 12" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-2.5 w-full" aria-hidden>
                  <path d="M3 9C60 3 150 2 217 6" fill="none" stroke="#ff6a55" strokeWidth="3.5" strokeLinecap="round" opacity="0.85" />
                </svg>
              </span>
            </h2>
            <p className="mt-5 hidden max-w-sm text-[15px] leading-relaxed text-white/90 sm:block">
              Freshly prepared, just for you.
              <br />
              Logged in for a better dining experience!
            </p>
          </div>

          <p className="mt-6 hidden items-center gap-2 text-[13px] tracking-wide text-white/75 lg:flex">
            Made with <span className="text-[#ff4b3e]">❤</span> for food lovers
            <span className="ml-3 h-px w-24 bg-white/30" />
          </p>
        </div>

        <button onClick={onGuest}
          className="absolute right-4 top-4 z-20 rounded-full bg-suvai-cream px-4 py-1.5 text-sm font-semibold text-suvai-ink shadow transition hover:bg-white lg:hidden">
          Skip
        </button>
      </section>

      {/* ---------- Right: cream curved panel ---------- */}
      <section className="relative z-10 -mt-7 flex-1 rounded-t-[2rem] bg-suvai-surface lg:mt-0 lg:w-[43%] lg:rounded-none">
        {/* curved left edge (desktop) */}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden
          className="absolute inset-y-0 -left-[92px] hidden h-full w-[96px] lg:block">
          <path d="M100 0h0v100H28C52 78 4 58 22 32 34 15 66 2 100 0Z" fill="rgb(var(--suvai-surface))" />
          <path d="M28 100C52 78 4 58 22 32 34 15 66 2 100 0" fill="none" stroke="#ffb59d" strokeWidth="1.6" vectorEffect="non-scaling-stroke" opacity="0.9" />
        </svg>
        {/* soft pink shapes + leaf watermark */}
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-suvai-accentSoft/70 blur-2xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-10 h-64 w-64 rounded-full bg-suvai-accentSoft/60 blur-2xl" />
        <Leaf className="pointer-events-none absolute -right-4 -top-3 h-36 w-36 rotate-[130deg] text-suvai-accentSoft" />

        <button onClick={onGuest}
          className="absolute right-6 top-6 z-20 hidden rounded-full border border-suvai-border bg-suvai-surface px-4 py-1.5 text-sm font-semibold text-suvai-muted transition hover:text-suvai-ink lg:block">
          Skip
        </button>

        <div className="relative z-10 mx-auto flex h-full w-full max-w-[480px] flex-col justify-center overflow-y-auto px-6 py-10 sm:px-10 lg:py-8">
          {step === 'form' && (
            <div key={mode} className="animate-fade-up">
              {/* Login / Register toggle */}
              <div className="flex items-center justify-center gap-5">
                <button onClick={() => { setMode('login'); setError(null); }}
                  className={mode === 'login'
                    ? 'flex items-center gap-2 rounded-full bg-gradient-to-r from-[#d81f12] to-[#ef4a24] px-7 py-2.5 font-display text-[15px] font-semibold text-white shadow-[0_10px_22px_-8px_rgba(216,31,18,0.7)] transition'
                    : 'flex items-center gap-2 rounded-full px-2 py-2.5 font-display text-[15px] font-semibold text-suvai-muted transition hover:text-suvai-ink'}>
                  <ChefHat className="h-5 w-5" /> Login
                </button>
                <span className="h-6 w-px bg-suvai-border" />
                <button onClick={() => { setMode('register'); setError(null); }}
                  className={mode === 'register'
                    ? 'flex items-center gap-2 rounded-full bg-gradient-to-r from-[#d81f12] to-[#ef4a24] px-7 py-2.5 font-display text-[15px] font-semibold text-white shadow-[0_10px_22px_-8px_rgba(216,31,18,0.7)] transition'
                    : 'px-2 py-2.5 font-display text-[15px] font-semibold text-suvai-muted transition hover:text-suvai-ink'}>
                  Register
                </button>
              </div>

              <h1 className="mt-9 text-center font-display text-[34px] font-extrabold leading-tight text-suvai-ink">
                {mode === 'login' ? 'Welcome Back' : 'Create Account'}
              </h1>
              <p className="mt-2 text-center text-[15px] text-suvai-muted">
                {mode === 'login' ? 'Login with your mobile number' : 'Register to order your favourites'}
              </p>

              <div className="mt-8 space-y-3.5">
                {mode === 'register' && (
                  <>
                    <input className={inputCls} placeholder="Full name" value={name}
                      onChange={(e) => setName(e.target.value)} autoComplete="name" />
                    <input className={inputCls} placeholder="Email" type="email" value={email}
                      onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
                  </>
                )}
                <div className="flex items-stretch overflow-hidden rounded-2xl border border-suvai-border bg-suvai-cream shadow-[0_2px_10px_rgba(90,50,20,0.04)] transition focus-within:border-[#e0341f] focus-within:ring-4 focus-within:ring-[#e0341f]/10">
                  <div className="flex items-center gap-1.5 px-5 font-display text-[15px] font-semibold text-suvai-ink">
                    +91
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="h-3.5 w-3.5 text-suvai-muted" aria-hidden>
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </div>
                  <span className="my-3 w-px bg-suvai-border" />
                  <input className="w-full bg-transparent px-5 py-3.5 text-[15px] text-suvai-ink placeholder:text-suvai-muted outline-none"
                    placeholder="Mobile Number" inputMode="numeric" value={mobile}
                    onChange={(e) => setMobile(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))}
                    autoComplete="tel" />
                </div>
                {mode === 'register' && (
                  <>
                    <input className={inputCls} placeholder="Referral code (optional)" value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value.toUpperCase())} />
                    <input className={inputCls} placeholder="Password (optional)" type="password"
                      value={password} onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password" />
                  </>
                )}
                {mode === 'login' && usePassword && (
                  <input className={inputCls} placeholder="Password" type="password" value={password}
                    onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
                )}
              </div>

              {error && (
                <div role="alert" className={`animate-pop mt-4 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 ${errorFading ? 'toast-fading' : ''}`}>{error}</div>
              )}

              <button onClick={submitForm} disabled={busy || mobile.length !== 10} className={`${primaryBtn} mt-6`}>
                {busy ? <><SuvaiSpinner size={24} tone="cream" />Please wait…</> : mode === 'register' ? 'Register & get OTP' : usePassword ? 'Login' : 'Send OTP'}
                {!busy && <Arrow className="h-5 w-5" />}
              </button>

              <div className="mt-7 flex items-center gap-4 text-sm text-suvai-muted">
                <span className="h-px flex-1 bg-suvai-border" /> or <span className="h-px flex-1 bg-suvai-border" />
              </div>

              <p className="mt-5 flex items-center justify-center gap-2 text-sm font-medium text-suvai-muted">
                <Shield className="h-[18px] w-[18px] text-[#3d9b35]" />
                Your data is safe with us
              </p>

              {mode === 'login' && (
                <button onClick={() => setUsePassword(!usePassword)}
                  className="mx-auto mt-5 flex items-center gap-2.5 rounded-full bg-suvai-accentSoft px-7 py-3 text-[15px] font-semibold text-suvai-ink shadow-[inset_0_0_0_1px_rgba(90,120,60,0.08)] transition hover:brightness-105">
                  <Leaf className="h-4 w-4 text-[#3d9b35]" />
                  {usePassword ? (
                    <>Login with <span className="text-[#d81f12]">OTP</span> instead</>
                  ) : (
                    <>Login with <span className="text-[#d81f12]">password</span> instead</>
                  )}
                  <Arrow className="h-4 w-4 text-suvai-muted" />
                </button>
              )}

              {onPartnerLogin && (
                <button onClick={onPartnerLogin}
                  className="mx-auto mt-6 block text-sm font-medium text-suvai-muted transition hover:text-suvai-ink">
                  Restaurant, delivery or admin?{' '}
                  <span className="font-semibold underline underline-offset-4">Partner login</span>
                </button>
              )}
            </div>
          )}

          {step === 'otp' && (
            <div className="animate-slide-in">
              <button onClick={() => setStep('form')} className="text-sm font-semibold text-[#d81f12]">
                ← Back
              </button>
              <h1 className="mt-5 text-center font-display text-[34px] font-extrabold text-suvai-ink">Enter OTP</h1>
              <p className="mt-2 text-center text-[15px] text-suvai-muted">
                Sent to +91 {mobile}. Valid for 5 minutes.
              </p>
              {demoOtp && (
                <div className="mt-6 rounded-2xl border border-dashed border-[#e0341f]/40 bg-suvai-accentSoft px-4 py-3.5 text-center text-sm">
                  <span className="font-semibold text-suvai-muted">Your OTP:</span>{' '}
                  <span className="font-display text-xl font-extrabold tracking-[0.35em] text-[#d81f12]">{demoOtp}</span>
                </div>
              )}
              <input
                className="mt-6 w-full rounded-2xl border border-suvai-border bg-suvai-cream px-4 py-4 text-center font-display text-2xl font-extrabold tracking-[0.5em] text-suvai-ink outline-none transition focus:border-[#e0341f] focus:ring-4 focus:ring-[#e0341f]/10"
                placeholder="------" inputMode="numeric" maxLength={6} value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ''))}
                autoFocus />
              {error && (
                <div role="alert" className={`animate-pop mt-4 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 ${errorFading ? 'toast-fading' : ''}`}>{error}</div>
              )}
              <button onClick={submitOtp} disabled={busy || otp.length !== 6} className={`${primaryBtn} mt-6`}>
                {busy ? <><SuvaiSpinner size={24} tone="cream" />Verifying…</> : 'Verify & continue'}
                {!busy && <Arrow className="h-5 w-5" />}
              </button>
              <p className="mt-6 flex items-center justify-center gap-2 text-sm font-medium text-suvai-muted">
                <Shield className="h-[18px] w-[18px] text-[#3d9b35]" />
                Your data is safe with us
              </p>
            </div>
          )}

          {step === 'success' && (
            <div className="relative flex flex-col items-center py-10 text-center">
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                {confetti.map((c, i) => (
                  <span key={i} className="confetti-piece"
                    style={{ left: c.left, background: c.color, animationDelay: c.delay }} />
                ))}
              </div>
              <div className="animate-pop flex h-24 w-24 items-center justify-center rounded-full bg-suvai-accentSoft">
                <svg viewBox="0 0 52 52" className="h-14 w-14">
                  <path className="check-draw" fill="none" stroke="#3d9b35" strokeWidth="5"
                    strokeLinecap="round" strokeLinejoin="round" d="M12 27l9 9 19-20" />
                </svg>
              </div>
              <h1 className="animate-fade-up mt-6 font-display text-3xl font-extrabold text-suvai-ink">
                Welcome{welcomeName ? `, ${welcomeName}` : ''}!
              </h1>
              <p className="animate-fade-up mt-2 flex items-center justify-center gap-2 text-[15px] text-suvai-muted">
                <SuvaiSpinner size={24} tone="gold" /> Login successful — entering Suvai…
              </p>
              <div className="mt-6 h-1.5 w-52 overflow-hidden rounded-full bg-suvai-border/50" aria-hidden="true">
                <div className="animate-progress h-full rounded-full bg-gradient-to-r from-suvai-gold to-suvai-primary" />
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
