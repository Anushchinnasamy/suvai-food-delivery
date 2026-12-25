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

/**
 * Auth APIs. Paths match the gateway's public-path list exactly:
 * POST /api/v1/auth/register, /login, /refresh, /otp/request, /otp/verify
 * are public; /me and /logout require a valid JWT (gateway forwards
 * X-User-Id after validating it).
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    public record RegisterRequest(
            @NotBlank @Size(min = 2, max = 120) String name,
            @NotBlank @Email String email,
            @NotBlank @Pattern(regexp = "^\\+?[0-9 ]{10,15}$", message = "Enter a valid mobile number") String mobile,
            String referralCode,
            @Size(min = 6, max = 72, message = "Password must be at least 6 characters") String password) {
    }

    public record OtpRequest(
            @NotBlank @Pattern(regexp = "^\\+?[0-9 ]{10,15}$", message = "Enter a valid mobile number") String mobile) {
    }

    public record OtpVerifyRequest(@NotBlank String mobile,
                                   @NotBlank @Pattern(regexp = "^[0-9]{6}$", message = "OTP must be 6 digits") String code) {
    }

    public record LoginRequest(@NotBlank String mobile, @NotBlank String password) {
    }

    public record RefreshRequest(@NotBlank String refreshToken) {
    }

    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public ApiResponse<AuthService.OtpIssued> register(
            @Valid @RequestBody RegisterRequest request,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(auth.register(request.name(), request.email(), request.mobile(),
                request.referralCode(), request.password()), cid(correlationId));
    }

    @PostMapping("/otp/request")
    public ApiResponse<AuthService.OtpIssued> requestOtp(
            @Valid @RequestBody OtpRequest request,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(auth.requestOtp(request.mobile()), cid(correlationId));
    }

    @PostMapping("/otp/verify")
    public ApiResponse<AuthService.AuthTokens> verifyOtp(
            @Valid @RequestBody OtpVerifyRequest request,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(auth.verifyOtp(request.mobile(), request.code()), cid(correlationId));
    }

    @PostMapping("/login")
    public ApiResponse<AuthService.AuthTokens> login(
            @Valid @RequestBody LoginRequest request,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(auth.loginWithPassword(request.mobile(), request.password()),
                cid(correlationId));
    }

    @PostMapping("/refresh")
    public ApiResponse<AuthService.AuthTokens> refresh(
            @Valid @RequestBody RefreshRequest request,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(auth.refresh(request.refreshToken()), cid(correlationId));
    }

    @PostMapping("/logout")
    public ApiResponse<String> logout(
            @Valid @RequestBody RefreshRequest request,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        auth.logout(request.refreshToken());
        return ApiResponse.ok("Logged out", cid(correlationId));
    }

    @GetMapping("/me")
    public ApiResponse<AuthService.UserView> me(
            @RequestHeader(value = CorrelationIds.USER_ID_HEADER, required = false) String userId,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        if (userId == null) {
            throw ApiException.unauthorized("Login required");
        }
        return ApiResponse.ok(auth.me(Long.parseLong(userId)), cid(correlationId));
    }

    /** Service-to-service identity lookups (profile-service referrals). Not public at the gateway. */
    @GetMapping("/internal/users/{id}")
    public ApiResponse<AuthService.InternalUserView> internalUser(
            @PathVariable Long id,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(auth.internalUser(id), cid(correlationId));
    }

    public record UpdateUserRequest(String name, String email) {
    }

    /** Service-to-service profile update (profile-service Edit Profile). Not public at the gateway. */
    @PutMapping("/internal/users/{id}")
    public ApiResponse<AuthService.InternalUserView> internalUpdateUser(
            @PathVariable Long id,
            @RequestBody UpdateUserRequest request,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(auth.updateInternalUser(id,
                request == null ? null : request.name(),
                request == null ? null : request.email()), cid(correlationId));
    }

    @GetMapping("/internal/by-referral-code/{code}")
    public ApiResponse<AuthService.InternalUserView> internalByReferralCode(
            @PathVariable String code,
            @RequestHeader(value = CorrelationIds.HEADER, required = false) String correlationId) {
        return ApiResponse.ok(auth.internalByReferralCode(code), cid(correlationId));
    }

    private static String cid(String correlationId) {
        return CorrelationIds.sanitizeOrGenerate(correlationId);
    }
}
