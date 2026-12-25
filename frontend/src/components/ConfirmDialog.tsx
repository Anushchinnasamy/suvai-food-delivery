import { useEffect, useRef, type ReactNode } from 'react';
import { SuvaiSpinner } from './Spinner';

/**
 * Suvai heritage confirmation modal — replaces browser window.confirm.
 * Cream / deep-green card, Fraunces heading, Roboto body, blurred backdrop,
 * gold hairline, kolam accent. Theme-aware via --suvai-* variables, so it
 * matches light and dark. Escape / backdrop click = cancel (unless busy).
 */
export function ConfirmDialog({
  open,
  title,
  message,
  details,
  note,
  confirmLabel = 'Yes, confirm',
  cancelLabel = 'Keep',
  busy = false,
  busyLabel = 'Working…',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message?: ReactNode;
  /** Optional order/detail rows rendered in a soft inset card. */
  details?: ReactNode;
  /** Optional highlighted note (e.g. refund information). */
  note?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  busyLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  const ink = 'rgb(var(--suvai-ink))';
  const muted = 'rgb(var(--suvai-muted))';
  const gold = 'rgb(var(--suvai-gold))';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Backdrop */}
      <button
        aria-label="Close dialog"
        onClick={() => { if (!busy) onCancel(); }}
        className="absolute inset-0 cursor-default bg-[#0B2417]/55 backdrop-blur-[3px]"
      />
      <div
        className="animate-pop kolam-bg relative w-full max-w-md overflow-hidden rounded-[28px] border shadow-2xl"
        style={{
          background: 'rgb(var(--suvai-surface))',
          borderColor: 'rgb(var(--suvai-gold) / .55)',
          color: ink,
          boxShadow: '0 30px 70px rgba(20,40,25,.35)',
        }}
      >
        {/* Deep-green heritage header band */}
        <div
          className="kolam-gold relative px-6 pb-5 pt-6"
          style={{ background: 'linear-gradient(135deg, #124A2A 0%, #0E3A21 60%, #102018 100%)' }}
        >
          <span
            className="flex h-12 w-12 items-center justify-center rounded-full border"
            style={{ borderColor: 'rgba(217,164,65,.65)', background: 'rgba(217,164,65,.16)', color: '#EBCB8B' }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 9v4M12 17h.01" />
              <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
          </span>
          <h2 className="font-display mt-3 text-[28px] font-black leading-tight text-[#FFF3E2]">{title}</h2>
          <p className="font-script mt-0.5 text-lg leading-none" style={{ color: '#EBCB8B' }}>suvai with love</p>
        </div>

        <div className="px-6 py-5">
          {message && <p className="text-[15px] leading-relaxed" style={{ color: muted }}>{message}</p>}

          {details && (
            <div
              className="mt-4 rounded-2xl border px-4 py-3.5 text-sm"
              style={{ background: 'rgb(var(--suvai-cream))', borderColor: 'rgb(var(--suvai-border))' }}
            >
              {details}
            </div>
          )}

          {note && (
            <div
              className="mt-4 flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium"
              style={{ background: 'rgb(var(--suvai-accent-soft))', color: ink }}
            >
              <svg className="mt-0.5 shrink-0" width="17" height="17" viewBox="0 0 24 24" fill="none"
                stroke={gold} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
              </svg>
              <span>{note}</span>
            </div>
          )}

          <div className="mt-6 flex gap-3">
            <button
              ref={cancelRef}
              onClick={onCancel}
              disabled={busy}
              className="flex-1 rounded-full border px-5 py-3 font-bold transition active:scale-[.98] disabled:opacity-60"
              style={{ borderColor: gold, color: ink, background: 'transparent' }}
            >
              {cancelLabel}
            </button>
            <button
              onClick={onConfirm}
              disabled={busy}
              className="flex-1 rounded-full px-5 py-3 font-bold text-white shadow-card transition active:scale-[.98] disabled:opacity-60"
              style={{ background: 'linear-gradient(135deg, #C4502B, #9A3B14)' }}
            >
              {busy ? <span className="inline-flex items-center justify-center gap-2"><SuvaiSpinner size={20} tone="cream" />{busyLabel}</span> : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
