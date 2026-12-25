package com.suvai.catalog;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;

/**
 * Phase A: nutrition estimates/filters, meal context, AI intent parsing
 * and grounded chat (local fallback + Gemini via a local stub server).
 * No database and no real network calls.
 */
@ExtendWith(MockitoExtension.class)
class CatalogPhaseATest {

    @Mock
    AreaRepository areas;
    @Mock
    RestaurantRepository restaurants;
    @Mock
    DishRepository dishes;

    CatalogService catalog;

    private Restaurant restaurant() {
        return new Restaurant(new Area("Adyar"), "Sri Adyar Tiffin House",
                "South Indian, Tiffin", new BigDecimal("4.5"), 1200,
                25, 35, 400, "40% OFF", 40, false, new BigDecimal("1.2"),
                "/images/dishes/meals.jpg");
    }

    private List<Dish> sampleDishes() {
        Restaurant r = restaurant();
        return List.of(
                new Dish(r, "Idli & Dosa", "Idli Sambar (4 pc)",
                        "Pillow-soft idlis with sambar and coconut chutney", 79,
                        true, true, new BigDecimal("4.8"), "/images/dishes/idli.jpg",
                        "BREAKFAST,DINNER", "MILD"),
                new Dish(r, "Idli & Dosa", "Masala Dosa",
                        "Crisp dosa, spiced potato masala", 119,
                        true, true, new BigDecimal("4.6"), "/images/dishes/dosa.jpg",
                        "BREAKFAST,DINNER", "MEDIUM"),
                new Dish(r, "Biryani", "Chicken Dum Biryani",
                        "Seeraga samba rice, tender chicken", 289,
                        false, true, new BigDecimal("4.7"), "/images/dishes/biryani.jpg",
                        "LUNCH,DINNER", "MEDIUM"),
                new Dish(r, "Snacks", "Sundal",
                        "Tempered chickpea sundal with coconut", 69,
                        true, false, new BigDecimal("4.4"), "/images/dishes/chaat.jpg",
                        "SNACKS", "MILD"),
                new Dish(r, "Tiffin", "Sambar Vada",
                        "Medu vada soaked in sambar with chopped onion", 89,
                        true, false, new BigDecimal("4.3"), "/images/dishes/snacks.jpg",
                        "BREAKFAST,SNACKS", "MILD"),
                new Dish(r, "Desserts", "Gulab Jamun (4 pc)",
                        "Warm khoya dumplings in rose syrup", 99,
                        true, false, new BigDecimal("4.5"), "/images/dishes/sweets.jpg",
                        "DESSERTS", "MILD"));
    }

    @BeforeEach
    void setUp() {
        catalog = new CatalogService(areas, restaurants, dishes, 60);
    }

    // ---------------- Nutrition estimator ----------------

    @Test
    void estimatorIsDeterministicWithSensibleFlags() {
        var idli = NutritionEstimator.estimate(
                "Idli Sambar (4 pc)", "Idli & Dosa", "soft idli", true, "MILD");
        var again = NutritionEstimator.estimate(
                "Idli Sambar (4 pc)", "Idli & Dosa", "soft idli", true, "MILD");
        assertEquals(idli, again);
        assertEquals(180, idli.calories());
        assertTrue(idli.kidsFriendly());
        assertTrue(idli.diabeticFriendly());

        var jamun = NutritionEstimator.estimate(
                "Gulab Jamun (4 pc)", "Desserts", "rose syrup", true, "MILD");
        assertFalse(jamun.diabeticFriendly(), "sweets are never diabetic-friendly");
        assertTrue(jamun.kidsFriendly());

        var chettinad = NutritionEstimator.estimate(
                "Chicken Chettinad", "Curries", "roasted spice masala", false, "HOT");
        assertTrue(chettinad.proteinGrams() >= 30);
        assertFalse(chettinad.kidsFriendly(), "hot dishes are not kids-friendly");

        var coffee = NutritionEstimator.estimate(
                "Filter Coffee", "Filter Coffee", "davara style", true, "MILD");
        assertFalse(coffee.kidsFriendly(), "caffeine is not kids-friendly");

        var biryani = NutritionEstimator.estimate(
                "Chicken Dum Biryani", "Biryani", "dum rice", false, "MEDIUM");
        assertTrue(biryani.calories() > 600);
        assertFalse(biryani.diabeticFriendly());
    }

    // ---------------- Nutrition / fasting filters ----------------

    @Test
    void listDishesNutritionSpiceFastingAndPriceFilters() {
        when(dishes.findAllWithRestaurantAndArea()).thenReturn(sampleDishes());

        // Views always carry estimated nutrition, even without backfill.
        var all = catalog.listDishes(null, null, null, null, 60);
        assertEquals(6, all.size());
        assertTrue(all.stream().allMatch(d -> d.calories() != null
                && d.proteinGrams() != null && d.carbsGrams() != null));

        var light = catalog.listDishes(null, null, null, null, 60,
                new CatalogService.DishFilters(200, null, null, null, null, null, null));
        assertEquals(List.of("Idli Sambar (4 pc)", "Sundal"),
                light.stream().map(CatalogService.DishCardView::name).sorted().toList());

        var highProtein = catalog.listDishes(null, null, null, null, 60,
                new CatalogService.DishFilters(null, 20, null, null, null, null, null));
        assertEquals(List.of("Chicken Dum Biryani"),
                highProtein.stream().map(CatalogService.DishCardView::name).toList());

        var kids = catalog.listDishes(null, null, null, null, 60,
                new CatalogService.DishFilters(null, null, true, null, null, null, null));
        assertTrue(kids.stream().allMatch(CatalogService.DishCardView::kidsFriendly));
        assertTrue(kids.stream().anyMatch(d -> d.name().startsWith("Idli")));
        assertTrue(kids.stream().noneMatch(d -> d.name().equals("Masala Dosa")));

        var diabetic = catalog.listDishes(null, null, null, null, 60,
                new CatalogService.DishFilters(null, null, null, true, null, null, null));
        assertTrue(diabetic.stream()
                .allMatch(CatalogService.DishCardView::diabeticFriendly));
        assertTrue(diabetic.stream().noneMatch(d -> d.name().startsWith("Gulab")));

        var mild = catalog.listDishes(null, null, null, null, 60,
                new CatalogService.DishFilters(null, null, null, null, "mild", null, null));
        assertTrue(mild.stream().allMatch(d -> "MILD".equals(d.spiceLevel())));
        assertTrue(catalog.listDishes(null, null, null, null, 60,
                new CatalogService.DishFilters(null, null, null, null, "EXTRA", null, null))
                .isEmpty(), "unknown spice matches nothing");

        // Fasting: veg + mild + <=450 kcal + no onion/garlic.
        // Sambar Vada (onion in description) and Masala Dosa (medium) are out;
        // Gulab Jamun is mild/veg/light with no onion/garlic, so it stays.
        var fasting = catalog.listDishes(null, null, null, null, 60,
                new CatalogService.DishFilters(null, null, null, null, null, true, null));
        assertEquals(List.of("Gulab Jamun (4 pc)", "Idli Sambar (4 pc)", "Sundal"),
                fasting.stream().map(CatalogService.DishCardView::name).sorted().toList());

        var cheap = catalog.listDishes(null, null, null, null, 60,
                new CatalogService.DishFilters(null, null, null, null, null, null, 80));
        assertTrue(cheap.stream().allMatch(d -> d.price() <= 80));
        assertEquals(2, cheap.size());
    }

    // ---------------- Meal context ----------------

    private MealContextService.MealContextView contextAt(
            int year, int month, int day, int hour, boolean fasting) {
        return new MealContextService().contextAt(
                ZonedDateTime.of(year, month, day, hour, 0, 0, 0,
                        ZoneId.of("Asia/Kolkata")), fasting);
    }

    @Test
    void mealContextMealsTiffinAndFestivals() {
        var christmasMorning = contextAt(2026, 12, 25, 8, false);
        assertEquals("BREAKFAST", christmasMorning.currentMeal());
        assertEquals("BREAKFAST", christmasMorning.recommendedMeal());
        assertTrue(christmasMorning.tiffinTime());
        assertEquals("Asia/Kolkata", christmasMorning.timezone());
        assertNotNull(christmasMorning.festival());
        assertEquals("Christmas", christmasMorning.festival().name());
        assertTrue(christmasMorning.bannerTitle().contains("Christmas"));

        var pongalLunch = contextAt(2027, 1, 15, 13, false);
        assertEquals("LUNCH", pongalLunch.currentMeal());
        assertFalse(pongalLunch.tiffinTime());
        assertEquals("Pongal", pongalLunch.festival().name());
        assertEquals("2027-01-14", pongalLunch.festival().startDate());
        assertEquals("2027-01-17", pongalLunch.festival().endDate());

        var deepavali = contextAt(2026, 11, 8, 17, false);
        assertEquals("SNACKS", deepavali.currentMeal());
        assertTrue(deepavali.tiffinTime(), "evening tiffin time");
        assertEquals("Deepavali", deepavali.festival().name());

        // Deepavali is not guessed for years without a known date.
        assertNull(contextAt(2027, 11, 8, 17, false).festival());

        assertEquals("Tamil New Year", contextAt(2026, 4, 14, 12, false)
                .festival().name());
        assertEquals("New Year", contextAt(2027, 1, 1, 12, false)
                .festival().name());

        var lateNight = contextAt(2026, 12, 26, 23, false);
        assertEquals("DINNER", lateNight.currentMeal());
        assertNull(lateNight.festival());

        var fasting = contextAt(2026, 12, 26, 8, true);
        assertTrue(fasting.fasting());
        assertTrue(fasting.bannerTitle().toLowerCase().contains("fasting"));
        assertTrue(fasting.suggestedTags().contains("NO_ONION_GARLIC"));
        assertTrue(fasting.fastingSuggestions().contains("FASTING"));
    }

    // ---------------- AI intent parser ----------------

    @Test
    void aiParserEnglishTanglishTamilAndOverrides() {
        var intent = AiIntentParser.parse(
                "Spicy chicken biryani under 300 in Adyar for dinner",
                null, null, null);
        assertEquals(300, intent.budget());
        assertEquals(Boolean.FALSE, intent.vegOnly());
        assertEquals("HOT", intent.spice());
        assertEquals("DINNER", intent.meal());
        assertEquals("Adyar", intent.area());
        assertEquals("chicken biryani", intent.search());
        assertEquals("en", intent.language());

        var tanglish = AiIntentParser.parse(
                "enakku kaaram kammiya veg dosa 150 kulla venum", null, null, null);
        assertEquals("ta-Latn", tanglish.language());
        assertEquals("MILD", tanglish.spice());
        assertEquals(Boolean.TRUE, tanglish.vegOnly());
        assertEquals(150, tanglish.budget());
        assertEquals("dosa", tanglish.search());

        var tamil = AiIntentParser.parse("எனக்கு சாப்பாடு வேண்டும்", null, null, null);
        assertEquals("ta", tamil.language());

        // Explicit request fields win over the message.
        var overridden = AiIntentParser.parse(
                "chicken biryani under 300 in Adyar", "Velachery", true, 200);
        assertEquals("Velachery", overridden.area());
        assertEquals(Boolean.TRUE, overridden.vegOnly());
        assertEquals(200, overridden.budget());

        var dietary = AiIntentParser.parse(
                "high protein diabetic friendly fasting food for kids",
                null, null, null);
        assertEquals(20, dietary.minProtein());
        assertTrue(dietary.diabeticFriendly());
        assertTrue(dietary.fasting());
        assertTrue(dietary.kidsFriendly());
        assertEquals(Boolean.TRUE, dietary.vegOnly());
        assertEquals("MILD", dietary.spice());
    }

    // ---------------- AI chat: fallback + Gemini ----------------

    private AiChatService aiChat(String apiKey, String baseUrl) {
        return new AiChatService(catalog, new ObjectMapper(),
                HttpClient.newHttpClient(), apiKey, "gemini-2.0-flash",
                baseUrl, Duration.ofSeconds(5));
    }

    @Test
    void aiChatLocalFallbackIsGroundedInCatalog() {
        when(dishes.findAllWithRestaurantAndArea()).thenReturn(sampleDishes());
        var response = aiChat("", "https://generativelanguage.googleapis.com/v1beta")
                .chat(new AiChatService.ChatRequest(
                        "veg dosa under 150", "Adyar", true, null));
        assertEquals("local-fallback", response.provider());
        assertFalse(response.dishes().isEmpty());
        assertTrue(response.dishes().stream()
                .allMatch(d -> d.veg() && d.price() <= 150));
        assertEquals("Masala Dosa", response.dishes().get(0).name());
        assertTrue(response.reply().contains("Masala Dosa"));
        assertTrue(response.reply().contains("₹119"));
        assertEquals(150, response.intent().budget());
    }

    @Test
    void aiChatUsesGeminiWhenKeyConfigured() throws Exception {
        when(dishes.findAllWithRestaurantAndArea()).thenReturn(sampleDishes());
        AtomicReference<String> seenKey = new AtomicReference<>();
        AtomicReference<String> seenPath = new AtomicReference<>();
        AtomicReference<String> seenBody = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            seenKey.set(exchange.getRequestHeaders().getFirst("x-goog-api-key"));
            seenPath.set(exchange.getRequestURI().getPath());
            seenBody.set(new String(exchange.getRequestBody().readAllBytes(),
                    StandardCharsets.UTF_8));
            byte[] body = ("{\"candidates\":[{\"content\":{\"parts\":"
                    + "[{\"text\":\"Try Masala Dosa (₹119) at Sri Adyar Tiffin House.\"}]}}]}")
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        try {
            String base = "http://127.0.0.1:" + server.getAddress().getPort();
            var response = aiChat("test-key-not-real", base)
                    .chat(new AiChatService.ChatRequest(
                            "veg dosa under 150", "Adyar", true, null));
            assertEquals("gemini", response.provider());
            assertTrue(response.reply().contains("Masala Dosa"));
            assertFalse(response.dishes().isEmpty());
            assertEquals("test-key-not-real", seenKey.get());
            assertEquals("/models/gemini-2.0-flash:generateContent", seenPath.get());
            assertTrue(seenBody.get().contains("Masala Dosa"),
                    "prompt is grounded on real dishes");
            assertFalse(seenBody.get().contains("test-key-not-real"),
                    "key travels in the header only, never the body");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void aiChatFallsBackWhenGeminiErrors() throws Exception {
        when(dishes.findAllWithRestaurantAndArea()).thenReturn(sampleDishes());
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            byte[] body = "{\"error\":{\"message\":\"boom\"}}"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(500, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        try {
            String base = "http://127.0.0.1:" + server.getAddress().getPort();
            var response = aiChat("test-key-not-real", base)
                    .chat(new AiChatService.ChatRequest(
                            "veg dosa under 150", "Adyar", true, null));
            assertEquals("local-fallback", response.provider());
            assertTrue(response.reply().contains("Masala Dosa"));
        } finally {
            server.stop(0);
        }
    }
}
