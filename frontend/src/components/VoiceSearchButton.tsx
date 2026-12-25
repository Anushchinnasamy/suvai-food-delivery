import { useVoiceSearch, type VoiceLang } from '../hooks/useVoiceSearch';
import { useAutoDismiss } from '../hooks/useAutoDismiss';

const MicIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="9" y="2" width="6" height="12" rx="3" />
    <path d="M5 10a7 7 0 0 0 14 0M12 19v3" />
  </svg>
);

/**
 * Mic button + தமிழ்/EN language toggle for voice search.
 * `onTranscript` receives the final text; interim speech is shown
 * live in a small bubble (and forwarded via onInterim when given).
 * Unsupported browsers get a clear fallback message on tap.
 */
export function VoiceSearchButton({ onTranscript, onInterim, compact = false, label = 'Voice search' }: {
  onTranscript: (text: string) => void;
  onInterim?: (text: string) => void;
  compact?: boolean;
  label?: string;
}) {
  const voice = useVoiceSearch({ onTranscript, onInterim });
  // Warning bubble disappears by itself after 4s (with fade).
  const messageFading = useAutoDismiss(voice.message, () => voice.setMessage(null));
  const other: VoiceLang = voice.lang === 'ta-IN' ? 'en-IN' : 'ta-IN';

  return (
    <span className="relative inline-flex shrink-0 items-center gap-1">
      <button type="button"
        onClick={() => voice.setLang(other)}
        aria-label={`Voice language: ${voice.lang === 'ta-IN' ? 'Tamil' : 'English'}. Switch to ${other === 'ta-IN' ? 'Tamil' : 'English'}`}
        title={voice.lang === 'ta-IN' ? 'தமிழில் பேசுங்கள் — tap for English' : 'Speak in English — tap for தமிழ்'}
        className={`rounded-full border border-suvai-border bg-suvai-surface font-bold text-suvai-muted shadow-card transition hover:border-suvai-gold hover:text-suvai-ink active:scale-95 ${compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'}`}>
        {voice.lang === 'ta-IN' ? 'தமிழ்' : 'EN'}
      </button>
      <button type="button" onClick={voice.start}
        aria-label={voice.listening ? 'Stop listening' : `${label} in ${voice.lang === 'ta-IN' ? 'Tamil' : 'English'}`}
        aria-pressed={voice.listening}
        title={voice.supported
          ? (voice.lang === 'ta-IN' ? 'தமிழில் தேடுங்கள்' : 'Search by voice')
          : 'Voice search is not supported in this browser'}
        className={`relative flex items-center justify-center rounded-full border shadow-card transition active:scale-95 ${compact ? 'h-9 w-9' : 'h-10 w-10'} ${
          voice.listening
            ? 'voice-listening border-transparent bg-suvai-primary text-white'
            : 'border-suvai-border bg-suvai-surface text-suvai-primary hover:border-suvai-gold'}`}>
        <MicIcon />
      </button>

      {(voice.listening || voice.message) && (
        <span role="status" aria-live="polite"
          className={`animate-pop absolute right-0 top-[calc(100%+8px)] z-[70] w-60 max-w-[78vw] rounded-2xl border border-suvai-gold/60 bg-suvai-surface px-3.5 py-2.5 text-left text-[13px] leading-snug text-suvai-ink shadow-card ${!voice.listening && messageFading ? 'toast-fading' : ''}`}>
          {voice.listening ? (
            <>
              <span className="flex items-center gap-2 font-bold text-suvai-primary">
                <span aria-hidden className="voice-dot h-2 w-2 rounded-full bg-suvai-primary" />
                {voice.lang === 'ta-IN' ? 'கேட்கிறேன்… பேசுங்கள்' : 'Listening… speak now'}
              </span>
              {voice.interim && <span className="mt-1 block text-suvai-muted">“{voice.interim}”</span>}
            </>
          ) : (
            <>
              {voice.message}
              <button type="button" onClick={() => voice.setMessage(null)}
                className="mt-1 block font-bold text-suvai-primary">Okay</button>
            </>
          )}
        </span>
      )}
    </span>
  );
}
