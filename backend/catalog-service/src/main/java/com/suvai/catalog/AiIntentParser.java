package com.suvai.catalog;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Deterministic intent parsing for the AI food assistant: extracts budget,
 * veg preference, spice, meal, dish keywords, area and dietary flags from
 * a free-text message in English, Tamil script, or transliterated Tamil
 * (Tanglish). Explicit request fields (area / vegOnly / budget) always win
 * over values guessed from the message.
 *
 * <p>The parsed intent only ever <em>filters the real catalog</em> (via
 * CatalogService.listDishes); the language model, when used, is grounded
 * on the dishes that search returns and cannot invent dishes.
 */
final class AiIntentParser {

    private AiIntentParser() {
    }

    /**
     * @param meal             BREAKFAST/LUNCH/DINNER/SNACKS/DESSERTS or null
     * @param vegOnly          TRUE veg only, FALSE explicitly non-veg, null either
     * @param budget           max dish price in rupees, or null
     * @param spice            MILD/MEDIUM/HOT or null
     * @param area             delivery area name or null (all areas)
     * @param keywords         dish keywords found, most specific first
     * @param search           primary keyword used as catalog search, or null
     * @param language         "en", "ta" (Tamil script) or "ta-Latn" (Tanglish)
     * @param maxCalories      set for light/low-calorie requests
     * @param minProtein       set for high-protein requests
     */
    record Intent(String meal, Boolean vegOnly, Integer budget, String spice,
                  String area, List<String> keywords, String search, String language,
                  boolean kidsFriendly, boolean diabeticFriendly, boolean fasting,
                  Integer maxCalories, Integer minProtein) {
    }

    private static final Pattern BUDGET_BEFORE = Pattern.compile(
            "(?:under|below|within|up\\s*to|upto|max(?:imum)?|budget(?:\\s+is)?|"
                    + "₹|rs\\.?|inr)\\s*(\\d{2,5})");
    private static final Pattern BUDGET_AFTER = Pattern.compile(
            "(\\d{2,5})\\s*(?:rupees|rs\\.?|₹|kulla|ulla|within)");

    /** Dish keywords, most specific first; the first match is the search term. */
    private static final List<String> KEYWORDS = List.of(
            "chicken kothu parotta", "mutton kothu parotta", "kothu parotta",
            "chicken biryani", "mutton biryani", "egg biryani", "veg biryani",
            "prawn biryani", "fish biryani", "biryani",
            "masala dosa", "ghee roast", "rava dosa", "onion dosa", "podi dosa",
            "mysore dosa", "egg dosa", "set dosa", "kal dosa", "dosa",
            "mini idli", "rava idli", "idli",
            "sakkarai pongal", "ven pongal", "pongal",
            "medu vada", "sambar vada", "masala vadai", "vada", "vadai",
            "rava upma", "upma", "poori", "appam", "idiyappam",
            "pesarattu", "adai", "puttu",
            "south indian meals", "special meals", "sadya", "meals", "thali",
            "curd rice", "sambar rice", "rasam rice", "lemon rice", "tomato rice",
            "coconut rice", "puliyodharai", "bisibelebath",
            "bun parotta", "parotta",
            "chicken chettinad", "chettinad", "chicken 65", "gobi 65",
            "chilli chicken", "pepper chicken", "fish fry", "egg curry",
            "paneer", "mushroom", "kurma", "stew", "sambar", "rasam",
            "onion bajji", "bajji", "bonda", "sundal", "murukku", "samosa",
            "filter coffee", "coffee", "masala tea", "tea", "buttermilk",
            "rose milk", "sarbath",
            "pal payasam", "payasam", "kesari", "gulab jamun", "jigarthanda",
            "falooda", "mysore pak", "jangiri", "halwa",
            "pizza", "pasta", "burger", "shawarma", "noodles", "fried rice",
            "momos", "kebab", "tikka",
            "chicken", "mutton", "prawn", "fish", "egg");

    private static final List<String> NON_VEG_WORDS = List.of(
            "non veg", "non-veg", "nonveg", "asaivam", "chicken", "mutton",
            "fish", "prawn", " egg ", "eggs", "meen", "kozhi", "aadu");

    private static final List<String> TANGLISH_WORDS = List.of(
            "venum", "sapida", "sapadu", "saapadu", "kaaram", "kulla", "iruka",
            "irukka", "sollu", "enakku", "konjam", "nalla", "saivam", "asaivam",
            "kalai", "madhiyam", "iravu", "kozhandhai", "viratham", "thevai",
            "paaka", "kudunga", "thanga", "romba", "pasikudhu", "pasikkudhu");

    static Intent parse(String message, String requestArea, Boolean requestVegOnly,
                        Integer requestBudget) {
        String raw = message == null ? "" : message;
        String m = " " + raw.toLowerCase(Locale.ROOT).trim() + " ";

        String language = detectLanguage(raw, m);
        Integer budget = requestBudget != null && requestBudget > 0
                ? requestBudget : parseBudget(m);
        Boolean vegOnly = parseVeg(m, requestVegOnly);
        String spice = parseSpice(m);
        String meal = parseMeal(m);
        List<String> keywords = parseKeywords(m);
        String area = requestArea != null && !requestArea.isBlank()
                ? requestArea.trim() : parseArea(m);

        boolean kids = containsAny(m, "kids", "kid friendly", "children", "child",
                "kozhandhai", "குழந்தை");
        boolean diabetic = containsAny(m, "diabetic", "diabetes", "low carb",
                "low-carb", "sugar patient", "சர்க்கரை");
        boolean fasting = containsAny(m, "fasting", "viratham", "no onion",
                "no garlic", "without onion", "without garlic", "விரதம்");
        Integer maxCalories = containsAny(m, "low calorie", "low-calorie",
                " light ", "light food", "weight loss", " diet ", "கலோரி") ? 450 : null;
        Integer minProtein = containsAny(m, "high protein", "protein",
                "புரதம்") ? 20 : null;
        if (fasting) {
            vegOnly = Boolean.TRUE;
            if (spice == null) {
                spice = "MILD";
            }
            maxCalories = maxCalories == null ? 450 : Math.min(maxCalories, 450);
        }

        String search = keywords.isEmpty() ? null : keywords.get(0);
        return new Intent(meal, vegOnly, budget, spice, area, keywords, search,
                language, kids, diabetic, fasting, maxCalories, minProtein);
    }

    private static String detectLanguage(String raw, String lower) {
        for (int i = 0; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            if (ch >= '\u0B80' && ch <= '\u0BFF') { // Tamil Unicode block
                return "ta";
            }
        }
        for (String word : TANGLISH_WORDS) {
            if (lower.contains(" " + word) || lower.contains(word + " ")) {
                return "ta-Latn";
            }
        }
        return "en";
    }

    private static Integer parseBudget(String m) {
        Matcher before = BUDGET_BEFORE.matcher(m);
        if (before.find()) {
            return saneBudget(Integer.parseInt(before.group(1)));
        }
        Matcher after = BUDGET_AFTER.matcher(m);
        if (after.find()) {
            return saneBudget(Integer.parseInt(after.group(1)));
        }
        return null;
    }

    private static Integer saneBudget(int value) {
        return value >= 20 && value <= 100_000 ? value : null;
    }

    private static Boolean parseVeg(String m, Boolean requestVegOnly) {
        if (Boolean.TRUE.equals(requestVegOnly)) {
            return Boolean.TRUE;
        }
        boolean explicitVeg = containsAny(m, "pure veg", " veg ", "vegetarian",
                "saivam", "சைவம்");
        boolean explicitNonVeg = NON_VEG_WORDS.stream().anyMatch(m::contains);
        if (explicitVeg && !containsAny(m, "non veg", "non-veg", "nonveg", "asaivam")) {
            return Boolean.TRUE;
        }
        if (explicitNonVeg) {
            return Boolean.FALSE;
        }
        return requestVegOnly; // may be FALSE from the request, or null
    }

    private static String parseSpice(String m) {
        if (containsAny(m, "less spicy", "not spicy", "mild", "no spice",
                "kaaram kammiya", "kaaram kammi", "காரம் கம்மி", "காரம் இல்லாமல்")) {
            return "MILD";
        }
        if (containsAny(m, "very spicy", "extra spicy", "spicy",
                "kaaram adhigam", "nalla kaaram", "காரமாக", "காரம்")) {
            return "HOT";
        }
        if (m.contains("medium spice") || m.contains("medium spicy")) {
            return "MEDIUM";
        }
        return null;
    }

    private static String parseMeal(String m) {
        if (containsAny(m, "breakfast", "kalai", "morning", "காலை")) {
            return "BREAKFAST";
        }
        if (containsAny(m, "lunch", "madhiyam", "afternoon", "மதியம்")) {
            return "LUNCH";
        }
        if (containsAny(m, "dinner", "iravu", "night", "இரவு")) {
            return "DINNER";
        }
        if (containsAny(m, "snack", "evening", "tiffin", "மாலை")) {
            return "SNACKS";
        }
        if (containsAny(m, "dessert", "sweet", "இனிப்பு")) {
            return "DESSERTS";
        }
        return null;
    }

    private static List<String> parseKeywords(String m) {
        List<String> found = new ArrayList<>();
        for (String keyword : KEYWORDS) {
            // Short keywords need word boundaries ("egg" in "veggie",
            // "tea" in "steak" must not match); m is space-padded.
            boolean matches = keyword.length() <= 3
                    ? m.contains(" " + keyword + " ") || m.contains(" " + keyword + "s ")
                    : m.contains(keyword);
            if (matches) {
                // Skip keywords already covered by a more specific match,
                // e.g. "dosa" inside "masala dosa".
                boolean covered = found.stream().anyMatch(f -> f.contains(keyword));
                if (!covered) {
                    found.add(keyword);
                }
            }
            if (found.size() >= 4) {
                break;
            }
        }
        return List.copyOf(found);
    }

    private static String parseArea(String m) {
        for (String area : SouthIndianData.AREAS) {
            if (m.contains(area.toLowerCase(Locale.ROOT))) {
                return area;
            }
        }
        return null;
    }

    private static boolean containsAny(String text, String... needles) {
        for (String needle : needles) {
            if (text.contains(needle)) {
                return true;
            }
        }
        return false;
    }
}
