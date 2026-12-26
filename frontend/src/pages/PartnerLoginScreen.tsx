import { useState, type FormEvent } from 'react';
import {
  api, saveSession, clearSession, currentUser, ApiClientError,
  type AuthTokens, type UserView,
} from '../api/client';
import { SuvaiSpinner } from '../components/Spinner';
import { useAutoDismiss } from '../hooks/useAutoDismiss';

const BANNER = '/images/auth-hero.jpg'; // bundled locally (proxy-safe)

/* ---------- small inline icons (no external assets) ---------- */
const Leaf = ({ className = 'h-4 w-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
    <path d="M20.5 3.5c-6.8-.6-13.4 2.2-15.9 8C2.9 15.5 3.4 19 3.6 20.4c.1.6.8.9 1.3.5 1.2-1 3.6-2.4 6.3-3.6-2.3 1.8-4.4 3.9-5.7 6-.2.4.1 1 .6 1 .4 0 .8-.3 1-1 1-3.1 3.4-6 6.4-8.2 3.8-2.8 6.6-6.6 7.4-11 .1-.4-.2-.7-.6-.6Z" />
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
 * Partner login — restaurant, delivery and admin accounts sign in
 * with the username and password issued by Suvai (no registration).
 * Same split heritage design as the customer AuthScreen. When the
 * account still carries a temporary password, the screen switches
 * to a forced change-password form before handing over to App,
 * which routes by role.
 */
export function PartnerLoginScreen({ onDone, onCustomerLogin, onGuest }: {
  /** Called with the signed-in partner once login (and any forced
   *  password change) is complete; App routes by role. */
  onDone: (user: UserView) => void;
  onCustomerLogin: () => void;
  /** Skip partner login and browse as a guest on customer home. */
  onGuest?: () => void;
}) {
  // A stored partner session that still owes a password change goes
  // straight to the change form, even after a reload.
  const [step, setStep] = useState<'login' | 'change'>(() =>
    currentUser()?.mustChangePassword ? 'change' : 'login');
  const [username, setUsername] = useState(() => currentUser()?.username ?? '');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorFading = useAutoDismiss(error, () => setError(null));

  const inputCls =
    'w-full rounded-2xl border border-suvai-border bg-suvai-cream px-5 py-3.5 text-[16px] text-suvai-ink placeholder:text-suvai-muted shadow-[0_2px_10px_rgba(90,50,20,0.04)] outline-none transition focus:border-[#e0341f] focus:ring-4 focus:ring-[#e0341f]/10 sm:text-[15px]';
  const primaryBtn =
    'flex w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#d81f12] via-[#e83a1c] to-[#f0562a] py-4 font-display text-[17px] font-semibold text-white shadow-[0_14px_28px_-10px_rgba(216,31,18,0.65)] transition hover:brightness-105 active:scale-[0.99] disabled:opacity-50 disabled:shadow-none';
  const labelCls = 'mb-1.5 block text-sm font-semibold text-suvai-ink';

  function finish(tokens: AuthTokens) {
    saveSession(tokens);
    const user = currentUser() ?? tokens.user;
    if (tokens.mustChangePassword ?? user.mustChangePassword) {
      // Temporary password still in force: stay here and change it.
      setStep('change');
      setNewPassword('');
      setConfirmPassword('');
      return;
    }
    onDone(user);
  }

  async function submitLogin(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const tokens = await api.post<AuthTokens>('/api/v1/auth/partner/login', {
        username: username.trim(),
        password,
      });
      // Pre-fill the change form's current-password field with the
      // temporary password just used, so it need not be retyped.
      setCurrentPassword(password);
      setPassword('');
      finish(tokens);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function submitChange(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (newPassword.length < 8) {
      setError('Your new password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new password and its confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('Choose a new password that is different from your temporary password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const tokens = await api.post<AuthTokens>('/api/v1/auth/change-password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      finish(tokens);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function signOutToCustomerLogin() {
    clearSession();
    onCustomerLogin();
  }

  const passwordField = (
    id: string,
    label: string,
    value: string,
    setValue: (v: string) => void,
    autoComplete: string,
    placeholder: string,
  ) => (
    <div>
      <label className={labelCls} htmlFor={id}>{label}</label>
      <div className="relative">
        <input id={id} className={`${inputCls} pr-20`} type={showPassword ? 'text' : 'password'}
          placeholder={placeholder} value={value} autoComplete={autoComplete}
          onChange={(e) => setValue(e.target.value)} />
        <button type="button" onClick={() => setShowPassword(!showPassword)}
          aria-label={showPassword ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 right-2 my-auto h-fit rounded-full px-3 py-1.5 text-sm font-semibold text-suvai-muted transition hover:text-suvai-ink">
          {showPassword ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );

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
              Behind every order,
              <span className="relative block w-fit font-script font-normal tracking-normal text-[#ff6a55]">
                our partners
                <svg viewBox="0 0 220 12" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-2.5 w-full" aria-hidden>
                  <path d="M3 9C60 3 150 2 217 6" fill="none" stroke="#ff6a55" strokeWidth="3.5" strokeLinecap="round" opacity="0.85" />
                </svg>
              </span>
            </h2>
            <p className="mt-5 hidden max-w-sm text-[15px] leading-relaxed text-white/90 sm:block">
              Kitchens, riders and the Suvai team sign in here to work
              today&apos;s orders.
            </p>
          </div>

          <p className="mt-6 hidden items-center gap-2 text-[13px] tracking-wide text-white/75 lg:flex">
            Made with <span className="text-[#ff4b3e]">❤</span> for food lovers
            <span className="ml-3 h-px w-24 bg-white/30" />
          </p>
        </div>

        {onGuest && (
          <button type="button" onClick={onGuest}
            className="absolute right-4 top-4 z-20 rounded-full bg-suvai-cream px-4 py-1.5 text-sm font-semibold text-suvai-ink shadow transition hover:bg-white lg:hidden">
            Skip
          </button>
        )}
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

        {onGuest && (
          <button type="button" onClick={onGuest}
            className="absolute right-6 top-6 z-20 hidden rounded-full border border-suvai-border bg-suvai-surface px-4 py-1.5 text-sm font-semibold text-suvai-muted transition hover:text-suvai-ink lg:block">
            Skip
          </button>
        )}

        <div className="relative z-10 mx-auto flex h-full w-full max-w-[480px] flex-col justify-center overflow-y-auto px-6 py-10 sm:px-10 lg:py-8">
          {step === 'login' ? (
            <form key="login" onSubmit={submitLogin} className="animate-fade-up" noValidate>
              <p className="text-center font-script text-2xl text-[#d81f12]">partner pass</p>
              <h1 className="mt-2 text-center font-display text-[34px] font-extrabold leading-tight text-suvai-ink">
                Partner Login
              </h1>
              <p className="mt-2 text-center text-[15px] text-suvai-muted">
                Sign in with the username and password issued by Suvai.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2" aria-hidden>
                {['Restaurant', 'Delivery', 'Admin'].map((role) => (
                  <span key={role}
                    className="rounded-full bg-suvai-accentSoft px-3.5 py-1.5 text-[13px] font-semibold text-suvai-ink">
                    {role}
                  </span>
                ))}
              </div>

              <div className="mt-8 space-y-4">
                <div>
                  <label className={labelCls} htmlFor="partner-username">Username</label>
                  <input id="partner-username" className={inputCls} placeholder="Your username"
                    value={username} autoComplete="username" autoCapitalize="none" autoCorrect="off"
                    onChange={(e) => setUsername(e.target.value)} />
                </div>
                {passwordField('partner-password', 'Password', password, setPassword,
                  'current-password', 'Your password')}
              </div>

              {error && (
                <div role="alert" className={`animate-pop mt-4 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 ${errorFading ? 'toast-fading' : ''}`}>{error}</div>
              )}

              <button type="submit" disabled={busy || !username.trim() || !password} className={`${primaryBtn} mt-6`}>
                {busy ? <><SuvaiSpinner size={24} tone="cream" />Signing in…</> : 'Sign in'}
                {!busy && <Arrow className="h-5 w-5" />}
              </button>

              <p className="mt-6 flex items-center justify-center gap-2 text-sm font-medium text-suvai-muted">
                <Shield className="h-[18px] w-[18px] text-[#3d9b35]" />
                Partner accounts are created by the Suvai team
              </p>

              <button type="button" onClick={onCustomerLogin}
                className="mx-auto mt-6 block text-sm font-medium text-suvai-muted transition hover:text-suvai-ink">
                Ordering food instead?{' '}
                <span className="font-semibold underline underline-offset-4">Customer login</span>
              </button>
              {onGuest && (
                <button type="button" onClick={onGuest}
                  className="mx-auto mt-3 block text-sm font-medium text-suvai-muted transition hover:text-suvai-ink">
                  Just browsing?{' '}
                  <span className="font-semibold underline underline-offset-4">Continue as guest</span>
                </button>
              )}
            </form>
          ) : (
            <form key="change" onSubmit={submitChange} className="animate-fade-up" noValidate>
              <p className="text-center font-script text-2xl text-[#d81f12]">one last step</p>
              <h1 className="mt-2 text-center font-display text-[34px] font-extrabold leading-tight text-suvai-ink">
                Set a New Password
              </h1>
              <p className="mt-2 text-center text-[15px] leading-relaxed text-suvai-muted">
                You signed in with a temporary password. Choose your own
                password to continue to your dashboard.
              </p>

              <div className="mt-8 space-y-4">
                {passwordField('partner-current-password', 'Temporary password', currentPassword,
                  setCurrentPassword, 'current-password', 'Temporary password')}
                {passwordField('partner-new-password', 'New password', newPassword,
                  setNewPassword, 'new-password', 'At least 8 characters')}
                {passwordField('partner-confirm-password', 'Confirm new password', confirmPassword,
                  setConfirmPassword, 'new-password', 'Repeat your new password')}
              </div>
              <p className="mt-3 text-sm text-suvai-muted">
                Use at least 8 characters. You will use this password
                with your username from now on.
              </p>

              {error && (
                <div role="alert" className={`animate-pop mt-4 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 ${errorFading ? 'toast-fading' : ''}`}>{error}</div>
              )}

              <button type="submit"
                disabled={busy || !currentPassword || !newPassword || !confirmPassword}
                className={`${primaryBtn} mt-6`}>
                {busy ? <><SuvaiSpinner size={24} tone="cream" />Saving…</> : 'Save password & continue'}
                {!busy && <Arrow className="h-5 w-5" />}
              </button>

              <p className="mt-6 flex items-center justify-center gap-2 text-sm font-medium text-suvai-muted">
                <Shield className="h-[18px] w-[18px] text-[#3d9b35]" />
                Your data is safe with us
              </p>

              <button type="button" onClick={signOutToCustomerLogin}
                className="mx-auto mt-6 block text-sm font-medium text-suvai-muted transition hover:text-suvai-ink">
                Not you?{' '}
                <span className="font-semibold underline underline-offset-4">Sign out</span>
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
