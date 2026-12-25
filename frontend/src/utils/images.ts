/**
 * Local food images (public/images) — the catalog API may return remote
 * URLs, which company proxies/firewalls often block. Map every known
 * seed photo (and any food keyword) to a bundled local image so the
 * UI works fully offline. No backend change needed.
 *
 * South Indian dishes resolve to the HD set in public/images/dishes/
 * (1600px). A URL that already points at a local path ('/…') is passed
 * through untouched, so backend-provided local imageUrls always win.
 */
const BY_PHOTO_ID: Record<string, string> = {
  '1563379091339-03b21ab4a4f8': '/images/dishes/biryani.jpg',
  '1630383249896-424e482df921': '/images/dishes/dosa.jpg',
  '1513104890138-7c749659a591': '/images/pizza.jpg',
  '1568901346375-23c9450c58cd': '/images/burger.jpg',
  '1585032226651-759b368d7246': '/images/chinese.jpg',
  '1585937421612-70a008356fbe': '/images/north-indian.jpg',
  '1529006557810-274b9b2fc783': '/images/shawarma.jpg',
  '1551024506-0bccd828d307': '/images/dishes/dessert.jpg',
  '1504674900247-0877df9cc836': '/images/auth-hero.jpg',
};

/**
 * Keyword → HD dish photo. Order matters: the most specific dishes are
 * tested first (filter coffee before generic drinks, chicken 65 before
 * chicken, biryani before egg/chicken so "Egg Biryani" stays a biryani,
 * chaat before poori so "Pani Puri" is chaat, paneer curry before plain
 * paneer, …). Generic category words (meals, snacks, desserts, tiffin)
 * sit late so a specific dish name always wins over its category.
 */
const KEYWORDS: [RegExp, string][] = [
  // Drinks & sweets with their own photo
  [/filter coffee|kaapi|\bcoffee\b/i, '/images/dishes/filter-coffee.jpg'],
  [/jigarthanda|falooda/i, '/images/dishes/falooda.jpg'],
  [/payasam/i, '/images/dishes/payasam.jpg'],
  [/kesari/i, '/images/dishes/kesari.jpg'],
  [/\bchai\b|masala tea|\btea\b/i, '/images/dishes/tea.jpg'],
  [/cooler|mojito|lemonade|sarbath|sharbat|rose milk|badam milk|buttermilk|\blassi\b|milkshake|\bshake\b|\bjuice\b/i, '/images/dishes/cooler.jpg'],

  // Signature non-veg
  [/chicken\s*65/i, '/images/dishes/chicken-65.jpg'],
  [/handi[^.]*biryani|biryani[^.]*handi/i, '/images/dishes/biryani-handi.jpg'],
  [/(mutton|lamb|goat)[^.]*biryani|biryani[^.]*(mutton|lamb|goat)/i, '/images/dishes/biryani-plate.jpg'],
  [/biryani|biriyani|briyani/i, '/images/dishes/biryani.jpg'],
  [/fried rice/i, '/images/dishes/fried-rice.jpg'],
  [/noodle|hakka|chow mein|maggi/i, '/images/dishes/noodles.jpg'],
  [/prawn|shrimp|\bfish\b|seafood|\bcrab\b|squid|vanjaram|seer fish|\bmeen\b/i, '/images/dishes/prawn-curry.jpg'],
  [/fried chicken|chicken fry|chicken lollipop|\bwings\b|sukka|varuval/i, '/images/dishes/fried-chicken.jpg'],
  [/\begg\b|omelette|omlet/i, '/images/dishes/egg.jpg'],
  [/paneer[^.]*(curry|masala|butter|gravy)|(curry|masala|butter|gravy)[^.]*paneer/i, '/images/dishes/paneer-curry.jpg'],
  [/paneer/i, '/images/dishes/paneer.jpg'],
  [/grill|tandoori|kebab|\btikka\b|barbecue|\bbbq\b/i, '/images/dishes/grill.jpg'],
  [/non[-\s]?veg|platter/i, '/images/dishes/nonveg-platter.jpg'],

  // Tiffin / breakfast staples
  [/kothu|parotta|porotta/i, '/images/dishes/parotta.jpg'],
  [/appam|idiyappam|dosa|uthappam|uttapam|\badai\b/i, '/images/dishes/dosa.jpg'],
  [/idli|pongal|upma|\bvada\b|medu|puttu/i, '/images/dishes/idli.jpg'],
  [/chaat|pani puri|bhel|dahi puri|sev puri/i, '/images/dishes/chaat.jpg'],
  [/poori|\bpuri\b/i, '/images/dishes/poori.jpg'],
  [/bajji|bonda|samosa|sundal|vadai|pakora|murukku|paniyaram/i, '/images/dishes/snacks.jpg'],

  // Variety rice (fried rice / noodles handled above, before egg)
  [/curd rice|lemon rice|tamarind rice|puliyodharai|tomato rice|coconut rice|sambar rice|rasam rice|variety rice/i, '/images/dishes/lemon-rice.jpg'],

  // Curries (paneer handled above, before grill/tikka)
  [/curry|gravy|kurma|korma|salna|chettinad|masala|avial|kootu/i, '/images/dishes/curry.jpg'],

  // Meals & generic categories (late: specific names above win)
  [/sadhya|banana leaf|thali/i, '/images/dishes/thali.jpg'],
  [/south indian|\bmeals\b|\bmeal\b/i, '/images/dishes/meals.jpg'],
  [/laddu|jalebi|mysore pak|halwa|gulab jamun|jamun|rasmalai|burfi|barfi|\bsweets?\b/i, '/images/dishes/sweets.jpg'],
  [/dessert|ice cream|\bcake\b|pastry|brownie|pudding|kulfi/i, '/images/dishes/dessert.jpg'],
  [/\bsnacks?\b/i, '/images/dishes/snacks.jpg'],
  [/\btiffin\b|\bbreakfast\b/i, '/images/dishes/idli.jpg'],

  // Other cuisines that may still appear in menus
  [/pizza|pasta|garlic bread/i, '/images/pizza.jpg'],
  [/burger|fries|\bwrap\b/i, '/images/burger.jpg'],
  [/manchurian|momo|chinese|\bsoup\b|schezwan/i, '/images/chinese.jpg'],
  [/butter chicken|\bdal\b|rogan|palak|\bnaan\b|paratha|north indian|mughlai/i, '/images/north-indian.jpg'],
  [/shawarma|falafel|hummus|arabian/i, '/images/shawarma.jpg'],
];

/** Fallback rotation for unrecognised dishes — South Indian HD set. */
const ALL = [
  '/images/dishes/meals.jpg',
  '/images/dishes/dosa.jpg',
  '/images/dishes/biryani.jpg',
  '/images/dishes/thali.jpg',
  '/images/dishes/parotta.jpg',
  '/images/dishes/curry.jpg',
  '/images/dishes/idli.jpg',
  '/images/dishes/snacks.jpg',
];

export function localImage(url: string | null | undefined, hint = ''): string {
  if (url && url.startsWith('/')) return url;
  if (url) {
    for (const [id, local] of Object.entries(BY_PHOTO_ID)) {
      if (url.includes(id)) return local;
    }
  }
  const text = `${hint} ${url ?? ''}`;
  for (const [re, local] of KEYWORDS) if (re.test(text)) return local;
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return ALL[h % ALL.length];
}

export const AUTH_HERO = '/images/auth-hero.jpg';
