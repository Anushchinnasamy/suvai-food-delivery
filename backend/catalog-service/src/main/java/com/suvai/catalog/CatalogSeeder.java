package com.suvai.catalog;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;

/**
 * Catalog seeding, safe to run on every startup:
 * <ol>
 *   <li>Original seed (6 areas x 8 restaurants) only when the catalog is empty.</li>
 *   <li>South Indian expansion <em>always</em>, idempotently: ensures all 20
 *       Chennai areas, two South Indian restaurants (pure-veg tiffin/meals +
 *       non-veg Chettinad/biryani) in each of the 14 newer areas, missing
 *       South Indian dishes on every restaurant (matched by restaurant + dish
 *       name), and meal-tag/spice/image/nutrition-estimate backfill for
 *       pre-existing dishes (nutrition values are rough deterministic
 *       estimates from NutritionEstimator, not measured labels or medical
 *       claims; rows that already carry estimates are left untouched).
 *       An already-seeded database therefore upgrades in place on restart —
 *       no manual reset — and re-running inserts nothing twice.</li>
 * </ol>
 */
@Component
public class CatalogSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(CatalogSeeder.class);
    private static final String[] OFFERS = {
            "50% OFF up to ₹100", "40% OFF up to ₹80", "30% OFF up to ₹75",
            "Flat ₹125 OFF above ₹399", "20% OFF up to ₹50", null};
    private static final int[] OFFER_PERCENTS = {50, 40, 30, 25, 20, 0};

    /** Template names flagged bestseller wherever they are inserted. */
    private static final Set<String> BESTSELLERS = Set.of(
            "Idli Sambar (4 pc)", "Masala Dosa", "Ghee Roast Dosa", "Ven Pongal",
            "Filter Coffee", "South Indian Meals", "Chicken Dum Biryani",
            "Mutton Biryani", "Veg Biryani", "Chicken Kothu Parotta",
            "Chicken Chettinad", "Chicken 65", "Fish Fry", "Jigarthanda");

    /** Pre-existing dish names that mean the same as a South Indian template. */
    private static final Map<String, String> NAME_ALIASES = Map.of(
            "pepper chicken dry", "pepper chicken fry",
            "chilli chicken dry", "chilli chicken",
            "chicken curry", "chicken chettinad");

    /** Meal tags inferred from category for pre-existing non-template dishes. */
    private static final Map<String, String> CATEGORY_MEALS = Map.ofEntries(
            Map.entry("biryani", "LUNCH,DINNER"),
            Map.entry("dosa", "BREAKFAST,DINNER"),
            Map.entry("idli & dosa", "BREAKFAST,DINNER"),
            Map.entry("idli & vada", "BREAKFAST,SNACKS"),
            Map.entry("tiffin", "BREAKFAST"),
            Map.entry("meals", "LUNCH"),
            Map.entry("parotta", "DINNER"),
            Map.entry("curries", "LUNCH,DINNER"),
            Map.entry("filter coffee", "BREAKFAST,SNACKS"),
            Map.entry("starters", "SNACKS,LUNCH,DINNER"),
            Map.entry("kebabs", "LUNCH,DINNER"),
            Map.entry("tandoor", "LUNCH,DINNER"),
            Map.entry("breads", "LUNCH,DINNER"),
            Map.entry("snacks", "SNACKS"),
            Map.entry("desserts", "DESSERTS"),
            Map.entry("cakes", "DESSERTS"),
            Map.entry("pastries", "DESSERTS"),
            Map.entry("ice cream", "DESSERTS"),
            Map.entry("indian sweets", "DESSERTS"),
            Map.entry("beverages", "SNACKS"),
            Map.entry("shakes", "SNACKS"),
            Map.entry("pizza", "LUNCH,DINNER"),
            Map.entry("pasta", "LUNCH,DINNER"),
            Map.entry("sides", "SNACKS,LUNCH,DINNER"),
            Map.entry("burgers", "LUNCH,DINNER"),
            Map.entry("wraps", "SNACKS,DINNER"),
            Map.entry("rolls", "SNACKS,DINNER"),
            Map.entry("shawarma", "SNACKS,DINNER"),
            Map.entry("plates", "LUNCH,DINNER"),
            Map.entry("noodles", "LUNCH,DINNER"),
            Map.entry("rice", "LUNCH,DINNER"),
            Map.entry("main course", "LUNCH,DINNER"),
            Map.entry("momos", "SNACKS,DINNER"),
            Map.entry("soups", "LUNCH,DINNER"));

    private final AreaRepository areas;
    private final RestaurantRepository restaurants;
    private final DishRepository dishes;
    private final boolean seedEnabled;

    public CatalogSeeder(AreaRepository areas, RestaurantRepository restaurants,
                         DishRepository dishes,
                         @Value("${suvai.catalog.seed-enabled:true}") boolean seedEnabled) {
        this.areas = areas;
        this.restaurants = restaurants;
        this.dishes = dishes;
        this.seedEnabled = seedEnabled;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (!seedEnabled) {
            return;
        }
        List<Area> allAreas = new ArrayList<>(areas.findAll());
        List<Restaurant> allRestaurants = new ArrayList<>(restaurants.findAll());
        List<Dish> allDishes = new ArrayList<>(dishes.findAll());
        if (allAreas.isEmpty()) {
            seedOriginal(allAreas, allRestaurants, allDishes);
        }
        expandSouthIndian(allAreas, allRestaurants, allDishes);
    }

    /** Original 6-area seed, only on a fresh (empty) catalog. */
    private void seedOriginal(List<Area> allAreas, List<Restaurant> allRestaurants,
                              List<Dish> allDishes) {
        Random random = new Random(42);
        int restaurantCount = 0;
        int dishCount = 0;
        for (int a = 0; a < SeedData.AREAS.size(); a++) {
            Area area = areas.save(new Area(SeedData.AREAS.get(a)));
            allAreas.add(area);
            for (int t = 0; t < SeedData.TYPES.length; t++) {
                SeedData.Type type = SeedData.TYPES[t];
                int offerIdx = (a + t) % OFFERS.length;
                Restaurant restaurant = restaurants.save(new Restaurant(
                        area,
                        SeedData.BRANDS[a][t],
                        type.cuisines(),
                        BigDecimal.valueOf(3.9 + random.nextInt(10) / 10.0),
                        500 + random.nextInt(4500),
                        20 + random.nextInt(15),
                        35 + random.nextInt(15),
                        type.costForTwo(),
                        OFFERS[offerIdx],
                        OFFER_PERCENTS[offerIdx],
                        type.pureVeg(),
                        BigDecimal.valueOf(0.8 + random.nextInt(35) / 10.0),
                        type.image()));
                allRestaurants.add(restaurant);
                restaurantCount++;
                var menu = SeedData.MENUS.get(t);
                for (int i = 0; i < menu.size(); i++) {
                    SeedData.DishTemplate dish = menu.get(i);
                    allDishes.add(dishes.save(new Dish(restaurant, dish.category(), dish.name(),
                            dish.description(), dish.price(), dish.veg(), i < 3,
                            BigDecimal.valueOf(4.0 + random.nextInt(10) / 10.0), type.image())));
                    dishCount++;
                }
            }
        }
        log.info("Seeded catalog: {} areas, {} restaurants, {} dishes",
                SeedData.AREAS.size(), restaurantCount, dishCount);
    }

    /** Idempotent South Indian expansion; see class javadoc. */
    private void expandSouthIndian(List<Area> allAreas, List<Restaurant> allRestaurants,
                                   List<Dish> allDishes) {
        // 1. Ensure all 20 areas.
        Map<String, Area> areaByName = new HashMap<>();
        allAreas.forEach(a -> areaByName.put(a.getName().toLowerCase(Locale.ROOT), a));
        int areasCreated = 0;
        for (String name : SouthIndianData.AREAS) {
            if (!areaByName.containsKey(name.toLowerCase(Locale.ROOT))) {
                Area area = areas.save(new Area(name));
                allAreas.add(area);
                areaByName.put(name.toLowerCase(Locale.ROOT), area);
                areasCreated++;
            }
        }

        // 2. Two South Indian restaurants in each of the 14 newer areas.
        Set<String> originalAreas = new HashSet<>();
        SeedData.AREAS.forEach(a -> originalAreas.add(a.toLowerCase(Locale.ROOT)));
        Set<String> restaurantKeys = new HashSet<>();
        allRestaurants.forEach(r -> restaurantKeys.add(restaurantKey(r)));
        int restaurantsCreated = 0;
        for (int i = 0; i < SouthIndianData.AREAS.size(); i++) {
            String areaName = SouthIndianData.AREAS.get(i);
            if (originalAreas.contains(areaName.toLowerCase(Locale.ROOT))) {
                continue;
            }
            Area area = areaByName.get(areaName.toLowerCase(Locale.ROOT));
            restaurantsCreated += ensureRestaurant(allRestaurants, restaurantKeys, area,
                    "Sri " + areaName + " Tiffin House",
                    "South Indian, Tiffin, Meals, Filter Coffee", true, 300,
                    "/images/dishes/meals.jpg", i);
            restaurantsCreated += ensureRestaurant(allRestaurants, restaurantKeys, area,
                    areaName + " Chettinad Biryani House",
                    "Chettinad, Biryani, South Indian, Parotta", false, 650,
                    "/images/dishes/biryani-handi.jpg", i + 2);
        }

        // 3. Backfill meal tags / spice / image on pre-existing dishes and
        //    index existing dish names per restaurant.
        Map<String, SouthIndianData.DishTemplate> templateByName = new HashMap<>();
        SouthIndianData.DISHES.forEach(t -> templateByName.put(normalize(t.name()), t));
        Map<Restaurant, Set<String>> existingNames = new HashMap<>();
        int backfilled = 0;
        int nutritionBackfilled = 0;
        for (Dish dish : allDishes) {
            String normalized = normalize(dish.getName());
            Set<String> names = existingNames.computeIfAbsent(
                    dish.getRestaurant(), r -> new HashSet<>());
            names.add(normalized);
            SouthIndianData.DishTemplate template = templateFor(normalized, templateByName);
            if (template != null) {
                names.add(normalize(template.name()));
            }
            String tags = dish.getMealTags();
            boolean alreadyClassified = tags != null && !tags.isBlank()
                    && !"ALL_DAY".equalsIgnoreCase(tags.trim());
            if (!alreadyClassified) {
                if (template != null) {
                    dish.setMealTags(template.mealTags());
                    dish.setSpiceLevel(template.spiceLevel());
                    dish.setImageUrl(template.imageKey());
                    backfilled++;
                } else {
                    String heuristic = CATEGORY_MEALS.get(
                            dish.getCategory().trim().toLowerCase(Locale.ROOT));
                    if (heuristic != null) {
                        dish.setMealTags(heuristic);
                        if (dish.getSpiceLevel() == null) {
                            dish.setSpiceLevel(inferSpice(dish));
                        }
                        if (dish.getImageUrl() == null || dish.getImageUrl().isBlank()) {
                            dish.setImageUrl("/images/dishes/meals.jpg");
                        }
                        backfilled++;
                    }
                }
            }
            // Nutrition estimate backfill (after spice classification, which
            // the kids-friendly heuristic depends on). Deterministic estimate
            // only; never overwrite values already stored on the row.
            if (!dish.hasNutrition()) {
                dish.applyNutrition(NutritionEstimator.estimate(dish));
                nutritionBackfilled++;
            }
        }

        // 4. Insert missing South Indian dishes on every restaurant.
        List<Dish> toInsert = new ArrayList<>();
        for (Restaurant restaurant : allRestaurants) {
            String cuisines = restaurant.getCuisines().toLowerCase(Locale.ROOT);
            boolean fullMenu = cuisines.contains("south indian")
                    || cuisines.contains("biryani")
                    || cuisines.contains("chettinad");
            Set<String> have = existingNames.getOrDefault(restaurant, Set.of());
            for (SouthIndianData.DishTemplate template : SouthIndianData.DISHES) {
                if (restaurant.isPureVeg() && !template.veg()) {
                    continue;
                }
                if (!fullMenu && !isSubsetDish(template)) {
                    continue;
                }
                if (have.contains(normalize(template.name()))) {
                    continue;
                }
                int hash = (restaurant.getName() + "|" + template.name()).hashCode()
                        & 0x7fffffff;
                Dish dish = new Dish(restaurant, template.category(), template.name(),
                        template.description(), template.price(), template.veg(),
                        BESTSELLERS.contains(template.name()),
                        BigDecimal.valueOf(4.0 + (hash % 10) / 10.0),
                        template.imageKey(), template.mealTags(), template.spiceLevel());
                dish.applyNutrition(NutritionEstimator.estimate(dish));
                toInsert.add(dish);
            }
        }
        if (!toInsert.isEmpty()) {
            dishes.saveAll(toInsert);
        }
        log.info("South Indian expansion: {} areas ({} created), {} restaurants "
                        + "({} created), {} dishes inserted, {} dishes backfilled, "
                        + "{} nutrition estimates backfilled, {} dishes total",
                allAreas.size(), areasCreated, allRestaurants.size(), restaurantsCreated,
                toInsert.size(), backfilled, nutritionBackfilled,
                allDishes.size() + toInsert.size());
    }

    private int ensureRestaurant(List<Restaurant> allRestaurants, Set<String> restaurantKeys,
                                 Area area, String name, String cuisines, boolean pureVeg,
                                 int costBase, String imageUrl, int offerSeed) {
        String key = area.getName().toLowerCase(Locale.ROOT) + "|"
                + name.toLowerCase(Locale.ROOT);
        if (restaurantKeys.contains(key)) {
            return 0;
        }
        int hash = name.hashCode() & 0x7fffffff;
        int offerIdx = Math.floorMod(offerSeed, OFFERS.length);
        int deliveryMin = 20 + hash % 12;
        Restaurant restaurant = restaurants.save(new Restaurant(
                area, name, cuisines,
                BigDecimal.valueOf(4.0 + (hash % 9) / 10.0),
                600 + hash % 4200,
                deliveryMin, deliveryMin + 10 + hash % 8,
                costBase + (hash % 5) * 50,
                OFFERS[offerIdx], OFFER_PERCENTS[offerIdx], pureVeg,
                BigDecimal.valueOf(0.8 + (hash % 35) / 10.0),
                imageUrl));
        allRestaurants.add(restaurant);
        restaurantKeys.add(key);
        return 1;
    }

    private static String restaurantKey(Restaurant r) {
        return r.getArea().getName().toLowerCase(Locale.ROOT) + "|"
                + r.getName().toLowerCase(Locale.ROOT);
    }

    /** Subset served by non-South-Indian restaurants: breakfast, snacks, desserts. */
    private static boolean isSubsetDish(SouthIndianData.DishTemplate template) {
        for (String tag : template.mealTags().split(",")) {
            String t = tag.trim();
            if (t.equals("BREAKFAST") || t.equals("SNACKS") || t.equals("DESSERTS")) {
                return true;
            }
        }
        return false;
    }

    private static SouthIndianData.DishTemplate templateFor(
            String normalizedName, Map<String, SouthIndianData.DishTemplate> templateByName) {
        SouthIndianData.DishTemplate template = templateByName.get(normalizedName);
        if (template == null && NAME_ALIASES.containsKey(normalizedName)) {
            template = templateByName.get(NAME_ALIASES.get(normalizedName));
        }
        return template;
    }

    private static String inferSpice(Dish dish) {
        String name = dish.getName().toLowerCase(Locale.ROOT);
        if (name.contains("chilli") || name.contains("chili") || name.contains("pepper")
                || name.contains("schezwan") || name.contains("peri")
                || name.contains("spicy") || name.contains("kara")) {
            return "HOT";
        }
        String category = dish.getCategory().trim().toLowerCase(Locale.ROOT);
        if (category.contains("dessert") || category.contains("cake")
                || category.contains("pastry") || category.contains("pastries")
                || category.contains("ice cream") || category.contains("sweet")
                || category.contains("beverage") || category.contains("shake")) {
            return "MILD";
        }
        return "MEDIUM";
    }

    /** Lowercase, drop "(4 pc)" / "250g" suffixes and punctuation. */
    static String normalize(String name) {
        return name.toLowerCase(Locale.ROOT)
                .replaceAll("\\([^)]*\\)", " ")
                .replaceAll("\\b\\d+\\s*(g|kg|pc|pcs)\\b", " ")
                .replaceAll("[^a-z0-9]+", " ")
                .trim()
                .replaceAll("\\s+", " ");
    }
}
