package com.suvai.auth;

import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Partner username-password APIs. Only POST /partner/login is public at
 * the gateway; every other route needs a valid JWT, and the gateway
 * forwards X-User-Id / X-Token-Version from its claims. Admin routes
 * re-check the caller's role in the service (never trust the header
 * role alone).
 */
@RestController
@RequestMapping("/api/v1/auth")
public class PartnerController {

    public record PartnerLoginRequest(@NotBlank String username,
                                      @NotBlank String password) {
    }

    public record ChangePasswordRequest(@NotBlank String currentPassword,
                                        @NotBlank String newPassword) {
    }

    public record CreatePartnerRequest(
            @NotBlank @Size(min = 2, max = 120) String name,
            @NotBlank String username,
            @NotBlank String role,
            @NotBlank String temporaryPassword,
            Long restaurantId,
            String riderId,
            @Email String email,
            @Pattern(regexp = "^\\+?[0-9 ]{10,15}$",
                    message = "Enter a valid mobile number") String mobile,
            String deliveryPhone, String deliveryArea, String deliveryVehicle) {
    }

    public record ResetPasswordRequest(@NotBlank String temporaryPassword) {
    }

    private final PartnerAccountService partners;

    public PartnerController(PartnerAccountService partners) {
        this.partners = partners;
    }

    @PostMapping("/partner/login")
    public ApiResponse<PartnerAccountService.PartnerAuthTokens> partnerLogin(
            @Valid @RequestBody PartnerLoginRequest request,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(partners.partnerLogin(request.username(), request.password()),
                cid(correlationId));
    }

    @PostMapping("/change-password")
    public ApiResponse<PartnerAccountService.PartnerAuthTokens> changePassword(
            @Valid @RequestBody ChangePasswordRequest request,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.TOKEN_VERSION_HEADER, required = false)
            String tokenVersion,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(partners.changePassword(parseUserId(userId), tokenVersion,
                request.currentPassword(), request.newPassword()), cid(correlationId));
    }

    @GetMapping("/admin/partners")
    public ApiResponse<List<PartnerAccountService.PartnerAccount>> listPartners(
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(partners.listPartners(parseUserId(userId)), cid(correlationId));
    }

    @PostMapping("/admin/partners")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<PartnerAccountService.PartnerAccount> createPartner(
            @Valid @RequestBody CreatePartnerRequest request,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(partners.createPartner(parseUserId(userId), request.name(),
                request.username(), request.role(), request.temporaryPassword(),
                request.restaurantId(), request.riderId(), request.email(), request.mobile(),
                request.deliveryPhone(), request.deliveryArea(), request.deliveryVehicle()),
                cid(correlationId));
    }

    @PostMapping("/admin/partners/{id}/reset-password")
    public ApiResponse<PartnerAccountService.PartnerAccount> resetPassword(
            @PathVariable Long id,
            @Valid @RequestBody ResetPasswordRequest request,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(partners.resetPassword(parseUserId(userId), id,
                request.temporaryPassword()), cid(correlationId));
    }

    @PostMapping("/admin/partners/{id}/disable")
    public ApiResponse<PartnerAccountService.PartnerAccount> disablePartner(
            @PathVariable Long id,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(partners.disablePartner(parseUserId(userId), id),
                cid(correlationId));
    }

    @PostMapping("/admin/partners/{id}/enable")
    public ApiResponse<PartnerAccountService.PartnerAccount> enablePartner(
            @PathVariable Long id,
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(partners.enablePartner(parseUserId(userId), id),
                cid(correlationId));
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
