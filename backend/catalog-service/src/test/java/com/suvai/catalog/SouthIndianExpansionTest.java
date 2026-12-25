package com.suvai.catalog;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;

/**
 * South Indian data shape + seeder expansion against in-memory fake
 * repositories: must upgrade an already-seeded DB and a fresh DB, and be
 * idempotent on re-run.
 */
@ExtendWith(MockitoExtension.class)
class SouthIndianExpansionTest {

    @Mock
    AreaRepository areas;
    @Mock
    RestaurantRepository restaurants;
    @Mock
    DishRepository dishes;

    private final List<Area> areaStore = new ArrayList<>();
    private final List<Restaurant> restaurantStore = new ArrayList<>();
    private final List<Dish> dishStore = new ArrayList<>();

    private CatalogSeeder seeder;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        lenient().when(areas.findAll()).thenAnswer(inv -> new ArrayList<>(areaStore));
        lenient().when(restaurants.findAll())
                .thenAnswer(inv -> new ArrayList<>(restaurantStore));
        lenient().when(dishes.findAll()).thenAnswer(inv -> new ArrayList<>(dishStore));
        lenient().when(areas.save(any())).thenAnswer(inv -> {
            Area a = inv.getArgument(0);
            areaStore.add(a);
            return a;
        });
        lenient().when(restaurants.save(any())).thenAnswer(inv -> {
            Restaurant r = inv.getArgument(0);
            restaurantStore.add(r);
            return r;
        });
        lenient().when(dishes.save(any())).thenAnswer(inv -> {
            Dish d = inv.getArgument(0);
            dishStore.add(d);
            return d;
        });
        lenient().when(dishes.saveAll(any())).thenAnswer(inv -> {
            Iterable<Dish> toSave = inv.getArgument(0);
            List<Dish> saved = new ArrayList<>();
            toSave.forEach(d -> {
                dishStore.add(d);
                saved.add(d);
            });
            return saved;
        });
        seeder = new CatalogSeeder(areas, restaurants, dishes, true);
    }

    private Restaurant restaurant(Area area, String name, String cuisines, boolean pureVeg) {
        Restaurant r = new Restaurant(area, name, cuisines, new BigDecimal("4.3"), 1200,
                25, 35, 600, "40% OFF up to ₹80", 40, pureVeg,
                new BigDecimal("1.5"), "https://example.com/img.jpg");
        restaurantStore.add(r);
        return r;
    }

    private Dish existingDish(Restaurant r, String category, String name, boolean veg) {
        Dish d = new Dish(r, category, name, "desc", 149, veg, false,
                new BigDecimal("4.4"), "https://images.unsplash.com/photo-x");
        dishStore.add(d);
        return d;
    }

    private List<Dish> dishesOf(Restaurant r) {
        return dishStore.stream().filter(d -> d.getRestaurant() == r).toList();
    }

    private long countNamed(Restaurant r, String name) {
        return dishesOf(r).stream().filter(d -> d.getName().equals(name)).count();
    }

    @Test
    void expansionUpgradesAlreadySeededDbAndIsIdempotent() {
        SeedData.AREAS.forEach(name -> areaStore.add(new Area(name)));
        Restaurant vegPlace = restaurant(areaStore.get(0), "Murugan Idli Shop",
                "South Indian, Dosa, Idli", true);
        Dish masalaDosa = existingDish(vegPlace, "Dosa", "Masala Dosa", true);
        existingDish(vegPlace, "Beverages", "Filter Coffee", true);
        Restaurant biryaniPlace = restaurant(areaStore.get(1), "Ambur Star",
                "Biryani, North Indian, Kebabs", false);
        existingDish(biryaniPlace, "Biryani", "Chicken Dum Biryani", false);
        Dish pepperDry = existingDish(biryaniPlace, "Starters", "Pepper Chicken Dry", false);
        Restaurant pizzaPlace = restaurant(areaStore.get(5), "Woodfire Pizza",
                "Pizza, Italian, Fast Food", false);
        Dish pizza = existingDish(pizzaPlace, "Pizza", "Margherita Pizza", true);

        seeder.run(null);

        // 20 areas; 3 existing + 2 per each of 14 new areas.
        assertEquals(20, areaStore.size());
        assertEquals(3 + 28, restaurantStore.size());
        var annaNagar = restaurantStore.stream()
                .filter(r -> r.getArea().getName().equals("Anna Nagar")).toList();
        assertEquals(2, annaNagar.size());
        assertTrue(annaNagar.stream().allMatch(r -> r.getName().contains("Anna Nagar")));
        assertEquals(1, annaNagar.stream().filter(Restaurant::isPureVeg).count());
        assertTrue(annaNagar.stream().allMatch(
                r -> r.getImageUrl().startsWith("/images/dishes/")));

        // Pure-veg South Indian: full veg menu, no duplicates, backfilled tags.
        assertTrue(dishesOf(vegPlace).stream().allMatch(Dish::isVeg));
        assertEquals(1, countNamed(vegPlace, "Masala Dosa"));
        assertEquals(1, countNamed(vegPlace, "Pal Payasam"));
        assertEquals("BREAKFAST,DINNER", masalaDosa.getMealTags());
        assertEquals("MEDIUM", masalaDosa.getSpiceLevel());
        assertEquals("/images/dishes/dosa.jpg", masalaDosa.getImageUrl());

        // Biryani place: full veg + non-veg menu; alias not duplicated.
        assertEquals(1, countNamed(biryaniPlace, "Chicken Dum Biryani"));
        assertEquals(1, countNamed(biryaniPlace, "Fish Biryani"));
        assertEquals(1, countNamed(biryaniPlace, "Egg Dosa"));
        assertEquals(0, countNamed(biryaniPlace, "Pepper Chicken Fry"));
        assertEquals("DINNER,SNACKS", pepperDry.getMealTags());

        // Other cuisines: breakfast + snacks + desserts subset only.
        assertEquals(1, countNamed(pizzaPlace, "Masala Dosa"));
        assertEquals(1, countNamed(pizzaPlace, "Chicken 65"));
        assertEquals(1, countNamed(pizzaPlace, "Pal Payasam"));
        assertEquals(0, countNamed(pizzaPlace, "Chicken Dum Biryani"));
        assertEquals(0, countNamed(pizzaPlace, "South Indian Meals"));
        assertEquals("LUNCH,DINNER", pizza.getMealTags());

        // Every dish now classified; names unique per restaurant.
        assertTrue(dishStore.stream().noneMatch(d -> "ALL_DAY".equals(d.getMealTags())));
        for (Restaurant r : restaurantStore) {
            long distinct = dishesOf(r).stream()
                    .map(d -> CatalogSeeder.normalize(d.getName())).distinct().count();
            assertEquals(dishesOf(r).size(), distinct, r.getName());
            if (r.isPureVeg()) {
                assertTrue(dishesOf(r).stream().allMatch(Dish::isVeg), r.getName());
            }
        }

        // Second run changes nothing.
        int areaCount = areaStore.size();
        int restaurantCount = restaurantStore.size();
        int dishCount = dishStore.size();
        seeder.run(null);
        assertEquals(areaCount, areaStore.size());
        assertEquals(restaurantCount, restaurantStore.size());
        assertEquals(dishCount, dishStore.size());
    }

    @Test
    void expansionWorksOnFreshDbAndIsIdempotent() {
        seeder.run(null);
        assertEquals(20, areaStore.size());
        assertEquals(48 + 28, restaurantStore.size());
        assertTrue(dishStore.size() > 48 * 14);
        assertTrue(dishStore.stream().noneMatch(d -> "ALL_DAY".equals(d.getMealTags())));

        int dishCount = dishStore.size();
        seeder.run(null);
        assertEquals(20, areaStore.size());
        assertEquals(76, restaurantStore.size());
        assertEquals(dishCount, dishStore.size());
    }

    @Test
    void southIndianDataShape() {
        assertEquals(20, SouthIndianData.AREAS.size());
        assertEquals(SeedData.AREAS, SouthIndianData.AREAS.subList(0, 6));
        assertEquals(List.of("Thoraipakkam", "Perungudi", "Karapakkam", "Sholinganallur",
                        "Velachery", "Adyar", "Anna Nagar", "T. Nagar", "Nungambakkam",
                        "Mylapore", "Besant Nagar", "Porur", "Tambaram", "Chromepet",
                        "Guindy", "Kodambakkam", "Kilpauk", "Egmore", "Triplicane",
                        "Royapettah"),
                SouthIndianData.AREAS);

        var dishes = SouthIndianData.DISHES;
        assertTrue(dishes.size() >= 90 && dishes.size() <= 110,
                "templates=" + dishes.size());
        assertEquals(dishes.size(), dishes.stream()
                .map(d -> CatalogSeeder.normalize(d.name())).distinct().count());
        assertTrue(dishes.stream().anyMatch(SouthIndianData.DishTemplate::veg));
        assertTrue(dishes.stream().anyMatch(d -> !d.veg()));

        Set<String> allowedTags = Set.of(
                "BREAKFAST", "LUNCH", "DINNER", "SNACKS", "DESSERTS", "ALL_DAY");
        Set<String> allowedImages = Set.of(
                "idli", "dosa", "biryani", "biryani-handi", "biryani-plate", "meals",
                "thali", "curry", "paneer-curry", "prawn-curry", "fried-chicken",
                "chicken-65", "snacks", "fried-rice", "lemon-rice", "poori", "chaat",
                "paneer", "filter-coffee", "tea", "cooler", "payasam", "falooda",
                "sweets", "egg", "kesari", "nonveg-platter", "grill", "parotta",
                "noodles", "dessert");
        for (var d : dishes) {
            for (String tag : d.mealTags().split(",")) {
                assertTrue(allowedTags.contains(tag.trim()), d.name() + " tag " + tag);
            }
            assertTrue(Set.of("MILD", "MEDIUM", "HOT").contains(d.spiceLevel()), d.name());
            assertTrue(d.imageKey().startsWith("/images/dishes/")
                    && d.imageKey().endsWith(".jpg"), d.name());
            String key = d.imageKey().substring("/images/dishes/".length(),
                    d.imageKey().length() - ".jpg".length());
            assertTrue(allowedImages.contains(key), d.name() + " image " + key);
            assertTrue(d.price() > 0, d.name());
        }
        for (String meal : List.of("BREAKFAST", "LUNCH", "DINNER", "SNACKS", "DESSERTS")) {
            assertTrue(dishes.stream().anyMatch(d -> d.mealTags().contains(meal)), meal);
        }

        Set<String> names = new java.util.HashSet<>();
        dishes.forEach(d -> names.add(d.name()));
        for (String required : List.of(
                "Masala Dosa", "Egg Dosa", "Egg Kal Dosa", "Ven Pongal", "Medu Vada (2 pc)",
                "Rava Upma", "Poori Masala (3 pc)", "Appam with Coconut Milk",
                "Idiyappam with Coconut Milk", "Pesarattu", "Filter Coffee",
                "South Indian Meals", "Kerala Sadya", "Chicken Dum Biryani",
                "Mutton Biryani", "Egg Biryani", "Veg Biryani", "Prawn Biryani",
                "Fish Biryani", "Curd Rice", "Sambar Rice", "Rasam Rice", "Lemon Rice",
                "Tomato Rice", "Coconut Rice", "Fish Curry Meals", "Chicken Curry Meals",
                "Kothu Parotta Veg", "Egg Kothu Parotta", "Chicken Kothu Parotta",
                "Appam with Vegetable Stew", "Appam with Chicken Stew",
                "Chilli Chicken", "Pepper Chicken Fry", "Pepper Mutton Fry", "Egg Curry",
                "Onion Bajji", "Masala Bonda", "Sundal", "Murukku", "Vegetable Samosa",
                "Masala Tea", "Chicken 65", "Fish Fry",
                "Pal Payasam", "Semiya Payasam", "Paruppu Payasam", "Rava Kesari",
                "Gulab Jamun (4 pc)", "Jigarthanda", "Falooda", "Mysore Pak")) {
            assertTrue(names.contains(required), "missing " + required);
        }
    }
}
