package com.suvai.catalog;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * AI food assistant, grounded on the real catalog.
 *
 * <p>Flow: parse intent ({@link AiIntentParser}) → search real dishes via
 * {@link CatalogService#listDishes} with the same filters the dishes API
 * uses → ask Gemini to reply using <em>only</em> those dishes (ids, names,
 * prices) → if no API key is configured or Gemini errors/times out, answer
 * with a deterministic local fallback built from the same dish list.
 * The response always carries the dish cards so the UI never depends on
 * parsing the model's text.
 *
 * <p>Configuration (environment only, never in code or responses):
 * {@code GEMINI_API_KEY}, {@code GEMINI_MODEL} (default
 * {@code gemini-2.0-flash}), {@code GEMINI_TIMEOUT_SECONDS} (default 12).
 * The key is sent as the {@code x-goog-api-key} header and is never logged
 * or returned.
 */
@Service
public class AiChatService {

    private static final Logger log = LoggerFactory.getLogger(AiChatService.class);
    private static final int MAX_DISHES = 8;
    private static final String DEFAULT_MODEL = "gemini-2.0-flash";
    private static final String DEFAULT_BASE_URL =
            "https://generativelanguage.googleapis.com/v1beta";

    public record ChatRequest(
            @NotBlank(message = "message is required")
            @Size(max = 500, message = "message must be at most 500 characters")
            String message,
            @Size(max = 80) String area,
            Boolean vegOnly,
            @Min(1) @Max(100_000) Integer budget) {
    }

    public record IntentView(String meal, Boolean vegOnly, Integer budget, String spice,
                             String area, List<String> keywords, String language,
                             boolean kidsFriendly, boolean diabeticFriendly,
                             boolean fasting, Integer maxCalories, Integer minProtein) {
        static IntentView of(AiIntentParser.Intent i) {
            return new IntentView(i.meal(), i.vegOnly(), i.budget(), i.spice(), i.area(),
                    i.keywords(), i.language(), i.kidsFriendly(), i.diabeticFriendly(),
                    i.fasting(), i.maxCalories(), i.minProtein());
        }
    }

    /** provider is "gemini" or "local-fallback". */
    public record ChatResponse(String reply, String provider,
                               List<CatalogService.DishCardView> dishes,
                               IntentView intent) {
    }

    private final CatalogService catalog;
    private final ObjectMapper mapper;
    private final HttpClient http;
    private final String apiKey;
    private final String model;
    private final String baseUrl;
    private final Duration timeout;

    @Autowired
    public AiChatService(CatalogService catalog, ObjectMapper mapper,
                         @Value("${suvai.ai.gemini.api-key:}") String apiKey,
                         @Value("${suvai.ai.gemini.model:gemini-2.0-flash}") String model,
                         @Value("${suvai.ai.gemini.base-url:"
                                 + "https://generativelanguage.googleapis.com/v1beta}")
                         String baseUrl,
                         @Value("${suvai.ai.gemini.timeout-seconds:12}") long timeoutSeconds) {
        this(catalog, mapper, HttpClient.newBuilder()
                        .connectTimeout(Duration.ofSeconds(Math.max(1, timeoutSeconds)))
                        .build(),
                apiKey, model, baseUrl, Duration.ofSeconds(Math.max(1, timeoutSeconds)));
    }

    AiChatService(CatalogService catalog, ObjectMapper mapper, HttpClient http,
                  String apiKey, String model, String baseUrl, Duration timeout) {
        this.catalog = catalog;
        this.mapper = mapper;
        this.http = http;
        this.apiKey = clean(apiKey);
        this.model = cleanModel(model);
        this.baseUrl = baseUrl == null || baseUrl.isBlank()
                ? DEFAULT_BASE_URL : baseUrl.trim().replaceAll("/+$", "");
        this.timeout = timeout == null ? Duration.ofSeconds(12) : timeout;
    }

    public ChatResponse chat(ChatRequest request) {
        String message = request.message() == null ? "" : request.message().trim();
        AiIntentParser.Intent intent = AiIntentParser.parse(
                message, request.area(), request.vegOnly(), request.budget());
        SearchOutcome outcome = search(intent);
        List<CatalogService.DishCardView> dishes = outcome.dishes();

        String reply = null;
        String provider = "local-fallback";
        if (!apiKey.isBlank()) {
            reply = askGemini(message, intent, dishes, outcome.relaxed());
            if (reply != null && !reply.isBlank()) {
                provider = "gemini";
            } else {
                reply = null;
            }
        }
        if (reply == null) {
            reply = localReply(intent, dishes, outcome.relaxed());
        }
        return new ChatResponse(reply, provider, dishes, IntentView.of(intent));
    }

    private record SearchOutcome(List<CatalogService.DishCardView> dishes, boolean relaxed) {
    }

    /**
     * Grounded search with progressive relaxation: keyword/meal/spice are
     * soft preferences dropped first; veg, dietary flags and budget are
     * hard constraints dropped only as a last resort (flagged as relaxed
     * so the reply can say so honestly).
     */
    private SearchOutcome search(AiIntentParser.Intent intent) {
        CatalogService.DishFilters filters = new CatalogService.DishFilters(
                intent.maxCalories(), intent.minProtein(),
                intent.kidsFriendly() ? Boolean.TRUE : null,
                intent.diabeticFriendly() ? Boolean.TRUE : null,
                intent.spice(),
                intent.fasting() ? Boolean.TRUE : null,
                intent.budget());
        String area = intent.area();

        List<CatalogService.DishCardView> found = catalog.listDishes(
                intent.meal(), intent.vegOnly(), area, intent.search(), MAX_DISHES, filters);
        if (!found.isEmpty()) {
            return new SearchOutcome(rank(found, intent), false);
        }
        // Drop the keyword search, keep everything else.
        found = catalog.listDishes(intent.meal(), intent.vegOnly(), area, null,
                MAX_DISHES, filters);
        if (!found.isEmpty()) {
            return new SearchOutcome(rank(found, intent), true);
        }
        // Drop meal + spice too.
        found = catalog.listDishes(null, intent.vegOnly(), area, null,
                MAX_DISHES, filters.withSpice(null));
        if (!found.isEmpty()) {
            return new SearchOutcome(rank(found, intent), true);
        }
        // Last resort: keep veg/dietary, relax the budget so the user still
        // sees the closest real options (reply must note they are over budget).
        if (intent.budget() != null) {
            found = catalog.listDishes(null, intent.vegOnly(), area, intent.search(),
                    MAX_DISHES, filters.withSpice(null).withMaxPrice(null));
            if (!found.isEmpty()) {
                List<CatalogService.DishCardView> ranked = new ArrayList<>(rank(found, intent));
                ranked.sort(Comparator.comparingInt(CatalogService.DishCardView::price));
                return new SearchOutcome(
                        List.copyOf(ranked.subList(0, Math.min(MAX_DISHES, ranked.size()))),
                        true);
            }
        }
        return new SearchOutcome(List.of(), true);
    }

    /** Keyword-in-name first, then the catalog's bestseller/rating order. */
    private static List<CatalogService.DishCardView> rank(
            List<CatalogService.DishCardView> dishes, AiIntentParser.Intent intent) {
        if (intent.keywords().isEmpty()) {
            return dishes;
        }
        List<CatalogService.DishCardView> ranked = new ArrayList<>(dishes);
        ranked.sort(Comparator.comparingInt(
                (CatalogService.DishCardView d) -> -keywordScore(d, intent.keywords())));
        return List.copyOf(ranked.subList(0, Math.min(MAX_DISHES, ranked.size())));
    }

    private static int keywordScore(CatalogService.DishCardView dish, List<String> keywords) {
        String name = dish.name().toLowerCase(Locale.ROOT);
        int score = 0;
        for (String keyword : keywords) {
            if (name.contains(keyword)) {
                score += keyword.length();
            }
        }
        return score;
    }

    // ------------------------------------------------------------------
    // Gemini
    // ------------------------------------------------------------------

    /** Returns the model reply, or null on any failure (caller falls back). */
    private String askGemini(String message, AiIntentParser.Intent intent,
                             List<CatalogService.DishCardView> dishes, boolean relaxed) {
        try {
            String prompt = buildPrompt(message, intent, dishes, relaxed);
            ObjectNode body = mapper.createObjectNode();
            ArrayNode contents = body.putArray("contents");
            ObjectNode content = contents.addObject();
            content.put("role", "user");
            content.putArray("parts").addObject().put("text", prompt);
            ObjectNode generation = body.putObject("generationConfig");
            generation.put("temperature", 0.4);
            generation.put("maxOutputTokens", 512);

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + "/models/" + model + ":generateContent"))
                    .timeout(timeout)
                    .header("Content-Type", "application/json")
                    .header("x-goog-api-key", apiKey)
                    .POST(HttpRequest.BodyPublishers.ofString(
                            mapper.writeValueAsString(body), StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> response = http.send(
                    request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                // Status only: never log the key or the response body.
                log.warn("Gemini request failed with status {}; using local fallback",
                        response.statusCode());
                return null;
            }
            return extractText(response.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("Gemini request interrupted; using local fallback");
            return null;
        } catch (Exception e) {
            log.warn("Gemini request failed ({}); using local fallback",
                    e.getClass().getSimpleName());
            return null;
        }
    }

    private String extractText(String json) throws Exception {
        JsonNode root = mapper.readTree(json);
        JsonNode parts = root.path("candidates").path(0).path("content").path("parts");
        if (!parts.isArray()) {
            return null;
        }
        StringBuilder text = new StringBuilder();
        for (JsonNode part : parts) {
            String t = part.path("text").asText("");
            if (!t.isBlank()) {
                if (!text.isEmpty()) {
                    text.append('\n');
                }
                text.append(t.trim());
            }
        }
        return text.isEmpty() ? null : text.toString();
    }

    private static String buildPrompt(String message, AiIntentParser.Intent intent,
                                      List<CatalogService.DishCardView> dishes,
                                      boolean relaxed) {
        String language = switch (intent.language()) {
            case "ta" -> "Tamil (Tamil script)";
            case "ta-Latn" -> "Tanglish (Tamil written in English letters), "
                    + "the way the user wrote";
            default -> "English";
        };
        StringBuilder prompt = new StringBuilder();
        prompt.append("You are Suvai, a friendly food assistant for a Chennai "
                + "food-delivery app.\n");
        prompt.append("Reply in ").append(language).append(", in 2-4 short sentences.\n");
        prompt.append("Recommend ONLY dishes from the list below. Never invent a dish, "
                + "restaurant, price or offer. When you mention a dish, give its exact "
                + "name and price in rupees (₹) and its restaurant.\n");
        prompt.append("Nutrition numbers are rough estimates: if you mention calories "
                + "or protein, say \"estimated\". Do not make medical claims; "
                + "\"diabetic friendly\" and \"kids friendly\" are only browsing "
                + "heuristics.\n");
        if (relaxed) {
            prompt.append("Note: no dish matched every preference exactly, so the list "
                    + "is the closest available; say so honestly"
                    + (intent.budget() != null
                            ? ", including if prices are above the user's budget" : "")
                    + ".\n");
        }
        if (dishes.isEmpty()) {
            prompt.append("The list is empty: apologise briefly and suggest the user "
                    + "broaden the budget, area or dish type. Do not name any dish.\n");
        }
        prompt.append("\nUser message: ").append(message).append('\n');
        prompt.append("Parsed preferences: meal=").append(intent.meal())
                .append(", vegOnly=").append(intent.vegOnly())
                .append(", budgetRupees=").append(intent.budget())
                .append(", spice=").append(intent.spice())
                .append(", area=").append(intent.area())
                .append(", kidsFriendly=").append(intent.kidsFriendly())
                .append(", diabeticFriendly=").append(intent.diabeticFriendly())
                .append(", fasting=").append(intent.fasting()).append('\n');
        prompt.append("\nAvailable dishes (id | name | price | restaurant | area | "
                + "veg | spice | est. calories | est. protein g):\n");
        for (CatalogService.DishCardView d : dishes) {
            prompt.append(d.id()).append(" | ").append(d.name())
                    .append(" | ₹").append(d.price())
                    .append(" | ").append(d.restaurantName())
                    .append(" | ").append(d.area())
                    .append(" | ").append(d.veg() ? "veg" : "non-veg")
                    .append(" | ").append(d.spiceLevel() == null ? "-" : d.spiceLevel())
                    .append(" | ").append(d.calories())
                    .append(" | ").append(d.proteinGrams()).append('\n');
        }
        return prompt.toString();
    }

    // ------------------------------------------------------------------
    // Local fallback (no key / Gemini failure): deterministic, grounded.
    // ------------------------------------------------------------------

    private static String localReply(AiIntentParser.Intent intent,
                                     List<CatalogService.DishCardView> dishes,
                                     boolean relaxed) {
        if (dishes.isEmpty()) {
            return switch (intent.language()) {
                case "ta" -> "மன்னிக்கவும், இந்த தேர்வுக்கு பொருத்தமான உணவு கிடைக்கவில்லை. "
                        + "பட்ஜெட் அல்லது பகுதியை மாற்றி முயற்சிக்கவும்.";
                case "ta-Latn" -> "Sorry, indha choice-ku poruthamana dish kedakala. "
                        + "Budget illa area maathi try pannunga.";
                default -> "Sorry, I could not find a dish matching that. "
                        + "Try a higher budget, a different area, or another dish.";
            };
        }
        StringBuilder reply = new StringBuilder();
        reply.append(switch (intent.language()) {
            case "ta" -> relaxed
                    ? "சரியாக பொருந்தவில்லை, ஆனால் இவை மிக அருகில் உள்ளவை: "
                    : "இவை உங்களுக்கு பொருத்தமாக இருக்கும்: ";
            case "ta-Latn" -> relaxed
                    ? "Exact-a match aagala, aana ivai romba close: "
                    : "Idhu ungalukku nalla choice: ";
            default -> relaxed
                    ? "Nothing matched every preference exactly, but these are the closest: "
                    : "Here are some great picks for you: ";
        });
        int shown = Math.min(4, dishes.size());
        for (int i = 0; i < shown; i++) {
            CatalogService.DishCardView d = dishes.get(i);
            if (i > 0) {
                reply.append("; ");
            }
            reply.append(d.name()).append(" (₹").append(d.price())
                    .append(", ").append(d.restaurantName());
            if (d.calories() != null) {
                reply.append(", ~").append(d.calories()).append(" kcal est.");
            }
            reply.append(')');
        }
        reply.append('.');
        if (intent.budget() != null && dishes.stream()
                .anyMatch(d -> d.price() > intent.budget())) {
            reply.append(switch (intent.language()) {
                case "ta" -> " சிலவை உங்கள் பட்ஜெட்டை விட அதிகம்.";
                case "ta-Latn" -> " Sila dishes unga budget-a vida adhigam.";
                default -> " Some are above your budget.";
            });
        }
        return reply.toString();
    }

    /** Trim whitespace and any surrounding quotes a user may have pasted. */
    private static String clean(String value) {
        if (value == null) {
            return "";
        }
        String v = value.trim();
        if (v.length() >= 2
                && ((v.startsWith("\"") && v.endsWith("\""))
                        || (v.startsWith("'") && v.endsWith("'")))) {
            v = v.substring(1, v.length() - 1).trim();
        }
        return v;
    }

    private static String cleanModel(String value) {
        String v = clean(value);
        return v.matches("[A-Za-z0-9._-]+") ? v : DEFAULT_MODEL;
    }
}
