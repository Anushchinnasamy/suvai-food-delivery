package com.suvai.catalog;

import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.lang.reflect.Field;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Partner catalog tests with mocked repositories and auth client — no
 * database or auth-service needed. The partner account (user 42) is
 * linked to restaurant 7; restaurant 8 belongs to someone else.
 */
@ExtendWith(MockitoExtension.class)
class CatalogPartnerServiceTest {

    private static final String USER_ID = "42";
    private static final String ROLE = "RESTAURANT";
    private static final long OWN_RESTAURANT_ID = 7L;
    private static final long OTHER_RESTAURANT_ID = 8L;

    @Mock
    AreaRepository areas;
    @Mock
    RestaurantRepository restaurants;
    @Mock
    DishRepository dishes;
    @Mock
    AuthClient auth;

    CatalogPartnerService partner;
    Restaurant own;
    Restaurant other;

    private static void setId(Object entity, long id) {
        try {
            Field field = entity.getClass().getDeclaredField("id");
            field.setAccessible(true);
            field.set(entity, id);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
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

    @BeforeEach
    void setUp() {
        Area adyar = new Area("Adyar");
        setId(adyar, 5L);
        own = restaurant(OWN_RESTAURANT_ID, adyar, "Ambur Star");
        other = restaurant(OTHER_RESTAURANT_ID, adyar, "Other House");

        CatalogService catalog = new CatalogService(areas, restaurants, dishes, 60);
        CatalogAdminService admin =
                new CatalogAdminService(areas, restaurants, dishes, catalog);
        partner = new CatalogPartnerService(admin, auth);

        lenient().when(auth.user(42L)).thenReturn(
                new AuthClient.User(42L, "RESTAURANT", OWN_RESTAURANT_ID, null));
        lenient().when(restaurants.saveAndFlush(any(Restaurant.class)))
                .thenAnswer(inv -> inv.getArgument(0));
        lenient().when(dishes.saveAndFlush(any(Dish.class)))
                .thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    void roleRejection() {
        var missingRole = assertThrows(ApiException.class,
                () -> partner.ownRestaurant(USER_ID, null));
        assertEquals(401, missingRole.httpStatus());

        var blankRole = assertThrows(ApiException.class,
                () -> partner.listDishes(USER_ID, "  ", null, null));
        assertEquals(401, blankRole.httpStatus());

        var customer = assertThrows(ApiException.class,
                () -> partner.ownRestaurant(USER_ID, "CUSTOMER"));
        assertEquals(403, customer.httpStatus());

        // Admins use the admin APIs; the partner scope is RESTAURANT only.
        var admin = assertThrows(ApiException.class,
                () -> partner.deleteDish(USER_ID, "ADMIN", 11L));
        assertEquals(403, admin.httpStatus());

        var delivery = assertThrows(ApiException.class,
                () -> partner.createDish(USER_ID, "DELIVERY", null));
        assertEquals(403, delivery.httpStatus());

        var missingUser = assertThrows(ApiException.class,
                () -> partner.ownRestaurant(null, ROLE));
        assertEquals(401, missingUser.httpStatus());

        var malformedUser = assertThrows(ApiException.class,
                () -> partner.ownRestaurant("not-a-number", ROLE));
        assertEquals(401, malformedUser.httpStatus());

        // Role/identity rejection happens before any auth lookup.
        verify(auth, never()).user(any());
    }

    @Test
    void authLookupFailureIs503NotBypass() {
        when(auth.user(42L)).thenThrow(new ApiException(
                ErrorCode.SERVICE_UNAVAILABLE, "auth down"));
        var ex = assertThrows(ApiException.class,
                () -> partner.ownRestaurant(USER_ID, ROLE));
        assertEquals(503, ex.httpStatus());
    }

    @Test
    void authClientWrapsUnreachableAuthAs503() {
        // Nothing listens on 127.0.0.1:1, so the lookup is refused.
        var client = new AuthClient("http://127.0.0.1:1");
        var ex = assertThrows(ApiException.class, () -> client.user(42L));
        assertEquals(503, ex.httpStatus());
    }

    @Test
    void unlinkedAccountIsForbidden() {
        when(auth.user(42L)).thenReturn(
                new AuthClient.User(42L, "RESTAURANT", null, null));
        var ex = assertThrows(ApiException.class,
                () -> partner.listDishes(USER_ID, ROLE, null, null));
        assertEquals(403, ex.httpStatus());
    }

    @Test
    void authRoleMismatchIsForbidden() {
        // Header claims RESTAURANT but auth-service says otherwise:
        // the server-side record wins.
        when(auth.user(42L)).thenReturn(
                new AuthClient.User(42L, "CUSTOMER", OWN_RESTAURANT_ID, null));
        var ex = assertThrows(ApiException.class,
                () -> partner.ownRestaurant(USER_ID, ROLE));
        assertEquals(403, ex.httpStatus());
    }

    @Test
    void ownRestaurantReturnsLinkedRowAndMissingRowIs404() {
        when(restaurants.findById(OWN_RESTAURANT_ID)).thenReturn(Optional.of(own));
        when(dishes.countByRestaurantId(OWN_RESTAURANT_ID)).thenReturn(12L);

        var mine = partner.ownRestaurant(USER_ID, ROLE);
        assertEquals(OWN_RESTAURANT_ID, mine.id());
        assertEquals("Ambur Star", mine.name());
        assertEquals("Adyar", mine.area());
        assertEquals(12, mine.dishCount());
        assertTrue(mine.active());

        when(restaurants.findById(OWN_RESTAURANT_ID)).thenReturn(Optional.empty());
        var ex = assertThrows(ApiException.class,
                () -> partner.ownRestaurant(USER_ID, ROLE));
        assertEquals(404, ex.httpStatus());
    }

    @Test
    void updateRestaurantIgnoresRatingRatingCountAndActive() {
        when(restaurants.findById(OWN_RESTAURANT_ID)).thenReturn(Optional.of(own));

        var req = new CatalogAdminService.RestaurantRequest(
                null, null, "Ambur Star Biryani", "Biryani, South Indian",
                new BigDecimal("5.0"), 99999, 20, 30, 700,
                "50% OFF", 50, true, false, false,
                new BigDecimal("2.0"), "https://example.com/new.jpg");
        var updated = partner.updateOwnRestaurant(USER_ID, ROLE, req);

        // Editable fields applied...
        assertEquals("Ambur Star Biryani", updated.name());
        assertEquals(20, updated.deliveryTimeMin());
        assertEquals(700, updated.costForTwo());
        assertEquals(50, updated.offerPercent());
        assertTrue(updated.pureVeg());
        assertFalse(updated.openNow());
        // ...but rating, ratingCount and active stay server-side values.
        assertEquals(new BigDecimal("4.3"), updated.rating());
        assertEquals(1200, updated.ratingCount());
        assertTrue(updated.active());
    }

    @Test
    void listDishesOnlyOwnIncludingUnavailable() {
        Dish available = dish(11L, own, "Biryani", "Veg Biryani", 189);
        Dish unavailable = dish(12L, own, "Starters", "Sold Out Kebab", 199);
        unavailable.setAvailable(false);
        Dish foreign = dish(21L, other, "Biryani", "Other Biryani", 209);
        when(dishes.findAllWithRestaurantAndArea())
                .thenReturn(List.of(available, unavailable, foreign));

        var mine = partner.listDishes(USER_ID, ROLE, null, null);
        assertEquals(2, mine.size());
        assertTrue(mine.stream()
                .allMatch(d -> d.restaurantId() == OWN_RESTAURANT_ID));
        assertTrue(mine.stream().anyMatch(d -> !d.available()));

        var biryani = partner.listDishes(USER_ID, ROLE, null, "biryani");
        assertEquals(1, biryani.size());
        assertEquals("Veg Biryani", biryani.get(0).name());

        var searched = partner.listDishes(USER_ID, ROLE, "sold out", null);
        assertEquals(1, searched.size());
        assertFalse(searched.get(0).available());
    }

    @Test
    void createDishForcesLinkedRestaurantId() {
        when(restaurants.findById(OWN_RESTAURANT_ID)).thenReturn(Optional.of(own));

        // Client asks for the other restaurant; the link wins.
        var created = partner.createDish(USER_ID, ROLE,
                new CatalogAdminService.DishRequest(
                        OTHER_RESTAURANT_ID, "Biryani", "Chicken Dum Biryani",
                        "dum biryani", 289, false, true, new BigDecimal("4.7"),
                        null, "LUNCH,DINNER", "HOT", null));
        assertEquals(OWN_RESTAURANT_ID, created.restaurantId());
        assertEquals("Ambur Star", created.restaurantName());
        assertTrue(created.available());

        // Omitting restaurantId is fine too; it is forced the same way.
        var createdWithoutId = partner.createDish(USER_ID, ROLE,
                new CatalogAdminService.DishRequest(
                        null, "Biryani", "Egg Biryani", null, 199,
                        false, false, null, null, null, null, null));
        assertEquals(OWN_RESTAURANT_ID, createdWithoutId.restaurantId());
    }

    @Test
    void updateDishRejectsForeignDishAndKeepsOwnRestaurant() {
        Dish foreign = dish(21L, other, "Biryani", "Other Biryani", 209);
        when(dishes.findById(21L)).thenReturn(Optional.of(foreign));

        var priceChange = new CatalogAdminService.DishRequest(
                null, null, null, null, 99, null, null, null, null, null, null, null);
        var ex = assertThrows(ApiException.class,
                () -> partner.updateDish(USER_ID, ROLE, 21L, priceChange));
        assertEquals(403, ex.httpStatus());
        assertEquals(209, foreign.getPrice());

        // Own dish: a foreign restaurantId in the body cannot move it.
        Dish mine = dish(11L, own, "Biryani", "Veg Biryani", 189);
        when(dishes.findById(11L)).thenReturn(Optional.of(mine));
        when(restaurants.findById(OWN_RESTAURANT_ID)).thenReturn(Optional.of(own));
        var moveAttempt = new CatalogAdminService.DishRequest(
                OTHER_RESTAURANT_ID, null, null, null, 219,
                null, null, null, null, null, null, null);
        var updated = partner.updateDish(USER_ID, ROLE, 11L, moveAttempt);
        assertEquals(OWN_RESTAURANT_ID, updated.restaurantId());
        assertEquals(219, updated.price());
        assertEquals("Veg Biryani", updated.name());
    }

    @Test
    void deleteDishSoftDeactivatesOwnOnly() {
        Dish foreign = dish(21L, other, "Biryani", "Other Biryani", 209);
        when(dishes.findById(21L)).thenReturn(Optional.of(foreign));

        var ex = assertThrows(ApiException.class,
                () -> partner.deleteDish(USER_ID, ROLE, 21L));
        assertEquals(403, ex.httpStatus());
        assertTrue(foreign.isAvailable());

        Dish mine = dish(11L, own, "Biryani", "Veg Biryani", 189);
        when(dishes.findById(11L)).thenReturn(Optional.of(mine));
        var deleted = partner.deleteDish(USER_ID, ROLE, 11L);
        assertFalse(deleted.available());
        assertEquals(OWN_RESTAURANT_ID, deleted.restaurantId());

        // Idempotent: deleting again returns the same soft-deleted row.
        var again = partner.deleteDish(USER_ID, ROLE, 11L);
        assertFalse(again.available());
    }
}
