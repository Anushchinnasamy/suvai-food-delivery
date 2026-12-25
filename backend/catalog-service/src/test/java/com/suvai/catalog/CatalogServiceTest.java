package com.suvai.catalog;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;

/** Unit tests with mocked repositories — no database needed. */
@ExtendWith(MockitoExtension.class)
class CatalogServiceTest {

    @Mock
    AreaRepository areas;
    @Mock
    RestaurantRepository restaurants;
    @Mock
    DishRepository dishes;

    CatalogService catalog;

    private Restaurant restaurant(Area area, String name, String cuisines,
                                  boolean pureVeg, int offerPercent) {
        return new Restaurant(area, name, cuisines, new BigDecimal("4.3"), 1200,
                25, 35, 600, offerPercent > 0 ? offerPercent + "% OFF" : null,
                offerPercent, pureVeg, new BigDecimal("1.5"), "https://example.com/img.jpg");
    }

    @BeforeEach
    void setUp() {
        catalog = new CatalogService(areas, restaurants, dishes, 60);
    }

    @Test
    void areaIsolationReturnsDifferentRestaurantsPerArea() {
        Area thoraipakkam = new Area("Thoraipakkam");
        Area adyar = new Area("Adyar");
        when(restaurants.findByAreaNameIgnoreCase("Thoraipakkam")).thenReturn(List.of(
                restaurant(thoraipakkam, "Dindigul Thalappakatti", "Biryani", false, 50)));
        when(restaurants.findByAreaNameIgnoreCase("Adyar")).thenReturn(List.of(
                restaurant(adyar, "Karaikudi Kitchen", "Biryani", false, 40)));

        var inThoraipakkam = catalog.listRestaurants(
                "Thoraipakkam", null, null, false, null, 0, 20);
        var inAdyar = catalog.listRestaurants("Adyar", null, null, false, null, 0, 20);

        assertEquals("Dindigul Thalappakatti", inThoraipakkam.items().get(0).name());
        assertEquals("Karaikudi Kitchen", inAdyar.items().get(0).name());
        assertEquals("Thoraipakkam", inThoraipakkam.items().get(0).area());
        assertEquals("Adyar", inAdyar.items().get(0).area());
    }

    @Test
    void searchAndVegAndOfferFilters() {
        Area area = new Area("Velachery");
        when(restaurants.findByAreaNameIgnoreCase("Velachery")).thenReturn(List.of(
                restaurant(area, "Thalassery Treats", "Biryani, Kebabs", false, 50),
                restaurant(area, "Idli Factory", "South Indian, Dosa", true, 30),
                restaurant(area, "Chicago Pizza", "Pizza, Italian", false, 0)));

        var biryani = catalog.listRestaurants("Velachery", "biryani", null, false, null, 0, 20);
        assertEquals(1, biryani.totalItems());
        assertEquals("Thalassery Treats", biryani.items().get(0).name());

        var veg = catalog.listRestaurants("Velachery", null, null, true, null, 0, 20);
        assertEquals(1, veg.totalItems());
        assertTrue(veg.items().get(0).pureVeg());

        var offers = catalog.listRestaurants("Velachery", null, "offer", false, 40, 0, 20);
        assertEquals(1, offers.totalItems());
        assertEquals(50, offers.items().get(0).offerPercent());
    }

    @Test
    void menuFetchWithCategoriesAndVegFilter() {
        Area area = new Area("Perungudi");
        Restaurant restaurant = restaurant(area, "Ambur Star", "Biryani", false, 40);
        when(restaurants.findById(7L)).thenReturn(Optional.of(restaurant));
        when(dishes.findByRestaurantIdOrderByCategoryAscIdAsc(7L)).thenReturn(List.of(
                new Dish(restaurant, "Biryani", "Chicken Dum Biryani", "desc", 289,
                        false, true, new BigDecimal("4.5"), null),
                new Dish(restaurant, "Biryani", "Veg Biryani", "desc", 189,
                        true, false, new BigDecimal("4.2"), null),
                new Dish(restaurant, "Desserts", "Gulab Jamun", "desc", 99,
                        true, false, new BigDecimal("4.4"), null)));

        var menu = catalog.getMenu(7L, null, false);
        assertEquals(3, menu.dishes().size());
        assertEquals(List.of("Biryani", "Desserts"), menu.categories());

        var vegMenu = catalog.getMenu(7L, null, true);
        assertEquals(2, vegMenu.dishes().size());
        assertTrue(vegMenu.dishes().stream().allMatch(CatalogService.DishView::veg));

        var searched = catalog.getMenu(7L, "gulab", false);
        assertEquals(1, searched.dishes().size());

        // Old constructor defaults meal tags to ALL_DAY.
        assertEquals("ALL_DAY", menu.dishes().get(0).mealTags());
        assertNull(menu.dishes().get(0).spiceLevel());
    }

    @Test
    void listRestaurantsAllAreasForChennaiAllAndBlank() {
        Area thoraipakkam = new Area("Thoraipakkam");
        Area annaNagar = new Area("Anna Nagar");
        when(restaurants.findAll()).thenReturn(List.of(
                restaurant(thoraipakkam, "Dindigul Thalappakatti", "Biryani", false, 50),
                restaurant(annaNagar, "Sri Anna Nagar Tiffin House", "South Indian", true, 40)));

        for (String area : List.of("Chennai", "all", "ALL", "", "  ")) {
            var page = catalog.listRestaurants(area, null, null, false, null, 0, 20);
            assertEquals(2, page.totalItems(), "area=" + area);
        }
        var nullArea = catalog.listRestaurants(null, null, null, false, null, 0, 20);
        assertEquals(2, nullArea.totalItems());
    }

    @Test
    void listDishesMealVegAreaSearchLimitAndSort() {
        Area annaNagar = new Area("Anna Nagar");
        Area adyar = new Area("Adyar");
        Restaurant vegPlace = restaurant(annaNagar, "Sri Anna Nagar Tiffin House",
                "South Indian, Tiffin", true, 40);
        Restaurant nonVegPlace = restaurant(adyar, "Karaikudi Kitchen",
                "Chettinad, Biryani", false, 30);
        when(dishes.findAllWithRestaurantAndArea()).thenReturn(List.of(
                new Dish(vegPlace, "Idli & Dosa", "Masala Dosa", "crisp dosa", 119,
                        true, true, new BigDecimal("4.6"), "/images/dishes/dosa.jpg",
                        "BREAKFAST,DINNER", "MEDIUM"),
                new Dish(vegPlace, "Idli & Dosa", "Idli Sambar (4 pc)", "soft idli", 79,
                        true, false, new BigDecimal("4.8"), "/images/dishes/idli.jpg",
                        "BREAKFAST,DINNER", "MILD"),
                new Dish(nonVegPlace, "Idli & Dosa", "Egg Dosa", "egg topped dosa", 139,
                        false, false, new BigDecimal("4.9"), "/images/dishes/egg.jpg",
                        "BREAKFAST,DINNER", "MEDIUM"),
                new Dish(nonVegPlace, "Biryani", "Chicken Dum Biryani", "dum biryani", 289,
                        false, true, new BigDecimal("4.7"), "/images/dishes/biryani.jpg",
                        "LUNCH,DINNER", "MEDIUM"),
                new Dish(vegPlace, "Desserts", "Pal Payasam", "milk payasam", 99,
                        true, false, new BigDecimal("4.5"), "/images/dishes/payasam.jpg",
                        "DESSERTS", "MILD"),
                new Dish(nonVegPlace, "Pizza", "Margherita Pizza", "tomato mozzarella", 249,
                        true, false, new BigDecimal("4.4"), null, "ALL_DAY", null)));

        // Breakfast: tagged dishes + ALL_DAY, bestseller first then rating desc.
        var breakfast = catalog.listDishes("BREAKFAST", null, null, null, 60);
        assertEquals(List.of("Masala Dosa", "Egg Dosa", "Idli Sambar (4 pc)",
                "Margherita Pizza"),
                breakfast.stream().map(CatalogService.DishCardView::name).toList());
        assertEquals("Anna Nagar", breakfast.get(0).area());
        assertEquals("Sri Anna Nagar Tiffin House", breakfast.get(0).restaurantName());
        assertEquals("BREAKFAST,DINNER", breakfast.get(0).mealTags());
        assertEquals("MEDIUM", breakfast.get(0).spiceLevel());

        // Veg / non-veg filter.
        var vegBreakfast = catalog.listDishes("breakfast", true, null, null, 60);
        assertTrue(vegBreakfast.stream().allMatch(CatalogService.DishCardView::veg));
        assertEquals(3, vegBreakfast.size());
        var nonVegLunch = catalog.listDishes("LUNCH", false, null, null, 60);
        assertEquals(List.of("Chicken Dum Biryani"),
                nonVegLunch.stream().map(CatalogService.DishCardView::name).toList());

        // Area filter; Chennai/all means everywhere.
        assertEquals(1, catalog.listDishes("DESSERTS", null, "Anna Nagar", null, 60).size());
        // Adyar's only "dessert" is the ALL_DAY pizza, which matches every meal.
        assertEquals(1, catalog.listDishes("DESSERTS", null, "Adyar", null, 60).size());
        assertEquals(6, catalog.listDishes(null, null, "Chennai", null, 60).size());
        assertEquals(6, catalog.listDishes(null, null, "all", null, 60).size());

        // Search across name/category/restaurant.
        assertEquals(1, catalog.listDishes(null, null, null, "payasam", 60).size());
        assertEquals(3, catalog.listDishes(null, null, null, "karaikudi", 60).size());

        // Limit clamped to 1..200, default 60.
        assertEquals(1, catalog.listDishes(null, null, null, null, 0).size());
        assertEquals(2, catalog.listDishes(null, null, null, null, 2).size());
        assertEquals(6, catalog.listDishes(null, null, null, null, 500).size());
        assertEquals(6, catalog.listDishes(null, null, null, null, null).size());

        // Unknown meal matches nothing.
        assertTrue(catalog.listDishes("BRUNCH", null, null, null, 60).isEmpty());
    }

    @Test
    void categoriesAreEightSouthIndianWithLocalImages() {
        var categories = catalog.listCategories();
        assertEquals(List.of("Idli & Dosa", "Biryani", "Meals", "Parotta", "Tiffin",
                        "Snacks", "Desserts", "Filter Coffee"),
                categories.stream().map(CatalogService.CategoryView::name).toList());
        assertTrue(categories.stream().allMatch(
                c -> c.imageUrl().startsWith("/images/dishes/")
                        && c.imageUrl().endsWith(".jpg")));
    }

    @Test
    void seedDataShapeIsSixAreasEightTypesFourteenDishes() {
        assertEquals(6, SeedData.AREAS.size());
        assertEquals(8, SeedData.TYPES.length);
        assertEquals(8, SeedData.MENUS.size());
        SeedData.MENUS.forEach(menu -> assertEquals(14, menu.size()));
        // Every area has distinct restaurant names.
        for (int t = 0; t < 8; t++) {
            final int type = t;
            long distinct = java.util.Arrays.stream(SeedData.BRANDS)
                    .map(row -> row[type]).distinct().count();
            assertEquals(6, distinct);
        }
    }
}
