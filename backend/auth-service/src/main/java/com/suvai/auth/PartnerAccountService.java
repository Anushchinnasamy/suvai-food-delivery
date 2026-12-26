package com.suvai.auth;

import com.suvai.common.error.ApiException;
import com.suvai.common.security.Role;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Partner (restaurant / delivery / admin) username-password accounts.
 *
 * Partners are provisioned by an admin with a temporary password that
 * expires after 48 hours and must be changed on first login. Customer
 * registration/login stays in {@link AuthService}; this service only
 * shares the users table, the JWT issuer and the refresh-token store.
 */
@Service
public class PartnerAccountService {

    /** Login / change-password result: fresh tokens plus the change flag. */
    public record PartnerAuthTokens(String accessToken, String refreshToken,
                                    long expiresInSeconds, AuthService.UserView user,
                                    boolean mustChangePassword) {
    }

    /** Admin-facing view of a partner account (never includes the hash). */
    public record PartnerAccount(Long id, String name, String username, String role,
                                 Long restaurantId, String riderId, boolean enabled,
                                 boolean mustChangePassword, Instant tempPasswordExpiresAt,
                                 Instant createdAt, Instant lastLoginAt,
                                 String email, String mobile,
                                 boolean deliveryProfileCreated) {
        static PartnerAccount of(UserAccount u) {
            return of(u, false);
        }

        static PartnerAccount of(UserAccount u, boolean deliveryProfileCreated) {
            return new PartnerAccount(u.getId(), u.getName(), u.getUsername(),
                    u.getRole().name(), u.getPartnerRestaurantId(), u.getRiderId(),
                    u.isEnabled(), u.isMustChangePassword(), u.getTempPasswordExpiresAt(),
                    u.getCreatedAt(), u.getLastLoginAt(), u.getEmail(), u.getMobile(),
                    deliveryProfileCreated);
        }
    }

    static final Pattern USERNAME_PATTERN = Pattern.compile("^[a-z0-9._-]{3,40}$");
    static final int MIN_PASSWORD_LENGTH = 8;
    /** BCrypt only uses the first 72 bytes; reject longer passwords. */
    static final int MAX_PASSWORD_LENGTH = 72;
    static final long TEMP_PASSWORD_TTL_HOURS = 48;

    private final UserRepository users;
    private final RefreshTokenRepository refreshTokens;
    private final JwtService jwt;
    private final OrderClient orderClient;
    private final BCryptPasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
    private final long refreshTokenDays;

    @Autowired
    public PartnerAccountService(UserRepository users,
                                 RefreshTokenRepository refreshTokens, JwtService jwt,
                                 OrderClient orderClient,
                                 @Value("${suvai.auth.jwt.refresh-token-days:30}")
                                 long refreshTokenDays) {
        this.users = users;
        this.refreshTokens = refreshTokens;
        this.jwt = jwt;
        this.orderClient = orderClient;
        this.refreshTokenDays = refreshTokenDays;
    }

    /** Test constructor: delivery auto-create returns a stub profile. */
    PartnerAccountService(UserRepository users, RefreshTokenRepository refreshTokens,
                          JwtService jwt, long refreshTokenDays) {
        this(users, refreshTokens, jwt,
                new OrderClient("http://localhost:8084", "") {
                    @Override
                    DeliveryProfile ensureDeliveryProfile(Long userId, String name,
                                                          String phone, String area,
                                                          String vehicle, String riderId) {
                        long id = riderId == null ? 9000L + userId : Long.parseLong(riderId);
                        return new DeliveryProfile(id, name, phone, area, vehicle,
                                riderId == null);
                    }
                }, refreshTokenDays);
    }

    // ------------------------------------------------------------------
    // Partner login + password change
    // ------------------------------------------------------------------

    @Transactional
    public PartnerAuthTokens partnerLogin(String username, String password) {
        String normalized = username == null ? "" : username.trim().toLowerCase(Locale.ROOT);
        UserAccount user = users.findByUsernameIgnoreCase(normalized)
                .orElseThrow(() -> ApiException.unauthorized("Invalid username or password"));
        // Generic failure for unknown user, wrong password and customer
        // accounts alike, so the endpoint reveals nothing about which
        // usernames exist or what role they hold.
        if (user.getPasswordHash() == null || password == null
                || !passwordEncoder.matches(password, user.getPasswordHash())
                || user.getRole() == Role.CUSTOMER) {
            throw ApiException.unauthorized("Invalid username or password");
        }
        if (!user.isEnabled()) {
            throw ApiException.forbidden(
                    "This account has been disabled. Contact your administrator");
        }
        if (tempPasswordExpired(user)) {
            throw ApiException.unauthorized(
                    "Your temporary password has expired. Ask your administrator to reset it");
        }
        user.setLastLoginAt(Instant.now());
        users.save(user);
        return startSession(user);
    }

    /**
     * Changes the caller's own password. {@code tokenVersionHeader} is the
     * gateway-forwarded X-Token-Version (from the JWT "tv" claim); when
     * present it must still match, so an access token issued before a
     * reset/disable cannot be used to change the password. On success all
     * existing refresh tokens are revoked and a fresh session is issued.
     */
    @Transactional
    public PartnerAuthTokens changePassword(Long userId, String tokenVersionHeader,
                                            String currentPassword, String newPassword) {
        UserAccount user = users.findById(userId)
                .orElseThrow(() -> ApiException.unauthorized("Account no longer exists"));
        if (tokenVersionHeader != null && !tokenVersionHeader.isBlank()) {
            int presented;
            try {
                presented = Integer.parseInt(tokenVersionHeader.trim());
            } catch (NumberFormatException e) {
                throw ApiException.unauthorized("Session is no longer valid. Please log in again");
            }
            if (presented != user.getTokenVersion()) {
                throw ApiException.unauthorized("Session is no longer valid. Please log in again");
            }
        }
        if (!user.isEnabled()) {
            throw ApiException.forbidden(
                    "This account has been disabled. Contact your administrator");
        }
        if (user.getPasswordHash() == null || currentPassword == null
                || !passwordEncoder.matches(currentPassword, user.getPasswordHash())) {
            throw ApiException.unauthorized("Current password is incorrect");
        }
        validatePassword(newPassword, "newPassword");
        if (newPassword.equals(currentPassword)) {
            throw ApiException.validation("New password must be different from the current password",
                    Map.of("newPassword", "Choose a password different from the current one"));
        }
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setMustChangePassword(false);
        user.setTempPasswordExpiresAt(null);
        user.incrementTokenVersion();
        user.setLastLoginAt(Instant.now());
        users.save(user);
        refreshTokens.revokeAllForUser(user.getId());
        return startSession(user);
    }

    // ------------------------------------------------------------------
    // Admin partner management (caller must be an enabled ADMIN who has
    // already replaced their own temporary password)
    // ------------------------------------------------------------------

    @Transactional(readOnly = true)
    public List<PartnerAccount> listPartners(Long callerId) {
        requireAdmin(callerId);
        return users.findByRoleNotOrderByCreatedAtDesc(Role.CUSTOMER).stream()
                .map(PartnerAccount::of)
                .toList();
    }

    @Transactional
    public PartnerAccount createPartner(Long callerId, String name, String username,
                                        String role, String temporaryPassword,
                                        Long restaurantId, String riderId,
                                        String email, String mobile) {
        return createPartner(callerId, name, username, role, temporaryPassword,
                restaurantId, riderId, email, mobile, null, null, null);
    }

    /**
     * DELIVERY without a selected riderId auto-creates the rider profile
     * in order-service (phone/area/vehicle optional, sensible defaults
     * there) and links it; a selected numeric riderId is validated and
     * linked on the order side too. RESTAURANT linking is unchanged.
     */
    @Transactional
    public PartnerAccount createPartner(Long callerId, String name, String username,
                                        String role, String temporaryPassword,
                                        Long restaurantId, String riderId,
                                        String email, String mobile,
                                        String deliveryPhone, String deliveryArea,
                                        String deliveryVehicle) {
        requireAdmin(callerId);
        String trimmedName = name == null ? "" : name.trim();
        if (trimmedName.isBlank() || trimmedName.length() > 120) {
            throw ApiException.validation("Name is required",
                    Map.of("name", "Enter the partner's name (max 120 characters)"));
        }
        String normalizedUsername = normalizeAndValidateUsername(username);
        if (users.existsByUsernameIgnoreCase(normalizedUsername)) {
            throw ApiException.conflict("An account with this username already exists");
        }
        Role partnerRole = parsePartnerRole(role);
        validatePassword(temporaryPassword, "temporaryPassword");
        Long linkedRestaurantId = null;
        String linkedRiderId = null;
        if (partnerRole == Role.RESTAURANT) {
            if (restaurantId == null || restaurantId <= 0) {
                throw ApiException.validation("Restaurant is required for restaurant accounts",
                        Map.of("restaurantId", "Select the restaurant this account manages"));
            }
            linkedRestaurantId = restaurantId;
        }
        if (partnerRole == Role.DELIVERY && riderId != null && !riderId.isBlank()) {
            if (riderId.trim().length() > 64) {
                throw ApiException.validation("Rider id is too long",
                        Map.of("riderId", "Enter the rider id this account belongs to"));
            }
            linkedRiderId = riderId.trim();
        }
        String normalizedEmail = normalizeOptionalEmail(email);
        String normalizedMobile = normalizeOptionalMobile(mobile);
        UserAccount user = UserAccount.partner(trimmedName, normalizedUsername,
                normalizedEmail, normalizedMobile,
                passwordEncoder.encode(temporaryPassword), partnerRole,
                linkedRestaurantId, linkedRiderId, generateReferralCode(trimmedName),
                tempPasswordExpiry());
        users.saveAndFlush(user);
        boolean profileCreated = false;
        if (partnerRole == Role.DELIVERY) {
            profileCreated = ensureDeliveryLink(user, deliveryPhone, deliveryArea,
                    deliveryVehicle);
        }
        return PartnerAccount.of(user, profileCreated);
    }

    /**
     * Link a DELIVERY account to its order-service rider profile,
     * auto-creating the profile when none is selected. A selected
     * numeric riderId is validated/linked in order-service; a legacy
     * non-numeric riderId is kept as-is. Returns true when a new profile
     * was created. Shared with AdminUserService.
     */
    boolean ensureDeliveryLink(UserAccount user, String deliveryPhone,
                               String deliveryArea, String deliveryVehicle) {
        String selected = user.getRiderId();
        if (selected != null && !selected.isBlank()
                && !selected.trim().matches("[0-9]+")) {
            return false; // legacy text rider id: nothing to ensure
        }
        String phone = deliveryPhone != null && !deliveryPhone.isBlank()
                ? deliveryPhone.trim() : user.getMobile();
        var profile = orderClient.ensureDeliveryProfile(user.getId(), user.getName(),
                phone, deliveryArea, deliveryVehicle,
                selected == null || selected.isBlank() ? null : selected.trim());
        user.setRiderId(String.valueOf(profile.id()));
        users.save(user);
        return profile.created();
    }

    /**
     * Service-to-service backfill (order-service first delivery load):
     * record the rider profile id on a DELIVERY account. Idempotent when
     * already linked to the same profile; a different existing link is
     * only replaced when {@code replaceStale} is set (order-service has
     * verified the old id matches no profile). Row-locked, so concurrent
     * first loads serialise. Caller must present the internal service
     * key (checked in the controller).
     */
    @Transactional
    public String linkRiderInternal(Long userId, String riderId, boolean replaceStale) {
        if (riderId == null || !riderId.trim().matches("[0-9]+")) {
            throw ApiException.validation("riderId is required",
                    Map.of("riderId", "Enter the numeric rider profile id"));
        }
        UserAccount user = users.findByIdForUpdate(userId)
                .orElseThrow(() -> ApiException.notFound("User", userId));
        if (user.getRole() != Role.DELIVERY) {
            throw ApiException.forbidden("Delivery access required");
        }
        String wanted = riderId.trim();
        String current = user.getRiderId();
        if (current == null || current.isBlank() || current.trim().equals(wanted)
                || replaceStale) {
            user.setRiderId(wanted);
            users.save(user);
            return wanted;
        }
        throw ApiException.conflict(
                "This account is already linked to another delivery profile");
    }

    @Transactional
    public PartnerAccount resetPassword(Long callerId, Long partnerId, String temporaryPassword) {
        requireAdmin(callerId);
        validatePassword(temporaryPassword, "temporaryPassword");
        UserAccount user = requirePartner(partnerId);
        user.setPasswordHash(passwordEncoder.encode(temporaryPassword));
        user.setMustChangePassword(true);
        user.setTempPasswordExpiresAt(tempPasswordExpiry());
        user.incrementTokenVersion();
        users.save(user);
        refreshTokens.revokeAllForUser(user.getId());
        return PartnerAccount.of(user);
    }

    @Transactional
    public PartnerAccount disablePartner(Long callerId, Long partnerId) {
        requireAdmin(callerId);
        if (callerId.equals(partnerId)) {
            throw ApiException.validation("You cannot disable your own account",
                    Map.of("id", "You cannot disable your own account"));
        }
        UserAccount user = requirePartner(partnerId);
        if (user.isEnabled()) {
            user.setEnabled(false);
            user.incrementTokenVersion();
            users.save(user);
            refreshTokens.revokeAllForUser(user.getId());
        }
        return PartnerAccount.of(user);
    }

    @Transactional
    public PartnerAccount enablePartner(Long callerId, Long partnerId) {
        requireAdmin(callerId);
        UserAccount user = requirePartner(partnerId);
        if (!user.isEnabled()) {
            user.setEnabled(true);
            users.save(user);
        }
        return PartnerAccount.of(user);
    }

    // ------------------------------------------------------------------
    // First-admin bootstrap (called by AdminBootstrapRunner at startup)
    // ------------------------------------------------------------------

    /**
     * Creates the first ADMIN from environment-provided credentials, but
     * only when no ADMIN exists yet. Returns true when an account was
     * created. The temporary password follows the same rules as any
     * partner account: must be changed, expires after 48 hours.
     */
    @Transactional
    public boolean bootstrapAdminIfNeeded(String username, String temporaryPassword) {
        if (users.existsByRole(Role.ADMIN)) {
            return false;
        }
        String normalizedUsername = normalizeAndValidateUsername(username);
        validatePassword(temporaryPassword, "temporaryPassword");
        if (users.existsByUsernameIgnoreCase(normalizedUsername)) {
            throw ApiException.conflict("An account with this username already exists");
        }
        UserAccount admin = UserAccount.partner("Suvai Admin", normalizedUsername,
                null, null, passwordEncoder.encode(temporaryPassword), Role.ADMIN,
                null, null, generateReferralCode("Suvai Admin"), tempPasswordExpiry());
        users.save(admin);
        return true;
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /** Package-private: shared with AdminUserService (same DB re-check). */
    UserAccount requireAdmin(Long callerId) {
        UserAccount caller = users.findById(callerId)
                .orElseThrow(() -> ApiException.unauthorized("Login required"));
        if (caller.getRole() != Role.ADMIN) {
            throw ApiException.forbidden("Admin access required");
        }
        if (!caller.isEnabled()) {
            throw ApiException.forbidden(
                    "This account has been disabled. Contact your administrator");
        }
        if (caller.isMustChangePassword()) {
            throw ApiException.forbidden(
                    "Change your temporary password before managing partner accounts");
        }
        return caller;
    }

    /** Partner targets only: customer ids are reported as not found. */
    private UserAccount requirePartner(Long partnerId) {
        UserAccount user = users.findById(partnerId)
                .orElseThrow(() -> ApiException.notFound("Partner account", partnerId));
        if (user.getRole() == Role.CUSTOMER) {
            throw ApiException.notFound("Partner account", partnerId);
        }
        return user;
    }

    private PartnerAuthTokens startSession(UserAccount user) {
        String raw = Hashes.randomToken();
        refreshTokens.save(new RefreshToken(user.getId(), UUID.randomUUID().toString(),
                Hashes.sha256(raw), Instant.now().plusSeconds(refreshTokenDays * 86400)));
        return new PartnerAuthTokens(jwt.issueAccessToken(user), raw,
                jwt.accessTokenSeconds(), AuthService.UserView.of(user),
                user.isMustChangePassword());
    }

    private static boolean tempPasswordExpired(UserAccount user) {
        return user.isMustChangePassword()
                && user.getTempPasswordExpiresAt() != null
                && user.getTempPasswordExpiresAt().isBefore(Instant.now());
    }

    static Instant tempPasswordExpiry() {
        return Instant.now().plus(TEMP_PASSWORD_TTL_HOURS, ChronoUnit.HOURS);
    }

    static String normalizeAndValidateUsername(String username) {
        String normalized = username == null ? "" : username.trim().toLowerCase(Locale.ROOT);
        if (!USERNAME_PATTERN.matcher(normalized).matches()) {
            throw ApiException.validation("Enter a valid username",
                    Map.of("username",
                            "Use 3-40 lowercase letters, numbers, dots, underscores or hyphens"));
        }
        return normalized;
    }

    private static Role parsePartnerRole(String role) {
        Role parsed = Role.fromClaim(role);
        if (parsed == null || parsed == Role.CUSTOMER) {
            throw ApiException.validation("Enter a valid partner role",
                    Map.of("role", "Role must be RESTAURANT, DELIVERY or ADMIN"));
        }
        return parsed;
    }

    static void validatePassword(String password, String field) {
        if (password == null || password.length() < MIN_PASSWORD_LENGTH) {
            throw ApiException.validation("Password is too short",
                    Map.of(field, "Password must be at least " + MIN_PASSWORD_LENGTH + " characters"));
        }
        if (password.length() > MAX_PASSWORD_LENGTH) {
            throw ApiException.validation("Password is too long",
                    Map.of(field, "Password must be at most " + MAX_PASSWORD_LENGTH + " characters"));
        }
    }

    private String normalizeOptionalEmail(String email) {
        if (email == null || email.isBlank()) {
            return null;
        }
        String normalized = email.trim().toLowerCase(Locale.ROOT);
        if (!normalized.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$") || normalized.length() > 200) {
            throw ApiException.validation("Enter a valid email address",
                    Map.of("email", "Enter a valid email address"));
        }
        if (users.existsByEmailIgnoreCase(normalized)) {
            throw ApiException.conflict("An account with this email already exists");
        }
        return normalized;
    }

    private String normalizeOptionalMobile(String mobile) {
        if (mobile == null || mobile.isBlank()) {
            return null;
        }
        if (!mobile.trim().matches("^\\+?[0-9 ]{10,15}$")) {
            throw ApiException.validation("Enter a valid mobile number",
                    Map.of("mobile", "Enter a valid mobile number"));
        }
        String normalized = AuthService.normalizeMobile(mobile);
        if (users.existsByMobile(normalized)) {
            throw ApiException.conflict("An account with this mobile number already exists");
        }
        return normalized;
    }

    String generateReferralCode(String name) {
        String base = name.replaceAll("[^A-Za-z]", "").toUpperCase(Locale.ROOT);
        if (base.length() > 6) {
            base = base.substring(0, 6);
        }
        if (base.isBlank()) {
            base = "SUVAI";
        }
        for (int i = 0; i < 20; i++) {
            String code = base + (1000 + (int) (Math.random() * 9000));
            if (!users.existsByReferralCode(code)) {
                return code;
            }
        }
        return base + UUID.randomUUID().toString().substring(0, 4).toUpperCase(Locale.ROOT);
    }
}
