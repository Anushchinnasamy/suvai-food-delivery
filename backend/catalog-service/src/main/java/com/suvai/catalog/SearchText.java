package com.suvai.catalog;

import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Forgiving search-text normalisation, mirrored on the frontend in
 * {@code utils/searchNormalize.ts}.
 *
 * <p>Voice search hears "chicken biriyani" (or Tamil
 * "சிக்கன் பிரியாணி") while the menu says "Chicken Biryani", so an
 * exact substring search found nothing. Canonicalising spelling
 * variants, Tanglish/Tamil dish words and filler phrases on both the
 * query and the haystack, then matching token-by-token, makes typed
 * and voice search behave the way users expect.
 */
final class SearchText {

    private SearchText() {
    }

    /** Word-for-word canonicalisation (keys are already lower-case). */
    private static final Map<String, String> WORD_MAP = Map.ofEntries(
            Map.entry("biriyani", "biryani"), Map.entry("briyani", "biryani"),
            Map.entry("biryaani", "biryani"), Map.entry("biriani", "biryani"),
            Map.entry("bhiryani", "biryani"), Map.entry("biryanies", "biryani"),
            Map.entry("dosai", "dosa"), Map.entry("thosai", "dosa"),
            Map.entry("dosas", "dosa"),
            Map.entry("idly", "idli"), Map.entry("idlis", "idli"),
            Map.entry("idlee", "idli"),
            Map.entry("parotha", "parotta"), Map.entry("paratha", "parotta"),
            Map.entry("barotta", "parotta"), Map.entry("porotta", "parotta"),
            Map.entry("chiken", "chicken"), Map.entry("chickan", "chicken"),
            Map.entry("chikken", "chicken"),
            Map.entry("muttan", "mutton"), Map.entry("matton", "mutton"),
            Map.entry("panner", "paneer"), Map.entry("panir", "paneer"),
            Map.entry("cofee", "coffee"), Map.entry("coffe", "coffee"),
            Map.entry("kaapi", "coffee"), Map.entry("kapi", "coffee"),
            Map.entry("ponggal", "pongal"), Map.entry("venpongal", "pongal"),
            Map.entry("vadai", "vada"), Map.entry("vadaii", "vada"),
            Map.entry("sambhar", "sambar"), Map.entry("saambar", "sambar"),
            Map.entry("raasam", "rasam"),
            Map.entry("paayasam", "payasam"),
            Map.entry("kesaree", "kesari"),
            Map.entry("uthappam", "uttapam"), Map.entry("oothappam", "uttapam"),
            Map.entry("utthappam", "uttapam"),
            Map.entry("aappam", "appam"),
            Map.entry("iddiappam", "idiyappam"),
            Map.entry("pesaratu", "pesarattu"),
            Map.entry("kottu", "kothu"),
            Map.entry("chettinadu", "chettinad"), Map.entry("chettinaad", "chettinad"),
            Map.entry("sappadu", "meals"), Map.entry("saapadu", "meals"),
            Map.entry("sapadu", "meals"),
            Map.entry("tiffen", "tiffin"), Map.entry("tifin", "tiffin"),
            Map.entry("vegitarian", "veg"), Map.entry("vegetarian", "veg"),
            Map.entry("saivam", "veg"), Map.entry("nonveg", "non-veg"),
            // Tamil-script dish words (ta-IN voice recognition output).
            Map.entry("பிரியாணி", "biryani"), Map.entry("பிரியானி", "biryani"),
            Map.entry("சிக்கன்", "chicken"), Map.entry("கோழி", "chicken"),
            Map.entry("மட்டன்", "mutton"), Map.entry("ஆட்டு", "mutton"),
            Map.entry("தோசை", "dosa"), Map.entry("இட்லி", "idli"),
            Map.entry("பரோட்டா", "parotta"), Map.entry("காபி", "coffee"),
            Map.entry("பொங்கல்", "pongal"), Map.entry("வடை", "vada"),
            Map.entry("சாம்பார்", "sambar"), Map.entry("ரசம்", "rasam"),
            Map.entry("பாயாசம்", "payasam"), Map.entry("சாப்பாடு", "meals"),
            Map.entry("டிபன்", "tiffin"), Map.entry("பன்னீர்", "paneer"),
            Map.entry("மீன்", "fish"), Map.entry("முட்டை", "egg"),
            Map.entry("இறால்", "prawn"), Map.entry("சைவம்", "veg"),
            Map.entry("அசைவம்", "non-veg"));

    /** Filler words voice users add around the actual dish. */
    private static final Set<String> FILLER = Set.of(
            "please", "show", "me", "search", "for", "find", "i", "want",
            "need", "give", "get", "order", "near", "nearby", "the", "a",
            "an", "some", "enakku", "enaku", "venum", "vendum", "kondu",
            "vaa", "kudu", "எனக்கு", "வேண்டும்", "வேணும்", "கொடு", "தேடு");

    /**
     * Canonical form: lower-case, punctuation stripped, variants
     * mapped, filler removed, duplicate words collapsed.
     * "Chicken biriyani!" and "சிக்கன் பிரியாணி வேண்டும்" both become
     * "chicken biryani". Blank in, blank out.
     */
    static String normalize(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String cleaned = raw.toLowerCase(Locale.ROOT)
                .replaceAll("[.,!?;:'\"()\\[\\]{}]", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (cleaned.isEmpty()) {
            return "";
        }
        Set<String> words = new LinkedHashSet<>();
        for (String word : cleaned.split(" ")) {
            if (!word.isEmpty() && !FILLER.contains(word)) {
                words.add(WORD_MAP.getOrDefault(word, word));
            }
        }
        return String.join(" ", words);
    }

    /**
     * True when every normalised query token appears in the
     * normalised haystack ("chicken biriyani" matches
     * "Chicken Dum Biryani · Biryani"). Blank query matches all.
     */
    static boolean matches(String haystack, String rawQuery) {
        String q = normalize(rawQuery);
        if (q.isEmpty()) {
            return true;
        }
        if (haystack == null || haystack.isBlank()) {
            return false;
        }
        String text = normalize(haystack);
        if (text.isEmpty()) {
            text = haystack.toLowerCase(Locale.ROOT);
        }
        for (String token : q.split(" ")) {
            if (!text.contains(token)) {
                return false;
            }
        }
        return true;
    }

    /**
     * Restaurant-search match: all tokens, or — because a dish query
     * like "chicken biryani" rarely appears verbatim in a restaurant's
     * name/cuisines — any substantial token (length &gt; 3), so
     * biryani kitchens still surface for a biryani voice search.
     */
    static boolean matchesAnyToken(String haystack, String rawQuery) {
        String q = normalize(rawQuery);
        if (q.isEmpty()) {
            return true;
        }
        if (matches(haystack, rawQuery)) {
            return true;
        }
        if (haystack == null || haystack.isBlank()) {
            return false;
        }
        String text = normalize(haystack);
        for (String token : q.split(" ")) {
            if (token.length() > 3 && text.contains(token)) {
                return true;
            }
        }
        return false;
    }
}
