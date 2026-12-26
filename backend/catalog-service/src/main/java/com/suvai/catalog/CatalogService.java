package com.suvai.catalog;

import com.suvai.common.error.ApiException;
import com.suvai.common.pagination.PageResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Catalog reads with a small in-memory TTL cache. This is the local
 * equivalent of the production Redis cache-aside design
 * (docs/kafka-redis-production-design.md): same keys, same TTL idea,
 * no Redis server needed on a laptop.
 */
@Service
public class CatalogService {

    public record AreaView(Long id, String name, String city, int restaurantCount) {
    }

    public record RestaurantView(Long id, String name, String area, String cuisines,
                                 BigDecimal rating, int ratingCount, String deliveryTime,
                                 int deliveryTimeMin, int costForTwo, String offerText,
                                 int offerPercent, boolean pureVeg, boolean openNow,
                                 BigDecimal distanceKm, String imageUrl) {
        static RestaurantView of(Restaurant r) {
            return new RestaurantView(r.getId(), r.getName(), r.getArea().getName(), r.getCuisines(),
                    r.getRating(), r.getRatingCount(),
                    r.getDeliveryTimeMin() + "-" + r.getDeliveryTimeMax() + " mins",
                    r.getDeliveryTimeMin(), r.getCostForTwo(), r.getOfferText(), r.getOfferPercent(),
                    r.isPureVeg(), r.isOpenNow(), r.getDistanceKm(), r.getImageUrl());
        }
    }

    /**
     * Dish on a restaurant menu. {@code calories}/{@code proteinGrams}/
     * {@code carbsGrams} are per-serving ESTIMATES (NutritionEstimator),
     * not measured labels; {@code kidsFriendly}/{@code diabeticFriendly}
     * are browsing heuristics, not medical claims.
     */
    public record DishView(Long id, String category, String name, String description, int price,
                           boolean veg, boolean bestseller, BigDecimal rating, String imageUrl,
                           String mealTags, String spiceLevel,
                           Integer calories, Integer proteinGrams, Integer carbsGrams,
                           boolean kidsFriendly, boolean diabeticFriendly) {
        static DishView of(Dish d) {
            NutritionEstimator.Estimate n = nutritionOf(d);
            return new DishView(d.getId(), d.getCategory(), d.getName(), d.getDescription(),
                    d.getPrice(), d.isVeg(), d.isBestseller(), d.getRating(), d.getImageUrl(),
                    d.getMealTags(), d.getSpiceLevel(),
                    n.calories(), n.proteinGrams(), n.carbsGrams(),
                    n.kidsFriendly(), n.diabeticFriendly());
        }
    }

    /** Dish card for meal-of-day browsing across restaurants. Nutrition fields are estimates; see DishView. */
    public record DishCardView(Long id, String name, String category, String description,
                               int price, boolean veg, boolean bestseller, BigDecimal rating,
                               String imageUrl, String mealTags, String spiceLevel,
                               Long restaurantId, String restaurantName, String area,
                               Integer calories, Integer proteinGrams, Integer carbsGrams,
                               boolean kidsFriendly, boolean diabeticFriendly) {
        static DishCardView of(Dish d) {
            NutritionEstimator.Estimate n = nutritionOf(d);
            return new DishCardView(d.getId(), d.getName(), d.getCategory(), d.getDescription(),
                    d.getPrice(), d.isVeg(), d.isBestseller(), d.getRating(), d.getImageUrl(),
                    d.getMealTags(), d.getSpiceLevel(), d.getRestaurant().getId(),
                    d.getRestaurant().getName(), d.getRestaurant().getArea().getName(),
                    n.calories(), n.proteinGrams(), n.carbsGrams(),
                    n.kidsFriendly(), n.diabeticFriendly());
        }
    }

    /**
     * Stored estimate when the seeder has backfilled the row, otherwise the
     * same deterministic estimator computed on the fly, so API views always
     * carry nutrition values even before/without a backfill run.
     */
    static NutritionEstimator.Estimate nutritionOf(Dish d) {
        if (d.hasNutrition() && d.getProteinGrams() != null && d.getCarbsGrams() != null) {
            return new NutritionEstimator.Estimate(d.getCalories(), d.getProteinGrams(),
                    d.getCarbsGrams(), d.isKidsFriendly(), d.isDiabeticFriendly());
        }
        return NutritionEstimator.estimate(d);
    }

    /**
     * Optional dish filters for {@link #listDishes}. All fields nullable =
     * no filtering. {@code kidsFriendly}/{@code diabeticFriendly} match by
     * equality when set; {@code fasting} only filters when true (veg, MILD,
     * estimated calories &lt;= 450, no onion/garlic in name/description);
     * {@code spice} is MILD/MEDIUM/HOT (unknown value matches nothing);
     * {@code maxPrice} caps the dish price in rupees (AI budget search).
     */
    public record DishFilters(Integer maxCalories, Integer minProtein,
                              Boolean kidsFriendly, Boolean diabeticFriendly,
                              String spice, Boolean fasting, Integer maxPrice) {
        public static final DishFilters NONE =
                new DishFilters(null, null, null, null, null, null, null);

        public DishFilters withSpice(String newSpice) {
            return new DishFilters(maxCalories, minProtein, kidsFriendly,
                    diabeticFriendly, newSpice, fasting, maxPrice);
        }

        public DishFilters withMaxPrice(Integer newMaxPrice) {
            return new DishFilters(maxCalories, minProtein, kidsFriendly,
                    diabeticFriendly, spice, fasting, newMaxPrice);
        }
    }

    public record MenuView(RestaurantView restaurant, List<String> categories, List<DishView> dishes) {
    }

    public record CategoryView(String name, String imageUrl) {
    }

    /** Internal dish lookup for cart-service server-side pricing. */
    public record DishInfoView(Long id, Long restaurantId, String restaurantName, String name,
                               int price, boolean veg, boolean restaurantOpen) {
    }

    /**
     * Internal dish lookup. Always returns the dish (cart needs name and
     * price for honest errors), but {@code restaurantOpen} is true only
     * when the restaurant is open AND active AND the dish is available,
     * so deactivated catalog entries cannot be ordered.
     */
    @Transactional(readOnly = true)
    public DishInfoView getDishInfo(Long dishId) {
        Dish d = dishes.findById(dishId)
                .orElseThrow(() -> ApiException.notFound("Dish", dishId));
        Restaurant r = d.getRestaurant();
        return new DishInfoView(d.getId(), r.getId(), r.getName(),
                d.getName(), d.getPrice(), d.isVeg(),
                r.isOpenNow() && r.isActive() && d.isAvailable());
    }

    /**
     * Drop every cached catalog read. Called by CatalogAdminService
     * after each mutation; when a transaction is active the clear runs
     * after commit so a concurrent read cannot re-cache pre-commit data
     * for another TTL window.
     */
    public void clearCache() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(
                    new TransactionSynchronization() {
                        @Override
                        public void afterCommit() {
                            cache.clear();
                        }
                    });
        } else {
            cache.clear();
        }
    }

    private record CacheEntry<T>(T value, long expiresAtMillis) {
    }

    private final AreaRepository areas;
    private final RestaurantRepository restaurants;
    private final DishRepository dishes;
    private final long cacheTtlMillis;
    private final ConcurrentHashMap<String, CacheEntry<?>> cache = new ConcurrentHashMap<>();

    public CatalogService(AreaRepository areas, RestaurantRepository restaurants,
                          DishRepository dishes,
                          @Value("${suvai.catalog.cache-ttl-seconds:60}") long cacheTtlSeconds) {
        this.areas = areas;
        this.restaurants = restaurants;
        this.dishes = dishes;
        this.cacheTtlMillis = cacheTtlSeconds * 1000;
    }

    @Transactional(readOnly = true)
    public List<AreaView> listAreas() {
        // restaurantCount counts active restaurants only; the area
        // itself stays listed even when all its restaurants are off.
        return cached("areas", () -> areas.findAll().stream()
                .map(a -> new AreaView(a.getId(), a.getName(), a.getCity(),
                        (int) restaurants.findByAreaId(a.getId()).stream()
                                .filter(Restaurant::isActive).count()))
                .toList());
    }

    @Transactional(readOnly = true)
    public PageResponse<RestaurantView> listRestaurants(String area, String search, String sort,
                                                        boolean vegOnly, Integer minOffer,
                                                        Integer page, Integer size) {
        // Blank, "Chennai" or "all" means every restaurant in the city.
        boolean allAreas = area == null || area.isBlank()
                || area.trim().equalsIgnoreCase("Chennai")
                || area.trim().equalsIgnoreCase("all");
        List<Restaurant> inArea = allAreas
                ? cached("restaurants:all", restaurants::findAll)
                : cached("restaurants:" + area.trim().toLowerCase(Locale.ROOT),
                        () -> restaurants.findByAreaNameIgnoreCase(area.trim()));
        List<RestaurantView> filtered = inArea.stream()
                .filter(Restaurant::isActive)
                .filter(r -> !vegOnly || r.isPureVeg())
                .filter(r -> minOffer == null || r.getOfferPercent() >= minOffer)
                .filter(r -> matchesSearch(r, search))
                .sorted(comparator(sort))
                .map(RestaurantView::of)
                .toList();
        int p = PageResponse.clampPage(page);
        int s = PageResponse.clampSize(size);
        int from = Math.min(p * s, filtered.size());
        int to = Math.min(from + s, filtered.size());
        return PageResponse.of(filtered.subList(from, to), p, s, filtered.size());
    }

    @Transactional(readOnly = true)
    public RestaurantView getRestaurant(Long id) {
        // Inactive restaurants are invisible publicly, detail included
        // (this also covers getMenu, which loads through here).
        return restaurants.findById(id)
                .filter(Restaurant::isActive)
                .map(RestaurantView::of)
                .orElseThrow(() -> ApiException.notFound("Restaurant", id));
    }

    @Transactional(readOnly = true)
    public MenuView getMenu(Long restaurantId, String search, boolean vegOnly) {
        RestaurantView restaurant = getRestaurant(restaurantId);
        List<Dish> all = cached("menu:" + restaurantId,
                () -> dishes.findByRestaurantIdOrderByCategoryAscIdAsc(restaurantId));
        List<DishView> filtered = all.stream()
                .filter(Dish::isAvailable)
                .filter(d -> !vegOnly || d.isVeg())
                .filter(d -> SearchText.matches(
                        d.getName() + " " + d.getCategory() + " "
                                + (d.getDescription() == null ? "" : d.getDescription()),
                        search))
                .map(DishView::of)
                .toList();
        List<String> categories = filtered.stream().map(DishView::category).distinct().toList();
        return new MenuView(restaurant, categories, filtered);
    }

    public List<CategoryView> listCategories() {
        return SeedData.CATEGORIES;
    }

    /** Valid meal tags; shared with CatalogAdminService validation. */
    static final java.util.Set<String> MEAL_TAGS = java.util.Set.of(
            "BREAKFAST", "LUNCH", "DINNER", "SNACKS", "DESSERTS", "ALL_DAY");

    /** Valid spice levels; shared with CatalogAdminService validation. */
    static final java.util.Set<String> SPICE_LEVELS = java.util.Set.of(
            "MILD", "MEDIUM", "HOT");

    /** Fasting-friendly ceiling on estimated calories. */
    static final int FASTING_MAX_CALORIES = 450;

    /**
     * Meal-of-day dish cards across restaurants. All filters are optional:
     * {@code meal} matches a dish's meal tags (ALL_DAY dishes match every
     * meal), {@code veg} filters veg/non-veg, {@code area} blank/"Chennai"/
     * "all" means every area, {@code search} matches name/category/
     * description/restaurant. Sorted bestseller first, then rating desc.
     * {@code limit} defaults to 60 and is clamped to 1..200.
     */
    @Transactional(readOnly = true)
    public List<DishCardView> listDishes(String meal, Boolean veg, String area,
                                         String search, Integer limit) {
        return listDishes(meal, veg, area, search, limit, DishFilters.NONE);
    }

    /**
     * {@link #listDishes(String, Boolean, String, String, Integer)} plus
     * nutrition/spice/fasting/budget {@link DishFilters}. Used by the
     * dishes endpoint and by the AI chat grounding search, so both apply
     * exactly the same rules.
     */
    @Transactional(readOnly = true)
    public List<DishCardView> listDishes(String meal, Boolean veg, String area,
                                         String search, Integer limit, DishFilters filters) {
        DishFilters f = filters == null ? DishFilters.NONE : filters;
        String spice = (f.spice() == null || f.spice().isBlank())
                ? null : f.spice().trim().toUpperCase(Locale.ROOT);
        if (spice != null && !SPICE_LEVELS.contains(spice)) {
            return List.of();
        }
        String mealTag = (meal == null || meal.isBlank())
                ? null : meal.trim().toUpperCase(Locale.ROOT);
        if (mealTag != null && !MEAL_TAGS.contains(mealTag)) {
            return List.of();
        }
        boolean allAreas = area == null || area.isBlank()
                || area.trim().equalsIgnoreCase("Chennai")
                || area.trim().equalsIgnoreCase("all");
        // Normalised so voice variants ("chicken biriyani", Tamil
        // transcripts) match menu spelling ("Chicken Biryani").
        String normalized = SearchText.normalize(search);
        final String q = normalized.isEmpty() ? null : normalized;
        final String areaTrim = area == null ? null : area.trim();
        int lim = limit == null ? 60 : Math.max(1, Math.min(200, limit));

        List<DishCardView> all = cached("dish-cards",
                () -> dishes.findAllWithRestaurantAndArea().stream()
                        .filter(Dish::isAvailable)
                        .filter(d -> d.getRestaurant().isActive())
                        .map(DishCardView::of).toList());
        return all.stream()
                .filter(c -> mealTag == null || hasMealTag(c.mealTags(), mealTag))
                .filter(c -> veg == null || c.veg() == veg)
                .filter(c -> allAreas || c.area().equalsIgnoreCase(areaTrim))
                .filter(c -> q == null || SearchText.matches(
                        c.name() + " " + c.category() + " "
                                + (c.description() == null ? "" : c.description())
                                + " " + c.restaurantName(),
                        q))
                .filter(c -> f.maxCalories() == null
                        || (c.calories() != null && c.calories() <= f.maxCalories()))
                .filter(c -> f.minProtein() == null
                        || (c.proteinGrams() != null && c.proteinGrams() >= f.minProtein()))
                .filter(c -> f.kidsFriendly() == null
                        || c.kidsFriendly() == f.kidsFriendly())
                .filter(c -> f.diabeticFriendly() == null
                        || c.diabeticFriendly() == f.diabeticFriendly())
                .filter(c -> spice == null
                        || (c.spiceLevel() != null && c.spiceLevel().equalsIgnoreCase(spice)))
                .filter(c -> f.maxPrice() == null || c.price() <= f.maxPrice())
                .filter(c -> !Boolean.TRUE.equals(f.fasting()) || isFastingFriendly(c))
                .sorted(Comparator.comparing((DishCardView c) -> !c.bestseller())
                        .thenComparing(DishCardView::rating,
                                Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(DishCardView::name, String.CASE_INSENSITIVE_ORDER))
                .limit(lim)
                .toList();
    }

    private static boolean hasMealTag(String mealTags, String mealTag) {
        if (mealTags == null || mealTags.isBlank()) {
            return "ALL_DAY".equals(mealTag);
        }
        for (String tag : mealTags.split(",")) {
            String t = tag.trim().toUpperCase(Locale.ROOT);
            if (t.equals(mealTag) || t.equals("ALL_DAY")) {
                return true;
            }
        }
        return false;
    }

    /**
     * Fasting-friendly heuristic: vegetarian, mild, light (estimated
     * calories &lt;= {@link #FASTING_MAX_CALORIES}) and no onion/garlic
     * mentioned in the name or description. A browsing aid only; fasting
     * rules vary by person/tradition.
     */
    static boolean isFastingFriendly(DishCardView c) {
        if (!c.veg() || c.spiceLevel() == null
                || !c.spiceLevel().equalsIgnoreCase("MILD")
                || c.calories() == null || c.calories() > FASTING_MAX_CALORIES) {
            return false;
        }
        String text = (c.name() + " " + (c.description() == null ? "" : c.description()))
                .toLowerCase(Locale.ROOT);
        return !text.contains("onion") && !text.contains("garlic");
    }

    private static boolean matchesSearch(Restaurant r, String search) {
        // Token match on normalised text; any substantial token is
        // enough so a dish voice search ("chicken biriyani") still
        // surfaces biryani kitchens.
        return SearchText.matchesAnyToken(r.getName() + " " + r.getCuisines(), search);
    }

    private static Comparator<Restaurant> comparator(String sort) {
        if (sort == null) {
            return Comparator.comparing(Restaurant::getRating).reversed();
        }
        return switch (sort.toLowerCase(Locale.ROOT)) {
            case "rating" -> Comparator.comparing(Restaurant::getRating).reversed();
            case "deliverytime", "delivery" ->
                    Comparator.comparingInt(Restaurant::getDeliveryTimeMin);
            case "costlow" -> Comparator.comparingInt(Restaurant::getCostForTwo);
            case "costhigh" -> Comparator.comparingInt(Restaurant::getCostForTwo).reversed();
            case "distance" -> Comparator.comparing(Restaurant::getDistanceKm);
            case "offer" -> Comparator.comparingInt(Restaurant::getOfferPercent).reversed();
            default -> Comparator.comparing(Restaurant::getRating).reversed();
        };
    }

    @SuppressWarnings("unchecked")
    private <T> T cached(String key, java.util.function.Supplier<T> loader) {
        CacheEntry<?> entry = cache.get(key);
        if (entry != null && entry.expiresAtMillis() > System.currentTimeMillis()) {
            return (T) entry.value();
        }
        T value = loader.get();
        cache.put(key, new CacheEntry<>(value, System.currentTimeMillis() + cacheTtlMillis));
        return value;
    }
}
