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
 * Catalog admin APIs. The gateway requires a JWT for /admin/ paths
 * (public catalog GETs exclude them) and forwards the token role as
 * X-User-Role, stripping any client-sent identity headers;
 * CatalogAdminService still role-checks ADMIN on every endpoint.
 * DELETE endpoints soft-deactivate and return the updated row.
 */
@RestController
@RequestMapping("/api/v1/catalog/admin")
public class CatalogAdminController {

    private final CatalogAdminService admin;

    public CatalogAdminController(CatalogAdminService admin) {
        this.admin = admin;
    }

    @GetMapping("/restaurants")
    public ApiResponse<List<CatalogAdminService.AdminRestaurant>> restaurants(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String area,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(admin.listRestaurants(role, search, area),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @PostMapping("/restaurants")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<CatalogAdminService.AdminRestaurant> createRestaurant(
            @RequestBody CatalogAdminService.RestaurantRequest request,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(admin.createRestaurant(role, request),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @PutMapping("/restaurants/{id}")
    public ApiResponse<CatalogAdminService.AdminRestaurant> updateRestaurant(
            @PathVariable Long id,
            @RequestBody CatalogAdminService.RestaurantRequest request,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(admin.updateRestaurant(role, id, request),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @DeleteMapping("/restaurants/{id}")
    public ApiResponse<CatalogAdminService.AdminRestaurant> deactivateRestaurant(
            @PathVariable Long id,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(admin.deactivateRestaurant(role, id),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @GetMapping("/dishes")
    public ApiResponse<List<CatalogAdminService.AdminDish>> dishes(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Long restaurantId,
            @RequestParam(required = false) String category,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(admin.listDishes(role, search, restaurantId, category),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @PostMapping("/dishes")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<CatalogAdminService.AdminDish> createDish(
            @RequestBody CatalogAdminService.DishRequest request,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(admin.createDish(role, request),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @PutMapping("/dishes/{id}")
    public ApiResponse<CatalogAdminService.AdminDish> updateDish(
            @PathVariable Long id,
            @RequestBody CatalogAdminService.DishRequest request,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(admin.updateDish(role, id, request),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @DeleteMapping("/dishes/{id}")
    public ApiResponse<CatalogAdminService.AdminDish> deactivateDish(
            @PathVariable Long id,
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(admin.deactivateDish(role, id),
                CorrelationIds.sanitizeOrGenerate(cid));
    }

    @GetMapping("/stats")
    public ApiResponse<CatalogAdminService.AdminStats> stats(
            @RequestHeader(value = CorrelationIds.USER_ROLE_HEADER, required = false) String role,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String cid) {
        return ApiResponse.ok(admin.stats(role),
                CorrelationIds.sanitizeOrGenerate(cid));
    }
}
