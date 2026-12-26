package com.suvai.catalog;

import com.suvai.common.error.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.lang.reflect.Field;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Unit tests with mocked repositories — no database needed. */
@ExtendWith(MockitoExtension.class)
class CatalogAdminServiceTest {

    @Mock
    AreaRepository areas;
    @Mock
    RestaurantRepository restaurants;
    @Mock
    DishRepository dishes;

    CatalogService catalog;
    CatalogAdminService admin;

    private static void setId(Object entity, long id) {
        try {
            Field field = entity.getClass().getDeclaredField("id");
            field.setAccessible(true);
            field.set(entity, id);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Area area(long id, String name) {
        Area area = new Area(name);
        setId(area, id);
        return area;
    }

    private static Restaurant restaurant(long id, Area area, String name) {
        Restaurant r = new Restaurant(area, name, "South Indian, Biryani",
                new BigDecimal("4.3"), 1200, 25, 35, 600, "40% OFF", 40,
                false, new BigDecimal("1.5"), "https://example.com/img.jpg");
        setId(r, id);
        return r;
    }

    private static Dish dish(long id, Restaurant restaurant, String category,
                             String name, int price) {
        Dish d = new Dish(restaurant, category, name, "desc", price,
                true, false, new BigDecimal("4.5"), null, "LUNCH,DINNER", "MEDIUM");
        setId(d, id);
        return d;
    }

    private static CatalogAdminService.RestaurantRequest restaurantRequest(
            Long areaId, String area, String name, String cuisines) {
        return new CatalogAdminService.RestaurantRequest(areaId, area, name, cuisines,
                null, null, null, null, null, null, null, null, null, null, null, null);
    }

    @BeforeEach
    void setUp() {
        catalog = new CatalogService(areas, restaurants, dishes, 60);
        admin = new CatalogAdminService(areas, restaurants, dishes, catalog);
        lenient().when(restaurants.saveAndFlush(any(Restaurant.class)))
                .thenAnswer(inv -> inv.getArgument(0));
        lenient().when(dishes.saveAndFlush(any(Dish.class)))
                .thenAnswer(inv -> inv.getArgument(0));
        lenient().when(areas.saveAndFlush(any(Area.class))).thenAnswer(inv -> {
            Area area = inv.getArgument(0);
            if (area.getId() == null) {
                setId(area, 99L);
            }
            return area;
        });
    }

    @Test
    void everyAdminMethodRoleChecks() {
        var missing = assertThrows(ApiException.class,
                () -> admin.listRestaurants(null, null, null));
        assertEquals(401, missing.httpStatus());

        var customer = assertThrows(ApiException.class,
                () -> admin.stats("CUSTOMER"));
        assertEquals(403, customer.httpStatus());

        var partner = assertThrows(ApiException.class,
                () -> admin.deactivateDish("RESTAURANT", 1L));
        assertEquals(403, partner.httpStatus());

        var blank = assertThrows(ApiException.class,
                () -> admin.createRestaurant("  ",
                        restaurantRequest(1L, null, "X", "Y")));
        assertEquals(401, blank.httpStatus());
    }

    @Test
    void createRestaurantWithNewAreaNameCreatesAreaAndDefaults() {
        var created = admin.createRestaurant("ADMIN",
                restaurantRequest(null, "Kotturpuram", "New Tiffin House", "South Indian"));

        assertEquals("New Tiffin House", created.name());
        assertEquals(99L, created.areaId());
        assertEquals("Kotturpuram", created.area());
        assertEquals(new BigDecimal("0.0"), created.rating());
        assertEquals(30, created.deliveryTimeMin());
        assertEquals(40, created.deliveryTimeMax());
        assertTrue(created.active());
        assertTrue(created.openNow());
        assertEquals(0, created.dishCount());
        verify(areas).saveAndFlush(any(Area.class));
    }

    @Test
    void createRestaurantAreaIdWinsAndDuplicateNameConflicts() {
        Area adyar = area(5L, "Adyar");
        when(areas.findById(5L)).thenReturn(Optional.of(adyar));
        when(restaurants.findByAreaIdAndNameIgnoreCase(5L, "Dup House"))
                .thenReturn(Optional.of(restaurant(7L, adyar, "Dup House")));

        var ex = assertThrows(ApiException.class, () -> admin.createRestaurant("ADMIN",
                restaurantRequest(5L, "Somewhere Else", "Dup House", "Biryani")));
        assertEquals(409, ex.httpStatus());
        assertTrue(ex.getMessage().contains("already exists in Adyar"));
    }

    @Test
    void restaurantValidationCollectsFieldErrors() {
        var req = new CatalogAdminService.RestaurantRequest(
                5L, null, " ", null, new BigDecimal("6"), -1, 50, 40, -100,
                null, 101, null, null, null, new BigDecimal("-1"), null);
        var ex = assertThrows(ApiException.class,
                () -> admin.createRestaurant("ADMIN", req));
        assertEquals(400, ex.httpStatus());
        var fields = ex.toApiError().details().keySet();
        assertTrue(fields.containsAll(List.of("name", "cuisines", "rating",
                "ratingCount", "deliveryTimeMax", "costForTwo", "offerPercent",
                "distanceKm")), fields.toString());
    }

    @Test
    void updateRestaurantMergesAndDeactivateThenReactivateStaysClosed() {
        Area adyar = area(5L, "Adyar");
        Restaurant existing = restaurant(7L, adyar, "Ambur Star");
        when(restaurants.findById(7L)).thenReturn(Optional.of(existing));

        var onlyOffer = new CatalogAdminService.RestaurantRequest(
                null, null, null, null, null, null, null, null, null, null,
                60, null, null, null, null, null);
        var updated = admin.updateRestaurant("ADMIN", 7L, onlyOffer);
        assertEquals("Ambur Star", updated.name());
        assertEquals(60, updated.offerPercent());
        assertEquals("Adyar", updated.area());
        assertTrue(updated.active());

        var deactivated = admin.deactivateRestaurant("ADMIN", 7L);
        assertFalse(deactivated.active());
        assertFalse(deactivated.openNow());

        var reactivate = new CatalogAdminService.RestaurantRequest(
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, true, null, null);
        var reactivated = admin.updateRestaurant("ADMIN", 7L, reactivate);
        assertTrue(reactivated.active());
        // Reactivating alone does not reopen; openNow must be sent too.
        assertFalse(reactivated.openNow());
    }

    @Test
    void createEditAndDeactivateDish() {
        Area adyar = area(5L, "Adyar");
        Restaurant restaurant = restaurant(7L, adyar, "Ambur Star");
        when(restaurants.findById(7L)).thenReturn(Optional.of(restaurant));

        var created = admin.createDish("ADMIN", new CatalogAdminService.DishRequest(
                7L, "Biryani", "Chicken Dum Biryani", "dum biryani", 289,
                false, true, new BigDecimal("4.7"), null,
                "lunch, dinner, lunch", "hot", null));
        assertEquals(7L, created.restaurantId());
        assertEquals("Ambur Star", created.restaurantName());
        assertEquals("Adyar", created.area());
        assertEquals("LUNCH,DINNER", created.mealTags());
        assertEquals("HOT", created.spiceLevel());
        assertTrue(created.available());

        ArgumentCaptor<Dish> captor = ArgumentCaptor.forClass(Dish.class);
        verify(dishes).saveAndFlush(captor.capture());
        Dish saved = captor.getValue();
        setId(saved, 11L);
        assertTrue(saved.hasNutrition());
        when(dishes.findById(11L)).thenReturn(Optional.of(saved));

        var priceOnly = new CatalogAdminService.DishRequest(
                null, null, null, null, 319, null, null, null, null, null, null, null);
        var updated = admin.updateDish("ADMIN", 11L, priceOnly);
        assertEquals(319, updated.price());
        assertEquals("Chicken Dum Biryani", updated.name());
        assertEquals("LUNCH,DINNER", updated.mealTags());

        var deactivated = admin.deactivateDish("ADMIN", 11L);
        assertFalse(deactivated.available());
        assertEquals(319, deactivated.price());
    }

    @Test
    void dishValidationCollectsFieldErrors() {
        var req = new CatalogAdminService.DishRequest(
                7L, " ", "X", null, 0, null, null, new BigDecimal("5.5"),
                null, "BRUNCH", "EXTREME", null);
        var ex = assertThrows(ApiException.class,
                () -> admin.createDish("ADMIN", req));
        assertEquals(400, ex.httpStatus());
        var fields = ex.toApiError().details().keySet();
        assertTrue(fields.containsAll(List.of("category", "price", "rating",
                "mealTags", "spiceLevel")), fields.toString());
    }

    @Test
    void adminListsIncludeInactiveAndFilter() {
        Area adyar = area(5L, "Adyar");
        Restaurant active = restaurant(1L, adyar, "Active House");
        Restaurant inactive = restaurant(2L, adyar, "Inactive House");
        inactive.setActive(false);
        inactive.setOpenNow(false);
        when(restaurants.findAllWithArea()).thenReturn(List.of(active, inactive));
        when(dishes.countGroupedByRestaurantId()).thenReturn(
                List.<Object[]>of(new Object[]{1L, 3L}, new Object[]{2L, 1L}));

        var all = admin.listRestaurants("ADMIN", null, "adyar");
        assertEquals(2, all.size());
        assertEquals(3, all.get(0).dishCount());
        assertFalse(all.get(1).active());

        var byAreaId = admin.listRestaurants("ADMIN", "inactive", "5");
        assertEquals(1, byAreaId.size());
        assertEquals("Inactive House", byAreaId.get(0).name());
        assertEquals(1, byAreaId.get(0).dishCount());

        Dish available = dish(11L, active, "Biryani", "Veg Biryani", 189);
        Dish unavailable = dish(12L, inactive, "Biryani", "Old Biryani", 199);
        unavailable.setAvailable(false);
        when(dishes.findAllWithRestaurantAndArea())
                .thenReturn(List.of(available, unavailable));

        assertEquals(2, admin.listDishes("ADMIN", null, null, "biryani").size());
        var filtered = admin.listDishes("ADMIN", "old", 2L, null);
        assertEquals(1, filtered.size());
        assertFalse(filtered.get(0).available());
        assertEquals("Inactive House", filtered.get(0).restaurantName());
    }

    @Test
    void statsCountsTotalsAndVisible() {
        when(restaurants.count()).thenReturn(76L);
        when(restaurants.countByActiveTrue()).thenReturn(70L);
        when(dishes.count()).thenReturn(900L);
        when(dishes.countByAvailableTrue()).thenReturn(850L);
        when(areas.count()).thenReturn(20L);
        when(restaurants.countGroupedByAreaName()).thenReturn(List.<Object[]>of(
                new Object[]{"Thoraipakkam", 8L},
                new Object[]{"Adyar", 6L}));
        // Stored-token counting: ALL_DAY is its own bucket, and tags
        // with no available dishes still appear with 0.
        when(dishes.countAvailableGroupedByMealTag()).thenReturn(List.<Object[]>of(
                new Object[]{"BREAKFAST", 120L},
                new Object[]{"LUNCH", 300L},
                new Object[]{"ALL_DAY", 40L}));
        when(dishes.countAvailableGroupedByVeg()).thenReturn(List.<Object[]>of(
                new Object[]{true, 500L},
                new Object[]{false, 350L}));

        var stats = admin.stats("ADMIN");
        assertEquals(76, stats.restaurants());
        assertEquals(70, stats.activeRestaurants());
        assertEquals(900, stats.dishes());
        assertEquals(850, stats.availableDishes());
        assertEquals(20, stats.areas());

        assertEquals(List.of("Thoraipakkam", "Adyar"),
                stats.restaurantsByArea().stream()
                        .map(CatalogAdminService.AreaRestaurantCount::area).toList());
        assertEquals(8, stats.restaurantsByArea().get(0).restaurants());

        assertEquals(List.of("BREAKFAST", "LUNCH", "DINNER", "SNACKS",
                        "DESSERTS", "ALL_DAY"),
                stats.dishesByMeal().stream()
                        .map(CatalogAdminService.MealDishCount::meal).toList());
        assertEquals(120, stats.dishesByMeal().get(0).dishes());
        assertEquals(0, stats.dishesByMeal().get(2).dishes());
        assertEquals(40, stats.dishesByMeal().get(5).dishes());

        assertEquals("Veg", stats.vegSplit().get(0).label());
        assertEquals(500, stats.vegSplit().get(0).dishes());
        assertEquals("Non-veg", stats.vegSplit().get(1).label());
        assertEquals(350, stats.vegSplit().get(1).dishes());
    }

    @Test
    void publicReadsHideInactiveAndUnavailableAndCacheInvalidates() {
        Area adyar = area(5L, "Adyar");
        Restaurant active = restaurant(1L, adyar, "Active House");
        Restaurant inactive = restaurant(2L, adyar, "Inactive House");
        inactive.setActive(false);
        inactive.setOpenNow(false);
        Dish available = dish(11L, active, "Biryani", "Veg Biryani", 189);
        Dish unavailable = dish(12L, active, "Biryani", "Sold Out Biryani", 199);
        unavailable.setAvailable(false);
        Dish orphaned = dish(13L, inactive, "Biryani", "Hidden Biryani", 209);

        when(restaurants.findByAreaNameIgnoreCase("Adyar"))
                .thenReturn(List.of(active, inactive));
        var listed = catalog.listRestaurants("Adyar", null, null, false, null, 0, 20);
        assertEquals(1, listed.totalItems());
        assertEquals("Active House", listed.items().get(0).name());

        when(areas.findAll()).thenReturn(List.of(adyar));
        when(restaurants.findByAreaId(5L)).thenReturn(List.of(active, inactive));
        assertEquals(1, catalog.listAreas().get(0).restaurantCount());

        when(restaurants.findById(1L)).thenReturn(Optional.of(active));
        when(dishes.findByRestaurantIdOrderByCategoryAscIdAsc(1L))
                .thenReturn(List.of(available, unavailable));
        var menu = catalog.getMenu(1L, null, false);
        assertEquals(1, menu.dishes().size());
        assertEquals("Veg Biryani", menu.dishes().get(0).name());

        when(restaurants.findById(2L)).thenReturn(Optional.of(inactive));
        var notFound = assertThrows(ApiException.class, () -> catalog.getRestaurant(2L));
        assertEquals(404, notFound.httpStatus());

        when(dishes.findAllWithRestaurantAndArea())
                .thenReturn(List.of(available, unavailable, orphaned));
        var feed = catalog.listDishes(null, null, null, null, 60);
        assertEquals(1, feed.size());
        assertEquals("Veg Biryani", feed.get(0).name());

        when(dishes.findById(11L)).thenReturn(Optional.of(available));
        when(dishes.findById(12L)).thenReturn(Optional.of(unavailable));
        when(dishes.findById(13L)).thenReturn(Optional.of(orphaned));
        assertTrue(catalog.getDishInfo(11L).restaurantOpen());
        assertFalse(catalog.getDishInfo(12L).restaurantOpen());
        assertFalse(catalog.getDishInfo(13L).restaurantOpen());

        // Admin mutation clears the 60s cache: the previously cached
        // restaurant list must not keep serving the deactivated row.
        admin.deactivateRestaurant("ADMIN", 1L);
        var after = catalog.listRestaurants("Adyar", null, null, false, null, 0, 20);
        assertEquals(0, after.totalItems());
    }
}
