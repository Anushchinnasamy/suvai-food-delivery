/**
 * Search-query normalisation for typed + voice search.
 *
 * Voice recognition routinely hears "chicken biriyani" (or the Tamil
 * "சிக்கன் பிரியாணி") while the menu says "Chicken Biryani" — an exact
 * substring search then finds nothing. Normalising spelling variants,
 * Tanglish/Tamil dish words and filler phrases ("show me…", "enakku…
 * venum") to the menu's canonical words makes both voice and typed
 * search forgiving. The backend applies the same normalisation
 * (SearchText.java), so either side alone would help; both together
 * keep the displayed query clean too.
 */

/** Word-for-word canonicalisation (keys are already lower-case). */
const WORD_MAP: Record<string, string> = {
  // Biryani family — the reported voice-search failure.
  biriyani: 'biryani', briyani: 'biryani', biryaani: 'biryani',
  biriani: 'biryani', bhiryani: 'biryani', biryanies: 'biryani',
  // Common dish spellings / voice mis-hearings.
  dosai: 'dosa', thosai: 'dosa', dosas: 'dosa',
  idly: 'idli', idlis: 'idli', idlee: 'idli',
  parotha: 'parotta', paratha: 'parotta', barotta: 'parotta', porotta: 'parotta',
  chiken: 'chicken', chickan: 'chicken', chikken: 'chicken',
  muttan: 'mutton', matton: 'mutton',
  panner: 'paneer', panir: 'paneer',
  cofee: 'coffee', coffe: 'coffee', kaapi: 'coffee', kapi: 'coffee',
  ponggal: 'pongal', venpongal: 'pongal',
  vadai: 'vada', vadaii: 'vada',
  sambar: 'sambar', sambhar: 'sambar', saambar: 'sambar',
  rasam: 'rasam', raasam: 'rasam',
  payasam: 'payasam', paayasam: 'payasam',
  kesari: 'kesari', kesaree: 'kesari',
  uthappam: 'uttapam', oothappam: 'uttapam', utthappam: 'uttapam',
  appam: 'appam', aappam: 'appam',
  idiyappam: 'idiyappam', iddiappam: 'idiyappam',
  pesarattu: 'pesarattu', pesaratu: 'pesarattu',
  kothu: 'kothu', kottu: 'kothu',
  chettinadu: 'chettinad', chettinaad: 'chettinad',
  meals: 'meals', sappadu: 'meals', saapadu: 'meals', sapadu: 'meals',
  tiffen: 'tiffin', tifin: 'tiffin',
  vegitarian: 'veg', vegetarian: 'veg', saivam: 'veg',
  nonveg: 'non-veg', 'non-veg': 'non-veg',
  // Tamil-script dish words (ta-IN voice recognition output).
  'பிரியாணி': 'biryani', 'பிரியானி': 'biryani',
  'சிக்கன்': 'chicken', 'கோழி': 'chicken',
  'மட்டன்': 'mutton', 'ஆட்டு': 'mutton',
  'தோசை': 'dosa', 'இட்லி': 'idli', 'பரோட்டா': 'parotta',
  'காபி': 'coffee', 'பொங்கல்': 'pongal', 'வடை': 'vada',
  'சாம்பார்': 'sambar', 'ரசம்': 'rasam', 'பாயாசம்': 'payasam',
  'சாப்பாடு': 'meals', 'டிபன்': 'tiffin', 'பன்னீர்': 'paneer',
  'மீன்': 'fish', 'முட்டை': 'egg', 'இறால்': 'prawn',
  'சைவம்': 'veg', 'அசைவம்': 'non-veg',
};

/** Filler words/phrases voice users add around the actual dish. */
const FILLER = new Set([
  'please', 'show', 'me', 'search', 'for', 'find', 'i', 'want', 'need',
  'give', 'get', 'order', 'near', 'nearby', 'the', 'a', 'an', 'some',
  'enakku', 'enaku', 'venum', 'vendum', 'kondu', 'vaa', 'kudu',
  'எனக்கு', 'வேண்டும்', 'வேணும்', 'கொடு', 'தேடு',
]);

/**
 * Canonical form of a search query: lower-case, punctuation stripped,
 * variants mapped, filler removed. "Chicken biriyani!" and
 * "சிக்கன் பிரியாணி வேண்டும்" both become "chicken biryani".
 * Returns '' when nothing searchable remains.
 */
export function normalizeSearchQuery(raw: string): string {
  if (!raw) return '';
  const cleaned = raw
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const words = cleaned
    .split(' ')
    .filter((w) => w && !FILLER.has(w))
    .map((w) => WORD_MAP[w] ?? w);
  // De-duplicate while keeping order ("biryani biryani" -> "biryani").
  return [...new Set(words)].join(' ');
}

/**
 * Token match used for client-side filtering (menu page): every
 * normalised query token must appear in the normalised haystack, so
 * "chicken biriyani" matches "Chicken Dum Biryani".
 */
export function matchesSearchQuery(haystack: string, rawQuery: string): boolean {
  const q = normalizeSearchQuery(rawQuery);
  if (!q) return true;
  const text = normalizeSearchQuery(haystack) || haystack.toLowerCase();
  return q.split(' ').every((token) => text.includes(token));
}
