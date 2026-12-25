package com.suvai.catalog;

import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.pagination.PageResponse;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Public catalog browsing APIs (gateway allows catalog GETs and the AI
 *  chat POST without login; everything else needs a JWT). */
@RestController
@RequestMapping("/api/v1/catalog")
public class CatalogController {

    private final CatalogService catalog;
    private final MealContextService mealContext;
    private final AiChatService aiChat;

    public CatalogController(CatalogService catalog, MealContextService mealContext,
                             AiChatService aiChat) {
        this.catalog = catalog;
        this.mealContext = mealContext;
        this.aiChat = aiChat;
    }

    @GetMapping("/areas")
    public ApiResponse<List<CatalogService.AreaView>> areas(
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(catalog.listAreas(), CorrelationIds.sanitizeOrGenerate(cid));
    }

    @GetMapping("/categories")
    public ApiResponse<List<CatalogService.CategoryView>> categories(
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(catalog.listCategories(), CorrelationIds.sanitizeOrGenerate(cid));
    }

    @GetMapping("/restaurants")
    public ApiResponse<PageResponse<CatalogService.RestaurantView>> restaurants(
            @RequestParam(defaultValue = "Thoraipakkam") String area,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "false") boolean vegOnly,
            @RequestParam(required = false) Integer offer,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(
                catalog.listRestaurants(area, search, sort, vegOnly, offer, page, size),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @GetMapping("/restaurants/{id}")
    public ApiResponse<CatalogService.RestaurantView> restaurant(
            @PathVariable Long id,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(catalog.getRestaurant(id), CorrelationIds.sanitizeOrGenerate(cid));
    }

    @GetMapping("/restaurants/{id}/menu")
    public ApiResponse<CatalogService.MenuView> menu(
            @PathVariable Long id,
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "false") boolean vegOnly,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(catalog.getMenu(id, search, vegOnly),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    /**
     * Dish cards across restaurants. Optional nutrition filters use
     * estimated values: {@code maxCalories}, {@code minProtein} (grams),
     * {@code kidsFriendly}, {@code diabeticFriendly}, {@code spice}
     * (MILD/MEDIUM/HOT), {@code fasting=true} (veg, mild, light, no
     * onion/garlic) and {@code maxPrice} (rupees).
     */
    @GetMapping("/dishes")
    public ApiResponse<List<CatalogService.DishCardView>> dishes(
            @RequestParam(required = false) String meal,
            @RequestParam(required = false) Boolean veg,
            @RequestParam(required = false) String area,
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "60") int limit,
            @RequestParam(required = false) Integer maxCalories,
            @RequestParam(required = false) Integer minProtein,
            @RequestParam(required = false) Boolean kidsFriendly,
            @RequestParam(required = false) Boolean diabeticFriendly,
            @RequestParam(required = false) String spice,
            @RequestParam(required = false) Boolean fasting,
            @RequestParam(required = false) Integer maxPrice,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        var filters = new CatalogService.DishFilters(maxCalories, minProtein,
                kidsFriendly, diabeticFriendly, spice, fasting, maxPrice);
        return ApiResponse.ok(catalog.listDishes(meal, veg, area, search, limit, filters),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    /** Current meal / tiffin time / festival banner context (Asia/Kolkata). */
    @GetMapping("/meal-context")
    public ApiResponse<MealContextService.MealContextView> mealContext(
            @RequestParam(defaultValue = "false") boolean fasting,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(mealContext.context(fasting),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    /**
     * AI food assistant grounded on real catalog dishes. Public via the
     * gateway (exact POST path only). Falls back to a local reply when no
     * GEMINI_API_KEY is configured or Gemini is unavailable.
     */
    @PostMapping("/ai/chat")
    public ApiResponse<AiChatService.ChatResponse> aiChat(
            @Valid @RequestBody AiChatService.ChatRequest request,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(aiChat.chat(request), CorrelationIds.sanitizeOrGenerate(cid));
    }

    @GetMapping("/internal/dishes/{id}")
    public ApiResponse<CatalogService.DishInfoView> internalDish(
            @PathVariable Long id,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(catalog.getDishInfo(id), CorrelationIds.sanitizeOrGenerate(cid));
    }
}
