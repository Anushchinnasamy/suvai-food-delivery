package com.suvai.catalog;

import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Restaurant-partner catalog APIs, scoped to the restaurant linked to
 * the caller's account. The gateway requires a JWT for these paths and
 * forwards the token subject/role as X-User-Id / X-User-Role, stripping
 * any client-sent identity headers; CatalogPartnerService still
 * role-checks RESTAURANT and resolves ownership server-side on every
 * endpoint. DELETE soft-deactivates the dish and returns the row.
 */
@RestController
@RequestMapping("/api/v1/catalog/partner")
public class CatalogPartnerController {

    private final CatalogPartnerService partner;

    public CatalogPartnerController(CatalogPartnerService partner) {
        this.partner = partner;
    }

    @GetMapping("/restaurant")
    public ApiResponse<CatalogAdminService.AdminRestaurant> restaurant(
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(partner.ownRestaurant(userId, role),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @PutMapping("/restaurant")
    public ApiResponse<CatalogAdminService.AdminRestaurant> updateRestaurant(
            @RequestBody CatalogAdminService.RestaurantRequest request,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(partner.updateOwnRestaurant(userId, role, request),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @GetMapping("/dishes")
    public ApiResponse<List<CatalogAdminService.AdminDish>> dishes(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String category,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(partner.listDishes(userId, role, search, category),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @PostMapping("/dishes")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<CatalogAdminService.AdminDish> createDish(
            @RequestBody CatalogAdminService.DishRequest request,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(partner.createDish(userId, role, request),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @PutMapping("/dishes/{id}")
    public ApiResponse<CatalogAdminService.AdminDish> updateDish(
            @PathVariable Long id,
            @RequestBody CatalogAdminService.DishRequest request,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(partner.updateDish(userId, role, id, request),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @DeleteMapping("/dishes/{id}")
    public ApiResponse<CatalogAdminService.AdminDish> deleteDish(
            @PathVariable Long id,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(partner.deleteDish(userId, role, id),
                CorrelationIds.sanitizeOrGenerate(cid));
    }
}
