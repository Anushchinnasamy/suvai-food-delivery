package com.suvai.auth;

import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Admin user management (all roles) and own-profile update.
 *
 * None of these paths are public at the gateway, so every call needs a
 * valid JWT and arrives with the gateway-forwarded X-User-Id. Admin
 * routes additionally re-check in {@link AdminUserService} that the
 * caller is an enabled ADMIN who has changed their temporary password.
 *
 * Request fields are validated in the service rather than with bean
 * validation, because most rules are conditional on the role (e.g. a
 * customer needs email + mobile, a partner needs username + temporary
 * password). Errors use the shared envelope with per-field details.
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AdminUserController {

    public record CreateUserRequest(String name, String email, String mobile,
                                    String role, String username,
                                    String temporaryPassword, Long restaurantId,
                                    String riderId, String deliveryPhone,
                                    String deliveryArea, String deliveryVehicle) {
    }

    /** Null fields keep their current value; see AdminUserService.updateUser. */
    public record UpdateUserRequest(String name, String email, String mobile,
                                    String role, String username, Long restaurantId,
                                    String riderId, Boolean enabled,
                                    String deliveryPhone, String deliveryArea,
                                    String deliveryVehicle) {
    }

    public record ResetPasswordRequest(String temporaryPassword) {
    }

    public record UpdateProfileRequest(String name, String email, String mobile) {
    }

    private final AdminUserService adminUsers;

    public AdminUserController(AdminUserService adminUsers) {
        this.adminUsers = adminUsers;
    }

    @GetMapping("/admin/users")
    public ApiResponse<List<AdminUserService.AdminUser>> listUsers(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String role,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(adminUsers.listUsers(parseUserId(userId), search, role),
                cid(correlationId));
    }

    @PostMapping("/admin/users")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<AdminUserService.AdminUser> createUser(
            @RequestBody(required = false) CreateUserRequest request,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        CreateUserRequest body = request == null
                ? new CreateUserRequest(null, null, null, null, null, null, null, null, null, null, null)
                : request;
        return ApiResponse.ok(adminUsers.createUser(parseUserId(userId), body.name(),
                body.email(), body.mobile(), body.role(), body.username(),
                body.temporaryPassword(), body.restaurantId(), body.riderId(),
                body.deliveryPhone(), body.deliveryArea(), body.deliveryVehicle()),
                cid(correlationId));
    }

    @PutMapping("/admin/users/{id}")
    public ApiResponse<AdminUserService.AdminUser> updateUser(
            @PathVariable Long id,
            @RequestBody(required = false) UpdateUserRequest request,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        UpdateUserRequest body = request == null
                ? new UpdateUserRequest(null, null, null, null, null, null, null, null, null, null, null)
                : request;
        return ApiResponse.ok(adminUsers.updateUser(parseUserId(userId), id, body.name(),
                body.email(), body.mobile(), body.role(), body.username(),
                body.restaurantId(), body.riderId(), body.enabled(),
                body.deliveryPhone(), body.deliveryArea(), body.deliveryVehicle()),
                cid(correlationId));
    }

    /** Safely deactivates the user (the row is kept); returns the AdminUser. */
    @DeleteMapping("/admin/users/{id}")
    public ApiResponse<AdminUserService.AdminUser> deactivateUser(
            @PathVariable Long id,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(adminUsers.deactivateUser(parseUserId(userId), id),
                cid(correlationId));
    }

    @PostMapping("/admin/users/{id}/reset-password")
    public ApiResponse<AdminUserService.AdminUser> resetPassword(
            @PathVariable Long id,
            @RequestBody(required = false) ResetPasswordRequest request,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(adminUsers.resetPassword(parseUserId(userId), id,
                request == null ? null : request.temporaryPassword()),
                cid(correlationId));
    }

    @PutMapping("/me")
    public ApiResponse<AuthService.UserView> updateOwnProfile(
            @RequestBody(required = false) UpdateProfileRequest request,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        UpdateProfileRequest body = request == null
                ? new UpdateProfileRequest(null, null, null) : request;
        return ApiResponse.ok(adminUsers.updateOwnProfile(parseUserId(userId), body.name(),
                body.email(), body.mobile()), cid(correlationId));
    }

    private static Long parseUserId(String userId) {
        if (userId == null || userId.isBlank()) {
            throw ApiException.unauthorized("Login required");
        }
        try {
            return Long.parseLong(userId.trim());
        } catch (NumberFormatException e) {
            throw ApiException.unauthorized("Login required");
        }
    }

    private static String cid(String correlationId) {
        return CorrelationIds.sanitizeOrGenerate(correlationId);
    }
}
