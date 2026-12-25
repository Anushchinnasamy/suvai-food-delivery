import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceLang = 'ta-IN' | 'en-IN';

/* Minimal Web Speech API surface (not in TS DOM lib everywhere). */
interface SpeechAlternativeLike { transcript: string }
interface SpeechResultLike { isFinal: boolean; 0: SpeechAlternativeLike; length: number }
interface SpeechEventLike { resultIndex: number; results: ArrayLike<SpeechResultLike> }
interface SpeechErrorLike { error?: string }
interface RecognitionLike {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: SpeechEventLike) => void) | null;
  onerror: ((e: SpeechErrorLike) => void) | null;
  onend: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
}
type RecognitionCtor = new () => RecognitionLike;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const LANG_KEY = 'suvai.voiceLang';
export function storedVoiceLang(): VoiceLang {
  try { return localStorage.getItem(LANG_KEY) === 'en-IN' ? 'en-IN' : 'ta-IN'; }
  catch { return 'ta-IN'; }
}

/**
 * Tamil / English voice input via the Web Speech API.
 * Interim transcripts stream to onInterim as the user speaks; the
 * final transcript goes to onTranscript. When the browser has no
 * SpeechRecognition (Firefox, some in-app browsers) `supported` is
 * false and start() surfaces a friendly fallback message instead.
 */
export function useVoiceSearch({ onTranscript, onInterim }: {
  onTranscript: (text: string) => void;
  onInterim?: (text: string) => void;
}) {
  const [lang, setLangState] = useState<VoiceLang>(storedVoiceLang);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const recRef = useRef<RecognitionLike | null>(null);
  const cbRef = useRef({ onTranscript, onInterim });
  cbRef.current = { onTranscript, onInterim };
  const supported = recognitionCtor() !== null;

  const setLang = useCallback((next: VoiceLang) => {
    setLangState(next);
    try { localStorage.setItem(LANG_KEY, next); } catch { /* private mode */ }
  }, []);

  const stop = useCallback(() => {
    try { recRef.current?.stop(); } catch { /* already stopped */ }
  }, []);

  useEffect(() => () => { try { recRef.current?.abort(); } catch { /* noop */ } }, []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setMessage('Voice search is not supported in this browser — please type instead. (Chrome / Edge work best.)');
      return;
    }
    if (listening) { stop(); return; }
    setMessage(null);
    setInterim('');
    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let interimText = '';
      let finalText = '';
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const r = e.results[i];
        const text = r[0]?.transcript ?? '';
        if (r.isFinal) finalText += text; else interimText += text;
      }
      if (interimText) {
        setInterim(interimText);
        cbRef.current.onInterim?.(interimText);
      }
      if (finalText.trim()) {
        setInterim('');
        cbRef.current.onTranscript(finalText.trim());
      }
    };
    rec.onerror = (e) => {
      setListening(false);
      setInterim('');
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setMessage('Microphone access was blocked — allow it in your browser settings, or type instead.');
      } else if (e.error === 'no-speech') {
        setMessage(lang === 'ta-IN' ? 'ஒலி கேட்கவில்லை — மீண்டும் முயற்சிக்கவும்.' : "Didn't catch that — please try again.");
      } else if (e.error && e.error !== 'aborted') {
        setMessage('Voice search hit a snag — please type instead.');
      }
    };
    rec.onend = () => { setListening(false); setInterim(''); };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setMessage('Voice search could not start — please type instead.');
    }
  }, [lang, listening, stop]);

  return { lang, setLang, listening, interim, message, setMessage, supported, start, stop };
}
