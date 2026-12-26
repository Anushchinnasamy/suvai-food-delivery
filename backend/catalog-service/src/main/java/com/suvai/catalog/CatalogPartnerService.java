package com.suvai.catalog;

import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * Restaurant-partner catalog APIs: a RESTAURANT account manages exactly
 * the one catalog restaurant it is linked to in auth-service.
 *
 * <p>Access is enforced here, in the backend, on every call — never by
 * trusting ids from the request:
 * <ul>
 *   <li>missing gateway role = 401, non-RESTAURANT role = 403 (admins
 *       use the admin APIs, not these);</li>
 *   <li>the linked restaurant id is resolved server-side from
 *       auth-service's internal user view for the gateway-forwarded
 *       {@code X-User-Id}; the auth role must also be RESTAURANT and a
 *       linked restaurant id is required (403 when unlinked);</li>
 *   <li>an auth lookup failure is 503 (see {@link AuthClient}) — there
 *       is no fallback that would widen access;</li>
 *   <li>dish create/update force {@code restaurantId} to the linked
 *       restaurant, and dish update/delete reject dishes belonging to
 *       any other restaurant (403, enforced in
 *       {@link CatalogAdminService} against the stored row);</li>
 *   <li>restaurant updates ignore client-sent {@code rating},
 *       {@code ratingCount} and {@code active}: the stored values are
 *       kept server-side, so a partner can neither inflate its rating
 *       nor reactivate/deactivate itself. Name, cuisines, area/areaId,
 *       cost, delivery times, offer, pureVeg, openNow, image and
 *       distance stay editable with the same merge/validation semantics
 *       as the admin update.</li>
 * </ul>
 *
 * <p>Reads return the partner's own rows including unavailable dishes
 * (customer reads hide those). DELETE soft-deactivates a dish
 * ({@code available=false}); reactivate with PUT {@code available=true}.
 * The auth lookup runs outside any database transaction; the delegated
 * {@link CatalogAdminService} internal methods own the transactions.
 */
@Service
public class CatalogPartnerService {

    private final CatalogAdminService admin;
    private final AuthClient auth;

    public CatalogPartnerService(CatalogAdminService admin, AuthClient auth) {
        this.admin = admin;
        this.auth = auth;
    }

    /** The partner's own restaurant (AdminRestaurant view, incl. dishCount). */
    public CatalogAdminService.AdminRestaurant ownRestaurant(String userId, String role) {
        return admin.getRestaurantInternal(resolveLinkedRestaurantId(userId, role));
    }

    /**
     * Update the partner's own restaurant. Rating, ratingCount and
     * active in the request are ignored; stored values are preserved.
     */
    public CatalogAdminService.AdminRestaurant updateOwnRestaurant(
            String userId, String role, CatalogAdminService.RestaurantRequest req) {
        Long restaurantId = resolveLinkedRestaurantId(userId, role);
        return admin.updateRestaurantInternal(restaurantId, req, true);
    }

    /** Own dishes only, including unavailable ones. */
    public List<CatalogAdminService.AdminDish> listDishes(
            String userId, String role, String search, String category) {
        Long restaurantId = resolveLinkedRestaurantId(userId, role);
        return admin.listDishesInternal(search, restaurantId, category);
    }

    /** Create a dish in the linked restaurant, whatever restaurantId was sent. */
    public CatalogAdminService.AdminDish createDish(
            String userId, String role, CatalogAdminService.DishRequest req) {
        Long restaurantId = resolveLinkedRestaurantId(userId, role);
        return admin.createDishInternal(forceRestaurant(req, restaurantId));
    }

    /** Update an own dish; the restaurant can never be moved by the request. */
    public CatalogAdminService.AdminDish updateDish(
            String userId, String role, Long dishId, CatalogAdminService.DishRequest req) {
        Long restaurantId = resolveLinkedRestaurantId(userId, role);
        return admin.updateDishInternal(dishId, forceRestaurant(req, restaurantId),
                restaurantId);
    }

    /** Soft-deactivate an own dish (available=false); idempotent. */
    public CatalogAdminService.AdminDish deleteDish(String userId, String role, Long dishId) {
        Long restaurantId = resolveLinkedRestaurantId(userId, role);
        return admin.deactivateDishInternal(dishId, restaurantId);
    }

    /** Copy of the request pinned to the linked restaurant (null passes through). */
    private static CatalogAdminService.DishRequest forceRestaurant(
            CatalogAdminService.DishRequest req, Long restaurantId) {
        if (req == null) {
            return null;
        }
        return new CatalogAdminService.DishRequest(restaurantId, req.category(),
                req.name(), req.description(), req.price(), req.veg(), req.bestseller(),
                req.rating(), req.imageUrl(), req.mealTags(), req.spiceLevel(),
                req.available());
    }

    /**
     * Role-check the gateway headers, then resolve the linked catalog
     * restaurant id from auth-service. Fails closed: 401 for missing or
     * malformed identity, 403 for the wrong role or an unlinked
     * account, 503 when auth-service cannot verify the account.
     */
    private Long resolveLinkedRestaurantId(String userIdHeader, String role) {
        if (role == null || role.isBlank()) {
            throw ApiException.unauthorized("Restaurant partner login required");
        }
        if (!"RESTAURANT".equalsIgnoreCase(role.trim())) {
            throw ApiException.forbidden("Restaurant partner access required");
        }
        if (userIdHeader == null || userIdHeader.isBlank()) {
            throw ApiException.unauthorized("Restaurant partner login required");
        }
        final Long userId;
        try {
            userId = Long.parseLong(userIdHeader.trim());
        } catch (NumberFormatException e) {
            throw ApiException.unauthorized("Restaurant partner login required");
        }
        AuthClient.User user = auth.user(userId);
        if (user == null || (user.id() != null && !user.id().equals(userId))) {
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                    "Could not verify your restaurant account right now. Please try again");
        }
        if (user.role() == null || !"RESTAURANT".equalsIgnoreCase(user.role().trim())) {
            throw ApiException.forbidden("Restaurant partner access required");
        }
        if (user.restaurantId() == null || user.restaurantId() <= 0) {
            throw ApiException.forbidden(
                    "No restaurant is linked to this partner account");
        }
        return user.restaurantId();
    }
}
