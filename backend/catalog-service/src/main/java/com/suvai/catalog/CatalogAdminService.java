package com.suvai.catalog;

import com.suvai.common.error.ApiException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Catalog admin (restaurants, dishes, stats), persisted in PostgreSQL.
 *
 * <p>Access: every public method role-checks the gateway-forwarded
 * {@code X-User-Role} header value passed in by the controller. The
 * gateway strips spoofed identity headers and sets this one from the
 * JWT, but the check is repeated here so the service never trusts the
 * route alone: missing role = 401, non-ADMIN role = 403. The
 * package-private {@code *Internal} methods skip that check and exist
 * only so CatalogPartnerService can reuse this logic after enforcing
 * RESTAURANT role and linked-restaurant ownership itself.
 *
 * <p>Write semantics: POST creates with defaults for omitted optional
 * fields; PUT merges (a null/omitted field keeps its current value,
 * provided fields are validated and applied; a blank string clears
 * nullable text such as offerText/description). DELETE is a soft
 * deactivate: restaurants get {@code active=false, openNow=false},
 * dishes get {@code available=false}; rows are never hard-deleted, so
 * order history and the seeder's name checks keep working. Reactivate
 * with PUT {@code active=true} (plus {@code openNow=true} to reopen;
 * reactivating alone leaves the restaurant closed but visible) or
 * {@code available=true} for dishes.
 *
 * <p>Area resolution: {@code areaId} is primary and wins when both are
 * sent. With only an {@code area} name, an existing area is matched
 * case-insensitively or a new one is created (city defaults to
 * Chennai). Every mutation invalidates the public catalog cache.
 */
@Service
public class CatalogAdminService {

    public record AdminRestaurant(Long id, String name, Long areaId, String area,
                                  String cuisines, BigDecimal rating, int ratingCount,
                                  int deliveryTimeMin, int deliveryTimeMax, int costForTwo,
                                  String offerText, int offerPercent, boolean pureVeg,
                                  boolean openNow, boolean active, BigDecimal distanceKm,
                                  String imageUrl, long dishCount) {
    }

    public record AdminDish(Long id, Long restaurantId, String restaurantName, String area,
                            String category, String name, String description, int price,
                            boolean veg, boolean bestseller, BigDecimal rating,
                            String imageUrl, String mealTags, String spiceLevel,
                            boolean available) {
    }

    /**
     * Totals plus chart aggregations, all computed in PostgreSQL.
     * {@code restaurantsByArea} counts every restaurant (incl.
     * inactive) per area, busiest first, areas with none omitted.
     * {@code dishesByMeal} counts available dishes per stored meal-tag
     * token: a BREAKFAST,DINNER dish counts under both, ALL_DAY only
     * under ALL_DAY; all six tags are always present (0 when none) in
     * meal order. {@code vegSplit} counts available dishes and always
     * carries both Veg and Non-veg entries.
     */
    public record AdminStats(long restaurants, long activeRestaurants, long dishes,
                             long availableDishes, long areas,
                             List<AreaRestaurantCount> restaurantsByArea,
                             List<MealDishCount> dishesByMeal,
                             List<VegDishCount> vegSplit) {
    }

    public record AreaRestaurantCount(String area, long restaurants) {
    }

    public record MealDishCount(String meal, long dishes) {
    }

    public record VegDishCount(String label, long dishes) {
    }

    /** Editable restaurant fields; all nullable, see class javadoc. */
    public record RestaurantRequest(Long areaId, String area, String name, String cuisines,
                                    BigDecimal rating, Integer ratingCount,
                                    Integer deliveryTimeMin, Integer deliveryTimeMax,
                                    Integer costForTwo, String offerText, Integer offerPercent,
                                    Boolean pureVeg, Boolean openNow, Boolean active,
                                    BigDecimal distanceKm, String imageUrl) {
    }

    /** Editable dish fields; all nullable, see class javadoc. */
    public record DishRequest(Long restaurantId, String category, String name,
                              String description, Integer price, Boolean veg,
                              Boolean bestseller, BigDecimal rating, String imageUrl,
                              String mealTags, String spiceLevel, Boolean available) {
    }

    private final AreaRepository areas;
    private final RestaurantRepository restaurants;
    private final DishRepository dishes;
    private final CatalogService catalog;

    public CatalogAdminService(AreaRepository areas, RestaurantRepository restaurants,
                               DishRepository dishes, CatalogService catalog) {
        this.areas = areas;
        this.restaurants = restaurants;
        this.dishes = dishes;
        this.catalog = catalog;
    }

    static void requireAdmin(String role) {
        if (role == null || role.isBlank()) {
            throw ApiException.unauthorized("Admin login required");
        }
        if (!"ADMIN".equalsIgnoreCase(role.trim())) {
            throw ApiException.forbidden("Admin access required");
        }
    }

    // ---- Restaurants ---------------------------------------------------

    /**
     * All restaurants including inactive, name order. {@code area}
     * matches an area id when numeric, otherwise an area name
     * (case-insensitive); {@code search} matches name/cuisines/area.
     * {@code dishCount} counts every dish incl. unavailable ones.
     */
    @Transactional(readOnly = true)
    public List<AdminRestaurant> listRestaurants(String role, String search, String area) {
        requireAdmin(role);
        Map<Long, Long> dishCounts = new HashMap<>();
        for (Object[] row : dishes.countGroupedByRestaurantId()) {
            dishCounts.put(((Number) row[0]).longValue(), asLong(row[1]));
        }
        String q = lowerOrNull(search);
        String areaFilter = area == null || area.isBlank() ? null : area.trim();
        Long areaIdFilter = parseLongOrNull(areaFilter);
        return restaurants.findAllWithArea().stream()
                .filter(r -> areaFilter == null
                        || (areaIdFilter != null
                                ? areaIdFilter.equals(r.getArea().getId())
                                : r.getArea().getName().equalsIgnoreCase(areaFilter)))
                .filter(r -> q == null || contains(
                        r.getName() + " " + r.getCuisines() + " " + r.getArea().getName(), q))
                .sorted(Comparator.comparing(Restaurant::getName, String.CASE_INSENSITIVE_ORDER)
                        .thenComparing(Restaurant::getId,
                                Comparator.nullsLast(Comparator.naturalOrder())))
                .map(r -> toAdminRestaurant(r, dishCounts.getOrDefault(r.getId(), 0L)))
                .toList();
    }

    @Transactional
    public AdminRestaurant createRestaurant(String role, RestaurantRequest req) {
        requireAdmin(role);
        return saveRestaurant(null, req);
    }

    @Transactional
    public AdminRestaurant updateRestaurant(String role, Long id, RestaurantRequest req) {
        requireAdmin(role);
        return updateRestaurantInternal(id, req, false);
    }

    /**
     * One restaurant by id, including inactive ones. No role check:
     * callers (admin endpoints above, CatalogPartnerService) enforce
     * access and scope before delegating here.
     */
    @Transactional(readOnly = true)
    AdminRestaurant getRestaurantInternal(Long id) {
        Restaurant r = restaurants.findById(id)
                .orElseThrow(() -> ApiException.notFound("Restaurant", id));
        return toAdminRestaurant(r, dishes.countByRestaurantId(r.getId()));
    }

    /**
     * Restaurant update without a role check (see
     * {@link #getRestaurantInternal}). When
     * {@code preserveRatingAndActive} is set (partner updates), any
     * rating/ratingCount/active in the request is ignored and the
     * stored values are kept, decided against the row loaded in this
     * transaction rather than a client-round-tripped copy.
     */
    @Transactional
    AdminRestaurant updateRestaurantInternal(Long id, RestaurantRequest req,
                                             boolean preserveRatingAndActive) {
        Restaurant existing = restaurants.findById(id)
                .orElseThrow(() -> ApiException.notFound("Restaurant", id));
        RestaurantRequest effective = req;
        if (preserveRatingAndActive && req != null) {
            effective = new RestaurantRequest(req.areaId(), req.area(), req.name(),
                    req.cuisines(), existing.getRating(), existing.getRatingCount(),
                    req.deliveryTimeMin(), req.deliveryTimeMax(), req.costForTwo(),
                    req.offerText(), req.offerPercent(), req.pureVeg(), req.openNow(),
                    existing.isActive(), req.distanceKm(), req.imageUrl());
        }
        return saveRestaurant(existing, effective);
    }

    /** Soft-deactivate: hidden publicly and closed; idempotent. */
    @Transactional
    public AdminRestaurant deactivateRestaurant(String role, Long id) {
        requireAdmin(role);
        Restaurant r = restaurants.findById(id)
                .orElseThrow(() -> ApiException.notFound("Restaurant", id));
        r.setActive(false);
        r.setOpenNow(false);
        Restaurant saved = flushRestaurant(r);
        catalog.clearCache();
        return toAdminRestaurant(saved, dishes.countByRestaurantId(saved.getId()));
    }

    private AdminRestaurant saveRestaurant(Restaurant existing, RestaurantRequest req) {
        if (req == null) {
            throw ApiException.validation("Request body is required",
                    Map.of("body", "Request body is required"));
        }
        // Merge: provided value wins, else current value, else default.
        String name = req.name() != null ? req.name().trim()
                : existing != null ? existing.getName() : null;
        String cuisines = req.cuisines() != null ? req.cuisines().trim()
                : existing != null ? existing.getCuisines() : null;
        BigDecimal rating = req.rating() != null ? req.rating()
                : existing != null ? existing.getRating() : new BigDecimal("0.0");
        int ratingCount = req.ratingCount() != null ? req.ratingCount()
                : existing != null ? existing.getRatingCount() : 0;
        int deliveryMin = req.deliveryTimeMin() != null ? req.deliveryTimeMin()
                : existing != null ? existing.getDeliveryTimeMin() : 30;
        int deliveryMax = req.deliveryTimeMax() != null ? req.deliveryTimeMax()
                : existing != null ? existing.getDeliveryTimeMax() : 40;
        int costForTwo = req.costForTwo() != null ? req.costForTwo()
                : existing != null ? existing.getCostForTwo() : 0;
        String offerText = req.offerText() != null ? blankToNull(req.offerText().trim())
                : existing != null ? existing.getOfferText() : null;
        int offerPercent = req.offerPercent() != null ? req.offerPercent()
                : existing != null ? existing.getOfferPercent() : 0;
        boolean pureVeg = req.pureVeg() != null ? req.pureVeg()
                : existing != null && existing.isPureVeg();
        boolean openNow = req.openNow() != null ? req.openNow()
                : existing == null || existing.isOpenNow();
        boolean active = req.active() != null ? req.active()
                : existing == null || existing.isActive();
        if (!active) {
            openNow = false;
        }
        BigDecimal distanceKm = req.distanceKm() != null ? req.distanceKm()
                : existing != null ? existing.getDistanceKm() : new BigDecimal("1.0");
        String imageUrl = req.imageUrl() != null ? req.imageUrl().trim()
                : existing != null ? existing.getImageUrl() : "";
        boolean areaProvided = req.areaId() != null
                || (req.area() != null && !req.area().isBlank());

        Map<String, String> errors = new LinkedHashMap<>();
        if (name == null || name.isBlank()) {
            errors.put("name", "Name is required");
        } else if (name.length() > 160) {
            errors.put("name", "Name must be at most 160 characters");
        }
        if (cuisines == null || cuisines.isBlank()) {
            errors.put("cuisines", "Cuisines are required");
        } else if (cuisines.length() > 200) {
            errors.put("cuisines", "Cuisines must be at most 200 characters");
        }
        if (existing == null && !areaProvided) {
            errors.put("area", "areaId or area is required");
        }
        if (req.areaId() == null && req.area() != null
                && req.area().trim().length() > 80) {
            errors.put("area", "Area must be at most 80 characters");
        }
        checkRating(errors, rating);
        if (ratingCount < 0) {
            errors.put("ratingCount", "Rating count must be 0 or more");
        }
        if (deliveryMin <= 0) {
            errors.put("deliveryTimeMin", "Delivery time min must be positive");
        }
        if (deliveryMax <= 0) {
            errors.put("deliveryTimeMax", "Delivery time max must be positive");
        } else if (deliveryMin > 0 && deliveryMin > deliveryMax) {
            errors.put("deliveryTimeMax",
                    "Delivery time max must be at least delivery time min");
        }
        if (costForTwo < 0) {
            errors.put("costForTwo", "Cost for two must be 0 or more");
        }
        if (offerText != null && offerText.length() > 120) {
            errors.put("offerText", "Offer text must be at most 120 characters");
        }
        if (offerPercent < 0 || offerPercent > 100) {
            errors.put("offerPercent", "Offer percent must be between 0 and 100");
        }
        if (distanceKm.signum() < 0 || distanceKm.compareTo(new BigDecimal("999.9")) > 0) {
            errors.put("distanceKm", "Distance must be between 0 and 999.9 km");
        }
        if (imageUrl.length() > 500) {
            errors.put("imageUrl", "Image URL must be at most 500 characters");
        }
        throwIfErrors(errors);

        Area area = areaProvided ? resolveArea(req)
                : existing.getArea();
        // Honest conflict for the (area, name) unique rule, checked
        // case-insensitively; the DB constraint is the backstop below.
        restaurants.findByAreaIdAndNameIgnoreCase(area.getId(), name)
                .filter(other -> existing == null
                        || !other.getId().equals(existing.getId()))
                .ifPresent(other -> {
                    throw ApiException.conflict("A restaurant named '" + name
                            + "' already exists in " + area.getName());
                });

        BigDecimal ratingScaled = rating.setScale(1, RoundingMode.HALF_UP);
        BigDecimal distanceScaled = distanceKm.setScale(1, RoundingMode.HALF_UP);
        Restaurant r = existing;
        if (r == null) {
            r = new Restaurant(area, name, cuisines, ratingScaled, ratingCount,
                    deliveryMin, deliveryMax, costForTwo, offerText, offerPercent,
                    pureVeg, distanceScaled, imageUrl);
        } else {
            r.setArea(area);
            r.setName(name);
            r.setCuisines(cuisines);
            r.setRating(ratingScaled);
            r.setRatingCount(ratingCount);
            r.setDeliveryTimeMin(deliveryMin);
            r.setDeliveryTimeMax(deliveryMax);
            r.setCostForTwo(costForTwo);
            r.setOfferText(offerText);
            r.setOfferPercent(offerPercent);
            r.setPureVeg(pureVeg);
            r.setDistanceKm(distanceScaled);
            r.setImageUrl(imageUrl);
        }
        r.setOpenNow(openNow);
        r.setActive(active);
        Restaurant saved = flushRestaurant(r);
        catalog.clearCache();
        return toAdminRestaurant(saved, dishes.countByRestaurantId(saved.getId()));
    }

    /** areaId wins; an area name is matched or created. */
    private Area resolveArea(RestaurantRequest req) {
        if (req.areaId() != null) {
            return areas.findById(req.areaId())
                    .orElseThrow(() -> ApiException.notFound("Area", req.areaId()));
        }
        String areaName = req.area().trim();
        return areas.findByNameIgnoreCase(areaName).orElseGet(() -> {
            try {
                return areas.saveAndFlush(new Area(areaName));
            } catch (DataIntegrityViolationException e) {
                throw ApiException.conflict(
                        "An area named '" + areaName + "' already exists");
            }
        });
    }

    private Restaurant flushRestaurant(Restaurant r) {
        try {
            return restaurants.saveAndFlush(r);
        } catch (DataIntegrityViolationException e) {
            throw ApiException.conflict("A restaurant named '" + r.getName()
                    + "' already exists in " + r.getArea().getName());
        }
    }

    // ---- Dishes --------------------------------------------------------

    /**
     * All dishes including unavailable ones and dishes of inactive
     * restaurants. {@code category} matches exactly (case-insensitive);
     * {@code search} matches name/category/description/restaurant.
     */
    @Transactional(readOnly = true)
    public List<AdminDish> listDishes(String role, String search, Long restaurantId,
                                      String category) {
        requireAdmin(role);
        return listDishesInternal(search, restaurantId, category);
    }

    /** Dish list without a role check; callers enforce access and scope. */
    @Transactional(readOnly = true)
    List<AdminDish> listDishesInternal(String search, Long restaurantId,
                                       String category) {
        String q = lowerOrNull(search);
        String categoryFilter = category == null || category.isBlank()
                ? null : category.trim();
        return dishes.findAllWithRestaurantAndArea().stream()
                .filter(d -> restaurantId == null
                        || restaurantId.equals(d.getRestaurant().getId()))
                .filter(d -> categoryFilter == null
                        || d.getCategory().equalsIgnoreCase(categoryFilter))
                .filter(d -> q == null || contains(d.getName() + " " + d.getCategory()
                        + " " + (d.getDescription() == null ? "" : d.getDescription())
                        + " " + d.getRestaurant().getName(), q))
                .sorted(Comparator
                        .comparing((Dish d) -> d.getRestaurant().getName(),
                                String.CASE_INSENSITIVE_ORDER)
                        .thenComparing(Dish::getCategory, String.CASE_INSENSITIVE_ORDER)
                        .thenComparing(Dish::getId,
                                Comparator.nullsLast(Comparator.naturalOrder())))
                .map(CatalogAdminService::toAdminDish)
                .toList();
    }

    @Transactional
    public AdminDish createDish(String role, DishRequest req) {
        requireAdmin(role);
        return createDishInternal(req);
    }

    /** Dish create without a role check; callers enforce access and scope. */
    @Transactional
    AdminDish createDishInternal(DishRequest req) {
        return saveDish(null, req);
    }

    @Transactional
    public AdminDish updateDish(String role, Long id, DishRequest req) {
        requireAdmin(role);
        return updateDishInternal(id, req, null);
    }

    /**
     * Dish update without a role check. When {@code ownedRestaurantId}
     * is non-null (partner updates), the stored dish must belong to
     * that restaurant or the update is rejected with 403 before any
     * field is applied; null means the admin any-restaurant path.
     */
    @Transactional
    AdminDish updateDishInternal(Long id, DishRequest req, Long ownedRestaurantId) {
        Dish existing = dishes.findById(id)
                .orElseThrow(() -> ApiException.notFound("Dish", id));
        requireOwned(existing, ownedRestaurantId);
        return saveDish(existing, req);
    }

    /** Soft-deactivate: hidden publicly and closed for ordering; idempotent. */
    @Transactional
    public AdminDish deactivateDish(String role, Long id) {
        requireAdmin(role);
        return deactivateDishInternal(id, null);
    }

    /** Soft-deactivate without a role check; ownership as in updateDishInternal. */
    @Transactional
    AdminDish deactivateDishInternal(Long id, Long ownedRestaurantId) {
        Dish d = dishes.findById(id)
                .orElseThrow(() -> ApiException.notFound("Dish", id));
        requireOwned(d, ownedRestaurantId);
        d.setAvailable(false);
        Dish saved = dishes.saveAndFlush(d);
        catalog.clearCache();
        return toAdminDish(saved);
    }

    private static void requireOwned(Dish dish, Long ownedRestaurantId) {
        if (ownedRestaurantId != null
                && !ownedRestaurantId.equals(dish.getRestaurant().getId())) {
            throw ApiException.forbidden(
                    "This dish does not belong to your restaurant");
        }
    }

    private AdminDish saveDish(Dish existing, DishRequest req) {
        if (req == null) {
            throw ApiException.validation("Request body is required",
                    Map.of("body", "Request body is required"));
        }
        String category = req.category() != null ? req.category().trim()
                : existing != null ? existing.getCategory() : null;
        String name = req.name() != null ? req.name().trim()
                : existing != null ? existing.getName() : null;
        String description = req.description() != null
                ? blankToNull(req.description().trim())
                : existing != null ? existing.getDescription() : null;
        Integer price = req.price() != null ? req.price()
                : existing != null ? existing.getPrice() : null;
        boolean veg = req.veg() != null ? req.veg()
                : existing == null || existing.isVeg();
        boolean bestseller = req.bestseller() != null ? req.bestseller()
                : existing != null && existing.isBestseller();
        BigDecimal rating = req.rating() != null ? req.rating()
                : existing != null ? existing.getRating() : null;
        String imageUrl = req.imageUrl() != null
                ? blankToNull(req.imageUrl().trim())
                : existing != null ? existing.getImageUrl() : null;
        boolean available = req.available() != null ? req.available()
                : existing == null || existing.isAvailable();

        Map<String, String> errors = new LinkedHashMap<>();
        if (existing == null && req.restaurantId() == null) {
            errors.put("restaurantId", "Restaurant is required");
        }
        if (category == null || category.isBlank()) {
            errors.put("category", "Category is required");
        } else if (category.length() > 80) {
            errors.put("category", "Category must be at most 80 characters");
        }
        if (name == null || name.isBlank()) {
            errors.put("name", "Name is required");
        } else if (name.length() > 160) {
            errors.put("name", "Name must be at most 160 characters");
        }
        if (description != null && description.length() > 400) {
            errors.put("description", "Description must be at most 400 characters");
        }
        if (price == null) {
            errors.put("price", "Price is required");
        } else if (price <= 0) {
            errors.put("price", "Price must be more than 0");
        }
        if (rating != null) {
            checkRating(errors, rating);
        }
        if (imageUrl != null && imageUrl.length() > 500) {
            errors.put("imageUrl", "Image URL must be at most 500 characters");
        }
        String mealTags = req.mealTags() != null
                ? normalizeMealTags(req.mealTags(), errors)
                : existing != null ? existing.getMealTags() : "ALL_DAY";
        String spiceLevel = req.spiceLevel() != null
                ? normalizeSpiceLevel(req.spiceLevel(), errors)
                : existing != null ? existing.getSpiceLevel() : null;
        throwIfErrors(errors);

        Restaurant restaurant = req.restaurantId() != null
                ? restaurants.findById(req.restaurantId()).orElseThrow(
                        () -> ApiException.notFound("Restaurant", req.restaurantId()))
                : existing.getRestaurant();
        BigDecimal ratingScaled = rating == null ? null
                : rating.setScale(1, RoundingMode.HALF_UP);

        Dish d = existing;
        if (d == null) {
            d = new Dish(restaurant, category, name, description, price, veg,
                    bestseller, ratingScaled, imageUrl, mealTags, spiceLevel);
        } else {
            d.setRestaurant(restaurant);
            d.setCategory(category);
            d.setName(name);
            d.setDescription(description);
            d.setPrice(price);
            d.setVeg(veg);
            d.setBestseller(bestseller);
            d.setRating(ratingScaled);
            d.setImageUrl(imageUrl);
            d.setMealTags(mealTags);
            d.setSpiceLevel(spiceLevel);
        }
        d.setAvailable(available);
        // Keep the stored nutrition estimate in step with the edited
        // fields (same deterministic estimator the seeder/API fallback
        // use; estimates only, never medical claims).
        d.applyNutrition(NutritionEstimator.estimate(d));
        Dish saved = dishes.saveAndFlush(d);
        catalog.clearCache();
        return toAdminDish(saved);
    }

    // ---- Stats ---------------------------------------------------------

    /** Canonical meal order for the dishesByMeal chart series. */
    private static final List<String> MEAL_ORDER = List.of(
            "BREAKFAST", "LUNCH", "DINNER", "SNACKS", "DESSERTS", "ALL_DAY");

    @Transactional(readOnly = true)
    public AdminStats stats(String role) {
        requireAdmin(role);

        List<AreaRestaurantCount> byArea = restaurants.countGroupedByAreaName().stream()
                .map(row -> new AreaRestaurantCount((String) row[0], asLong(row[1])))
                .toList();

        Map<String, Long> mealCounts = new HashMap<>();
        for (Object[] row : dishes.countAvailableGroupedByMealTag()) {
            mealCounts.put((String) row[0], asLong(row[1]));
        }
        List<MealDishCount> byMeal = MEAL_ORDER.stream()
                .map(meal -> new MealDishCount(meal, mealCounts.getOrDefault(meal, 0L)))
                .toList();

        long veg = 0;
        long nonVeg = 0;
        for (Object[] row : dishes.countAvailableGroupedByVeg()) {
            if (Boolean.TRUE.equals(row[0])) {
                veg = asLong(row[1]);
            } else {
                nonVeg = asLong(row[1]);
            }
        }
        List<VegDishCount> vegSplit = List.of(
                new VegDishCount("Veg", veg),
                new VegDishCount("Non-veg", nonVeg));

        return new AdminStats(restaurants.count(), restaurants.countByActiveTrue(),
                dishes.count(), dishes.countByAvailableTrue(), areas.count(),
                byArea, byMeal, vegSplit);
    }

    /** JPQL counts arrive as Long, native-query counts may not. */
    private static long asLong(Object value) {
        return value instanceof Number number ? number.longValue() : 0L;
    }

    // ---- Helpers -------------------------------------------------------

    private static AdminRestaurant toAdminRestaurant(Restaurant r, long dishCount) {
        return new AdminRestaurant(r.getId(), r.getName(), r.getArea().getId(),
                r.getArea().getName(), r.getCuisines(), r.getRating(), r.getRatingCount(),
                r.getDeliveryTimeMin(), r.getDeliveryTimeMax(), r.getCostForTwo(),
                r.getOfferText(), r.getOfferPercent(), r.isPureVeg(), r.isOpenNow(),
                r.isActive(), r.getDistanceKm(), r.getImageUrl(), dishCount);
    }

    private static AdminDish toAdminDish(Dish d) {
        Restaurant r = d.getRestaurant();
        return new AdminDish(d.getId(), r.getId(), r.getName(), r.getArea().getName(),
                d.getCategory(), d.getName(), d.getDescription(), d.getPrice(), d.isVeg(),
                d.isBestseller(), d.getRating(), d.getImageUrl(), d.getMealTags(),
                d.getSpiceLevel(), d.isAvailable());
    }

    private static void checkRating(Map<String, String> errors, BigDecimal rating) {
        if (rating.compareTo(BigDecimal.ZERO) < 0
                || rating.compareTo(new BigDecimal("5")) > 0) {
            errors.put("rating", "Rating must be between 0 and 5");
        }
    }

    /**
     * Uppercase, de-duplicate and validate against the meal-tag set.
     * Blank means ALL_DAY (the entity default). Returns null and
     * records a field error when any tag is unknown.
     */
    private static String normalizeMealTags(String raw, Map<String, String> errors) {
        if (raw.isBlank()) {
            return "ALL_DAY";
        }
        LinkedHashSet<String> tags = new LinkedHashSet<>();
        for (String part : raw.split(",")) {
            String tag = part.trim().toUpperCase(Locale.ROOT);
            if (tag.isEmpty()) {
                continue;
            }
            if (!CatalogService.MEAL_TAGS.contains(tag)) {
                errors.put("mealTags", "Meal tags must be chosen from "
                        + "BREAKFAST, LUNCH, DINNER, SNACKS, DESSERTS, ALL_DAY");
                return null;
            }
            tags.add(tag);
        }
        return tags.isEmpty() ? "ALL_DAY" : String.join(",", tags);
    }

    /** Blank clears to null; otherwise MILD/MEDIUM/HOT (any case). */
    private static String normalizeSpiceLevel(String raw, Map<String, String> errors) {
        if (raw.isBlank()) {
            return null;
        }
        String spice = raw.trim().toUpperCase(Locale.ROOT);
        if (!CatalogService.SPICE_LEVELS.contains(spice)) {
            errors.put("spiceLevel", "Spice level must be MILD, MEDIUM or HOT");
            return null;
        }
        return spice;
    }

    private static void throwIfErrors(Map<String, String> errors) {
        if (!errors.isEmpty()) {
            throw ApiException.validation("Please fix the highlighted fields", errors);
        }
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    private static String lowerOrNull(String value) {
        return value == null || value.isBlank()
                ? null : value.trim().toLowerCase(Locale.ROOT);
    }

    private static boolean contains(String haystack, String lowerNeedle) {
        return haystack.toLowerCase(Locale.ROOT).contains(lowerNeedle);
    }

    private static Long parseLongOrNull(String value) {
        if (value == null) {
            return null;
        }
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
