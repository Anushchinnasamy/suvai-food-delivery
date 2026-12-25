import { useEffect, useRef, useState } from 'react';
import { api, ApiClientError } from '../api/client';
import type { AiChatResponse, AiDishView, DishView, RestaurantView } from '../api/types';
import { localImage } from '../utils/images';
import { NutritionBadges } from './Nutrition';
import { SuvaiSpinner } from './Spinner';
import { VoiceSearchButton } from './VoiceSearchButton';

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  provider?: string | null;
  dishes?: AiDishView[];
}

const SUGGESTIONS = [
  'Spicy veg dinner under ₹300',
  'High protein lunch near me',
  'Kids friendly tiffin',
  'இன்று இரவு சாப்பாட்டுக்கு என்ன சிறந்தது?',
  'Light diabetic-friendly meal',
  'Best biryani in Chennai',
];

const SparkleIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2zM19 15l.9 2.6L22.5 18.5l-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9L19 15z" />
  </svg>
);
const SendIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m22 2-7 20-4-9-9-4 20-7zM22 2 11 13" />
  </svg>
);

/**
 * AI Taste Assistant — floating chat on every main screen.
 * POST /api/v1/catalog/ai/chat {message, area, vegOnly, budget}
 * -> {reply, provider, dishes, intent}. Provider badge shows
 * Gemini vs the local fallback engine. Dish cards add straight to
 * the cart (guests get the standard login prompt via onAdd).
 */
export function AiTasteAssistant({ area, loggedIn, onAdd, onOpenRestaurant }: {
  area: string;
  loggedIn: boolean;
  onAdd: (dish: DishView, restaurant: RestaurantView) => void;
  onOpenRestaurant?: (restaurantId: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([{
    id: 0, role: 'assistant',
    text: 'Vanakkam! 🙏 Tell me your mood, budget or craving — in English or தமிழில் — and I will find dishes you will love.',
  }]);
  const [input, setInput] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [budget, setBudget] = useState('');
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<Record<number, boolean>>({});
  const idRef = useRef(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
    }
  }, [open]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  async function send(raw: string) {
    const message = raw.trim();
    if (!message || busy) return;
    setInput('');
    setMessages((m) => [...m, { id: idRef.current++, role: 'user', text: message }]);
    setBusy(true);
    try {
      const res = await api.post<AiChatResponse>('/api/v1/catalog/ai/chat', {
        message,
        area: area || undefined,
        vegOnly,
        budget: budget ? Number(budget) : undefined,
      });
      setMessages((m) => [...m, {
        id: idRef.current++, role: 'assistant',
        text: res.reply || 'Here are some picks for you:',
        provider: res.provider ?? null,
        dishes: res.dishes ?? [],
      }]);
    } catch (e) {
      setMessages((m) => [...m, {
        id: idRef.current++, role: 'assistant',
        text: e instanceof ApiClientError && e.status !== 0
          ? `Sorry, I could not answer that just now (${e.message}). Try asking for a dish, mood or budget.`
          : 'Sorry, I cannot reach the kitchen brain right now. Please try again in a moment.',
      }]);
    } finally {
      setBusy(false);
    }
  }

  function addDish(d: AiDishView) {
    const dish: DishView = {
      id: d.id, name: d.name, price: d.price, veg: d.veg, category: '',
      description: null, bestseller: false, rating: null, imageUrl: d.imageUrl ?? null,
      spiceLevel: d.spiceLevel ?? null, calories: d.calories ?? null,
      proteinGrams: d.proteinGrams ?? null,
    };
    const restaurant = {
      id: d.restaurantId, name: d.restaurantName, area: d.area ?? area,
    } as RestaurantView;
    onAdd(dish, restaurant);
    if (loggedIn) {
      setAdded((a) => ({ ...a, [d.id]: true }));
      window.setTimeout(() => setAdded((a) => ({ ...a, [d.id]: false })), 2500);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        aria-label="Open AI assistant"
        title="AI assistant"
        className="group animate-fade-up fixed bottom-[7.5rem] right-4 z-[45] flex h-14 items-center rounded-full px-4 font-bold text-[#FFF3E2] shadow-glow transition-all duration-300 hover:brightness-125 focus-visible:brightness-125 active:scale-95 md:bottom-6 md:right-6"
        style={{ background: 'linear-gradient(120deg,#124A2A,#176B34)', border: '1px solid rgba(217,164,65,.65)' }}>
        <span className="shrink-0 text-[#F0CD82]"><SparkleIcon /></span>
        {/* Icon only by default; label expands on hover / keyboard focus.
            On touch screens a tap opens the assistant directly. */}
        <span aria-hidden
          className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-300 group-hover:ml-2 group-hover:max-w-[10rem] group-hover:opacity-100 group-focus-visible:ml-2 group-focus-visible:max-w-[10rem] group-focus-visible:opacity-100">
          AI assistant
        </span>
      </button>
    );
  }

  return (
    <section aria-label="AI Taste Assistant"
      className="animate-pop fixed inset-x-3 bottom-20 z-[55] flex max-h-[min(640px,calc(100dvh-110px))] flex-col overflow-hidden rounded-[1.6rem] border border-suvai-gold/60 bg-suvai-surface shadow-2xl sm:inset-x-auto sm:right-5 sm:w-[400px] md:bottom-6">
      <header className="kolam-gold flex items-center gap-3 px-4 py-3.5 text-[#FFF3E2]"
        style={{ background: 'linear-gradient(120deg,#124A2A,#0E3A21)' }}>
        <img src="/suvai-icon.webp" alt="" width={40} height={40}
          className="h-10 w-10 rounded-xl object-cover ring-1 ring-[#D9A441]/70" />
        <div className="min-w-0 flex-1 leading-tight">
          <h2 className="font-display text-[17px] font-extrabold text-[#FFF3E2]">AI Taste Assistant</h2>
          <p className="truncate text-xs text-white/75">
            {area ? `Picks around ${area}` : 'Picks across Chennai'} · English / தமிழ்
          </p>
        </div>
        <span className="text-[#F0CD82]"><SparkleIcon /></span>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close AI Taste Assistant"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/30 text-lg transition hover:bg-white/10 active:scale-95">
          ✕
        </button>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-suvai-cream px-3.5 py-3.5">
        {messages.map((m) => (
          <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-card ${
              m.role === 'user'
                ? 'btn-deep rounded-br-md'
                : 'rounded-bl-md border border-suvai-border bg-suvai-surface text-suvai-ink'}`}>
              {m.role === 'assistant' && m.provider && (
                <span className={`mb-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                  /gemini/i.test(m.provider)
                    ? 'bg-suvai-accentSoft text-suvai-accent'
                    : 'tone-warn'}`}>
                  {/gemini/i.test(m.provider) ? '✦ Gemini' : '✦ Local picks'}
                </span>
              )}
              <p className="whitespace-pre-wrap">{m.text}</p>
              {m.dishes && m.dishes.length > 0 && (
                <div className="mt-2.5 space-y-2">
                  {m.dishes.map((d) => (
                    <article key={`${d.restaurantId}-${d.id}`}
                      className="flex gap-3 rounded-2xl border border-suvai-border bg-suvai-cream p-2.5">
                      <img src={localImage(d.imageUrl, d.name)} alt={d.name} loading="lazy"
                        className="h-16 w-16 shrink-0 rounded-xl object-cover" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-1.5">
                          <span aria-hidden className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ background: d.veg ? '#1F9D4D' : '#D64541' }} />
                          <h3 className="text-sm font-bold leading-snug text-suvai-ink">{d.name}</h3>
                        </div>
                        <button type="button" disabled={!onOpenRestaurant}
                          onClick={() => { setOpen(false); onOpenRestaurant?.(d.restaurantId); }}
                          className="truncate text-left text-xs text-suvai-muted transition enabled:hover:text-suvai-primary">
                          {d.restaurantName}{d.area ? ` · ${d.area}` : ''}
                        </button>
                        <div className="mt-1"><NutritionBadges dish={d} showFlags={false} /></div>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className="font-display text-[15px] font-bold text-suvai-ink">
                            ₹{Number.isInteger(d.price) ? d.price : d.price.toFixed(2)}
                          </span>
                          <button type="button" onClick={() => addDish(d)}
                            aria-label={loggedIn ? `Add ${d.name} to cart` : `Login to add ${d.name} to cart`}
                            className="btn-deep shrink-0 rounded-full px-4 py-1.5 text-[13px] font-bold shadow transition hover:brightness-125 active:scale-95">
                            {added[d.id] ? 'Added ✓' : loggedIn ? 'Add +' : 'Login to add'}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start" role="status" aria-live="polite" aria-label="Assistant is thinking">
            <div className="flex items-center gap-2.5 rounded-2xl rounded-bl-md border border-suvai-border bg-suvai-surface px-3.5 py-2.5 text-sm font-semibold text-suvai-muted shadow-card">
              <SuvaiSpinner size={22} tone="gold" />
              Tasting the menu
              <span aria-hidden className="typing-dots"><span>.</span><span>.</span><span>.</span></span>
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-suvai-border bg-suvai-surface px-3.5 pb-3.5 pt-2.5">
        <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-2">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" disabled={busy} onClick={() => void send(s)}
              className="shrink-0 rounded-full border border-suvai-border bg-suvai-cream px-3 py-1.5 text-xs font-semibold text-suvai-ink transition hover:border-suvai-gold hover:text-suvai-primary active:scale-95 disabled:opacity-60">
              {s}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 pb-2 text-xs font-semibold text-suvai-muted">
          <button type="button" aria-pressed={vegOnly} onClick={() => setVegOnly(!vegOnly)}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 transition active:scale-95 ${
              vegOnly ? 'border-suvai-accent bg-suvai-accentSoft text-suvai-accent' : 'border-suvai-border bg-suvai-surface'}`}>
            <span aria-hidden className="h-2 w-2 rounded-full bg-[#1F9D4D]" /> Veg only
          </button>
          <label className="flex items-center gap-1.5 rounded-full border border-suvai-border bg-suvai-surface py-1 pl-3 pr-1.5">
            Budget
            <select value={budget} onChange={(e) => setBudget(e.target.value)} aria-label="Budget"
              className="cursor-pointer rounded-full bg-transparent py-0.5 pr-1 font-bold text-suvai-ink outline-none">
              <option value="">Any</option>
              <option value="200">≤ ₹200</option>
              <option value="300">≤ ₹300</option>
              <option value="500">≤ ₹500</option>
              <option value="800">≤ ₹800</option>
            </select>
          </label>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void send(input); }}
          className="flex items-center gap-2">
          <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)}
            placeholder="Ask… / கேளுங்கள்… e.g. spicy veg under ₹300"
            aria-label="Ask the AI Taste Assistant"
            className="min-w-0 flex-1 rounded-full border border-suvai-border bg-suvai-cream px-4 py-2.5 text-sm text-suvai-ink outline-none transition focus:border-suvai-gold" />
          <VoiceSearchButton compact label="Speak to the assistant"
            onInterim={(t) => setInput(t)}
            onTranscript={(t) => setInput(t)} />
          <button type="submit" disabled={busy || !input.trim()} aria-label="Send message"
            className="btn-deep flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-glow transition hover:brightness-125 active:scale-95 disabled:opacity-50">
            {busy ? <SuvaiSpinner size={20} tone="cream" /> : <SendIcon />}
          </button>
        </form>
      </div>
    </section>
  );
}
