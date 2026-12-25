import { useCallback, useEffect, useRef, useState } from 'react';

/** How long a warning/success message stays on screen (ms). */
export const MESSAGE_MS = 4000;
/** Fade-out duration at the end of that window (ms). */
const FADE_MS = 400;

/**
 * Auto-dismiss a transient message (toast / inline banner) after
 * {@link MESSAGE_MS}: fades for the last {@link FADE_MS}, then calls
 * `clear`. A new message resets the timer (previous timers are
 * cancelled), so messages never stack or linger.
 *
 * Returns `fading` — add the `toast-fading` class while true.
 * Note: re-setting the exact same string does not restart the timer;
 * use {@link useTransientMessage} when the same text can repeat.
 */
export function useAutoDismiss(
  value: string | null | undefined,
  clear: () => void,
  ms: number = MESSAGE_MS,
): boolean {
  const [fading, setFading] = useState(false);
  const clearRef = useRef(clear);
  clearRef.current = clear;

  useEffect(() => {
    if (!value) {
      setFading(false);
      return;
    }
    setFading(false);
    const fadeTimer = window.setTimeout(() => setFading(true), Math.max(0, ms - FADE_MS));
    const clearTimer = window.setTimeout(() => {
      setFading(false);
      clearRef.current();
    }, ms);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(clearTimer);
    };
  }, [value, ms]);

  return fading;
}

export type MessageKind = 'error' | 'success' | 'info';

export interface TransientMessage {
  text: string;
  kind: MessageKind;
  seq: number;
}

/**
 * Single-slot transient banner: showing a new message replaces the
 * previous one immediately (error and success can never both be
 * stuck on screen, as on the group-order page), then it fades out
 * and disappears after {@link MESSAGE_MS}. Re-showing the same text
 * restarts the timer via the sequence number.
 */
export function useTransientMessage(ms: number = MESSAGE_MS) {
  const [message, setMessage] = useState<TransientMessage | null>(null);
  const [fading, setFading] = useState(false);
  const seqRef = useRef(0);

  const show = useCallback((text: string, kind: MessageKind = 'info') => {
    seqRef.current += 1;
    setMessage({ text, kind, seq: seqRef.current });
  }, []);
  const showError = useCallback((text: string) => show(text, 'error'), [show]);
  const showSuccess = useCallback((text: string) => show(text, 'success'), [show]);
  const clear = useCallback(() => {
    setMessage(null);
    setFading(false);
  }, []);

  useEffect(() => {
    if (!message) {
      setFading(false);
      return;
    }
    setFading(false);
    const fadeTimer = window.setTimeout(() => setFading(true), Math.max(0, ms - FADE_MS));
    const clearTimer = window.setTimeout(() => {
      setMessage(null);
      setFading(false);
    }, ms);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(clearTimer);
    };
  }, [message, ms]);

  return { message, fading, show, showError, showSuccess, clear };
}
