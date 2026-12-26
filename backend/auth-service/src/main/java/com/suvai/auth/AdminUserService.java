package com.suvai.auth;

import com.suvai.common.error.ApiException;
import com.suvai.common.security.Role;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Admin user management over the shared users table (all roles), plus the
 * caller's own profile update.
 *
 * Every admin operation re-checks the caller in the database via
 * {@link PartnerAccountService#requireAdmin(Long)}: the caller must be an
 * enabled ADMIN who has already replaced their temporary password. The
 * gateway-forwarded X-User-Id only identifies the caller; it is never
 * trusted for the role itself.
 *
 * Password semantics:
 * <ul>
 *   <li>Partner/admin accounts are created (and reset) with a temporary
 *       password: BCrypt-hashed, mustChangePassword set, expires after
 *       48 hours (see {@link PartnerAccountService}).</li>
 *   <li>A customer created by an admin may be given an initial password
 *       in the same {@code temporaryPassword} field, but it is NOT a
 *       forced-change temporary password: mustChangePassword stays false
 *       and no expiry is set, because customer login (OTP / mobile +
 *       password) has no forced-change gate. Without a password the
 *       customer simply logs in by OTP.</li>
 *   <li>Resetting a customer's password does set mustChangePassword and
 *       the 48-hour expiry (visible in AdminUser/UserView). Partner login
 *       stays blocked for customers regardless of the flag; customer
 *       password/OTP login is not gated by it, while refresh-token
 *       rotation does enforce the expiry, so after 48 hours the customer
 *       must log in again (the password itself still works).</li>
 * </ul>
 *
 * Responses never include password hashes.
 */
@Service
public class AdminUserService {

    /** Admin-facing view of any user account (never includes the hash). */
    public record AdminUser(Long id, String name, String email, String mobile,
                            String role, String username, Long restaurantId,
                            String riderId, boolean enabled, boolean verified,
                            boolean mustChangePassword, Instant createdAt,
                            Instant lastLoginAt, boolean deliveryProfileCreated) {
        static AdminUser of(UserAccount u) {
            return of(u, false);
        }

        static AdminUser of(UserAccount u, boolean deliveryProfileCreated) {
            return new AdminUser(u.getId(), u.getName(), u.getEmail(), u.getMobile(),
                    u.getRole().name(), u.getUsername(), u.getPartnerRestaurantId(),
                    u.getRiderId(), u.isEnabled(), u.isVerified(),
                    u.isMustChangePassword(), u.getCreatedAt(), u.getLastLoginAt(),
                    deliveryProfileCreated);
        }
    }

    private final UserRepository users;
    private final RefreshTokenRepository refreshTokens;
    private final PartnerAccountService partners;
    private final BCryptPasswordEncoder passwordEncoder = new BCryptPasswordEncoder();

    public AdminUserService(UserRepository users, RefreshTokenRepository refreshTokens,
                            PartnerAccountService partners) {
        this.users = users;
        this.refreshTokens = refreshTokens;
        this.partners = partners;
    }

    // ------------------------------------------------------------------
    // Admin: list / create
    // ------------------------------------------------------------------

    /**
     * Lists users newest first, optionally filtered by exact role and/or
     * a case-insensitive substring search over name, email, mobile and
     * username. Blank search/role means "no filter"; an unknown role is
     * a validation error rather than a silently empty list.
     */
    @Transactional(readOnly = true)
    public List<AdminUser> listUsers(Long callerId, String search, String role) {
        partners.requireAdmin(callerId);
        Role roleFilter = null;
        if (role != null && !role.isBlank()) {
            roleFilter = Role.fromClaim(role);
            if (roleFilter == null) {
                throw ApiException.validation("Enter a valid role",
                        Map.of("role", "Role must be CUSTOMER, RESTAURANT, DELIVERY or ADMIN"));
            }
        }
        List<UserAccount> found = roleFilter == null
                ? users.findAllByOrderByCreatedAtDesc()
                : users.findByRoleOrderByCreatedAtDesc(roleFilter);
        String needle = search == null ? "" : search.trim().toLowerCase(Locale.ROOT);
        return found.stream()
                .filter(u -> needle.isEmpty() || matchesSearch(u, needle))
                .map(AdminUser::of)
                .toList();
    }

    /**
     * Creates a user of any role. CUSTOMER requires a unique email and
     * mobile and starts verified/enabled; username and partner links are
     * irrelevant for customers and are cleared. RESTAURANT / DELIVERY /
     * ADMIN require a unique username and a temporary password (forced
     * change, 48-hour expiry); RESTAURANT also requires restaurantId,
     * DELIVERY auto-creates a rider profile when no riderId is selected,
     * and links that do not apply to the
     * role are cleared. Email/mobile are optional for partner roles but
     * must be valid and unique when supplied.
     */
    @Transactional
    public AdminUser createUser(Long callerId, String name, String email, String mobile,
                                String role, String username, String temporaryPassword,
                                Long restaurantId, String riderId) {
        return createUser(callerId, name, email, mobile, role, username,
                temporaryPassword, restaurantId, riderId, null, null, null);
    }

    /** As above, with optional auto-created delivery profile fields. */
    @Transactional
    public AdminUser createUser(Long callerId, String name, String email, String mobile,
                                String role, String username, String temporaryPassword,
                                Long restaurantId, String riderId,
                                String deliveryPhone, String deliveryArea,
                                String deliveryVehicle) {
        partners.requireAdmin(callerId);
        String trimmedName = validateName(name);
        Role newRole = parseRole(role);
        if (newRole == Role.CUSTOMER) {
            String normalizedEmail = normalizeEmail(email, null, true);
            String normalizedMobile = normalizeMobile(mobile, null, true);
            String passwordHash = null;
            if (temporaryPassword != null && !temporaryPassword.isBlank()) {
                PartnerAccountService.validatePassword(temporaryPassword, "temporaryPassword");
                passwordHash = passwordEncoder.encode(temporaryPassword);
            }
            UserAccount user = new UserAccount(trimmedName, normalizedEmail, normalizedMobile,
                    passwordHash, partners.generateReferralCode(trimmedName), null);
            // Admin-created customers are verified and enabled, with no
            // forced password change (see class javadoc).
            user.setVerified(true);
            users.save(user);
            return AdminUser.of(user);
        }
        String normalizedUsername = normalizeUsername(username, null);
        PartnerAccountService.validatePassword(temporaryPassword, "temporaryPassword");
        Long linkedRestaurantId = requireRestaurantLink(newRole, restaurantId);
        String linkedRiderId = requireRiderLink(newRole, riderId);
        String normalizedEmail = normalizeEmail(email, null, false);
        String normalizedMobile = normalizeMobile(mobile, null, false);
        UserAccount user = UserAccount.partner(trimmedName, normalizedUsername,
                normalizedEmail, normalizedMobile,
                passwordEncoder.encode(temporaryPassword), newRole,
                linkedRestaurantId, linkedRiderId,
                partners.generateReferralCode(trimmedName),
                PartnerAccountService.tempPasswordExpiry());
        users.saveAndFlush(user);
        boolean profileCreated = newRole == Role.DELIVERY
                && partners.ensureDeliveryLink(user, deliveryPhone, deliveryArea,
                        deliveryVehicle);
        return AdminUser.of(user, profileCreated);
    }

    // ------------------------------------------------------------------
    // Admin: edit / deactivate / reset password
    // ------------------------------------------------------------------

    /**
     * Edits a user, including role transitions. Null fields keep their
     * current value; a blank email/mobile/username clears it (then the
     * role rules below apply). After resolving the new state:
     * CUSTOMER requires email + mobile and has username/links cleared;
     * partner roles require a username, RESTAURANT a restaurantId and
     * DELIVERY an existing or auto-created rider profile, with
     * inapplicable links cleared. Email, mobile
     * and username must stay unique excluding the edited user.
     *
     * The caller cannot disable or demote themselves, and the last
     * enabled ADMIN cannot be disabled or demoted. A role change or a
     * disable bumps tokenVersion once and revokes all refresh tokens, so
     * the account must log in again with its new role/state. Any role
     * change that lands on a partner/admin role treats the existing
     * password as temporary (must change within 48 hours; if the account
     * has no password yet, an admin reset is needed before partner
     * login). Moving to CUSTOMER clears any pending forced change.
     */
    @Transactional
    public AdminUser updateUser(Long callerId, Long userId, String name, String email,
                                String mobile, String role, String username,
                                Long restaurantId, String riderId, Boolean enabled) {
        return updateUser(callerId, userId, name, email, mobile, role, username,
                restaurantId, riderId, enabled, null, null, null);
    }

    /** As above; landing on DELIVERY with no rider link auto-creates one. */
    @Transactional
    public AdminUser updateUser(Long callerId, Long userId, String name, String email,
                                String mobile, String role, String username,
                                Long restaurantId, String riderId, Boolean enabled,
                                String deliveryPhone, String deliveryArea,
                                String deliveryVehicle) {
        partners.requireAdmin(callerId);
        UserAccount user = requireUser(userId);
        Role newRole = role == null ? user.getRole() : parseRole(role);
        boolean newEnabled = enabled == null ? user.isEnabled() : enabled;

        if (callerId.equals(userId)) {
            if (!newEnabled) {
                throw ApiException.validation("You cannot disable your own account",
                        Map.of("enabled", "You cannot disable your own account"));
            }
            if (newRole != Role.ADMIN) {
                throw ApiException.validation("You cannot change your own role",
                        Map.of("role", "You cannot demote your own account"));
            }
        }
        if (user.getRole() == Role.ADMIN && user.isEnabled()
                && (newRole != Role.ADMIN || !newEnabled)
                && users.countByRoleAndEnabledTrue(Role.ADMIN) <= 1) {
            throw ApiException.validation(
                    "The last enabled admin cannot be disabled or demoted",
                    Map.of("role", "Promote another admin first"));
        }

        String newName = name == null ? user.getName() : validateName(name);
        boolean customer = newRole == Role.CUSTOMER;
        String newEmail = normalizeEmail(email == null ? user.getEmail() : email,
                userId, customer);
        String newMobile = normalizeMobile(mobile == null ? user.getMobile() : mobile,
                userId, customer);
        String newUsername = customer ? null
                : normalizeUsername(username == null ? user.getUsername() : username, userId);
        Long newRestaurantId = requireRestaurantLink(newRole,
                restaurantId == null ? user.getPartnerRestaurantId() : restaurantId);
        String newRiderId = requireRiderLink(newRole,
                riderId == null ? user.getRiderId() : riderId);

        boolean roleChanged = newRole != user.getRole();
        boolean riderLinkChanged = newRiderId == null
                ? user.getRiderId() != null && !user.getRiderId().isBlank()
                : !newRiderId.equals(user.getRiderId());
        boolean disabling = user.isEnabled() && !newEnabled;

        user.setName(newName);
        user.setEmail(newEmail);
        user.setMobile(newMobile);
        user.setRole(newRole);
        user.setUsername(newUsername);
        user.setPartnerRestaurantId(newRestaurantId);
        user.setRiderId(newRiderId);
        user.setEnabled(newEnabled);
        if (customer && roleChanged) {
            // Only the transition clears a pending forced change; an
            // unrelated edit of a customer must not undo an admin reset.
            user.setMustChangePassword(false);
            user.setTempPasswordExpiresAt(null);
        } else if (!customer && roleChanged) {
            // Privilege change: the existing password becomes temporary.
            user.setMustChangePassword(true);
            user.setTempPasswordExpiresAt(PartnerAccountService.tempPasswordExpiry());
        }
        if (roleChanged || disabling) {
            user.incrementTokenVersion();
        }
        users.saveAndFlush(user);
        boolean profileCreated = newRole == Role.DELIVERY
                && (roleChanged || riderLinkChanged
                        || user.getRiderId() == null || user.getRiderId().isBlank())
                && partners.ensureDeliveryLink(user, deliveryPhone, deliveryArea,
                        deliveryVehicle);
        if (roleChanged || disabling) {
            refreshTokens.revokeAllForUser(user.getId());
        }
        return AdminUser.of(user, profileCreated);
    }

    /**
     * Safely deactivates a user (DELETE): enabled=false, tokenVersion
     * bumped, all refresh tokens revoked. The row is kept. Deactivating
     * an already-disabled user is an idempotent no-op. The caller cannot
     * deactivate themselves, and the last enabled ADMIN cannot be
     * deactivated.
     */
    @Transactional
    public AdminUser deactivateUser(Long callerId, Long userId) {
        partners.requireAdmin(callerId);
        if (callerId.equals(userId)) {
            throw ApiException.validation("You cannot deactivate your own account",
                    Map.of("id", "You cannot deactivate your own account"));
        }
        UserAccount user = requireUser(userId);
        if (!user.isEnabled()) {
            return AdminUser.of(user);
        }
        if (user.getRole() == Role.ADMIN
                && users.countByRoleAndEnabledTrue(Role.ADMIN) <= 1) {
            throw ApiException.validation(
                    "The last enabled admin cannot be deactivated",
                    Map.of("id", "Promote another admin first"));
        }
        user.setEnabled(false);
        user.incrementTokenVersion();
        users.save(user);
        refreshTokens.revokeAllForUser(user.getId());
        return AdminUser.of(user);
    }

    /**
     * Resets any user's password to an admin-supplied temporary password
     * (BCrypt, mustChangePassword, 48-hour expiry, tokenVersion bumped,
     * refresh tokens revoked). See the class javadoc for what the flag
     * means for CUSTOMER accounts. An admin may reset their own password;
     * they must then change it before managing users again.
     */
    @Transactional
    public AdminUser resetPassword(Long callerId, Long userId, String temporaryPassword) {
        partners.requireAdmin(callerId);
        PartnerAccountService.validatePassword(temporaryPassword, "temporaryPassword");
        UserAccount user = requireUser(userId);
        user.setPasswordHash(passwordEncoder.encode(temporaryPassword));
        user.setMustChangePassword(true);
        user.setTempPasswordExpiresAt(PartnerAccountService.tempPasswordExpiry());
        user.incrementTokenVersion();
        users.save(user);
        refreshTokens.revokeAllForUser(user.getId());
        return AdminUser.of(user);
    }

    // ------------------------------------------------------------------
    // Own profile
    // ------------------------------------------------------------------

    /**
     * Updates the caller's own name/email/mobile. Null fields keep their
     * current value; blank email/mobile clears it for partner roles but
     * is rejected for customers (email and mobile are their login
     * identity). Email and mobile must stay unique excluding the caller.
     * Changing a customer's mobile changes their login mobile.
     */
    @Transactional
    public AuthService.UserView updateOwnProfile(Long callerId, String name,
                                                 String email, String mobile) {
        UserAccount user = users.findById(callerId)
                .orElseThrow(() -> ApiException.unauthorized("Login required"));
        if (!user.isEnabled()) {
            throw ApiException.forbidden(
                    "This account has been disabled. Contact your administrator");
        }
        boolean customer = user.getRole() == Role.CUSTOMER;
        if (name != null) {
            user.setName(validateName(name));
        }
        if (email != null) {
            user.setEmail(normalizeEmail(email, callerId, customer));
        }
        if (mobile != null) {
            user.setMobile(normalizeMobile(mobile, callerId, customer));
        }
        users.save(user);
        return AuthService.UserView.of(user);
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    private UserAccount requireUser(Long userId) {
        return users.findById(userId)
                .orElseThrow(() -> ApiException.notFound("User", userId));
    }

    private static boolean matchesSearch(UserAccount u, String needle) {
        return contains(u.getName(), needle) || contains(u.getEmail(), needle)
                || contains(u.getMobile(), needle) || contains(u.getUsername(), needle);
    }

    private static boolean contains(String value, String needle) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(needle);
    }

    private static String validateName(String name) {
        String trimmed = name == null ? "" : name.trim();
        if (trimmed.isBlank() || trimmed.length() > 120) {
            throw ApiException.validation("Name is required",
                    Map.of("name", "Enter the user's name (max 120 characters)"));
        }
        return trimmed;
    }

    private static Role parseRole(String role) {
        Role parsed = Role.fromClaim(role);
        if (parsed == null) {
            throw ApiException.validation("Enter a valid role",
                    Map.of("role", "Role must be CUSTOMER, RESTAURANT, DELIVERY or ADMIN"));
        }
        return parsed;
    }

    /** Restaurant link: required for RESTAURANT, cleared for every other role. */
    private static Long requireRestaurantLink(Role role, Long restaurantId) {
        if (role != Role.RESTAURANT) {
            return null;
        }
        if (restaurantId == null || restaurantId <= 0) {
            throw ApiException.validation("Restaurant is required for restaurant accounts",
                    Map.of("restaurantId", "Select the restaurant this account manages"));
        }
        return restaurantId;
    }

    /**
     * Rider link: optional for DELIVERY (blank auto-creates a profile in
     * order-service), cleared for every other role.
     */
    private static String requireRiderLink(Role role, String riderId) {
        if (role != Role.DELIVERY || riderId == null || riderId.isBlank()) {
            return null;
        }
        if (riderId.trim().length() > 64) {
            throw ApiException.validation("Rider id is too long",
                    Map.of("riderId", "Enter the rider id this account belongs to"));
        }
        return riderId.trim();
    }

    private String normalizeUsername(String username, Long excludeUserId) {
        String normalized = PartnerAccountService.normalizeAndValidateUsername(username);
        users.findByUsernameIgnoreCase(normalized)
                .filter(other -> !other.getId().equals(excludeUserId))
                .ifPresent(other -> {
                    throw ApiException.conflict("An account with this username already exists");
                });
        return normalized;
    }

    private String normalizeEmail(String email, Long excludeUserId, boolean required) {
        if (email == null || email.isBlank()) {
            if (required) {
                throw ApiException.validation("Email is required",
                        Map.of("email", "Enter a valid email address"));
            }
            return null;
        }
        String normalized = email.trim().toLowerCase(Locale.ROOT);
        if (!normalized.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$") || normalized.length() > 200) {
            throw ApiException.validation("Enter a valid email address",
                    Map.of("email", "Enter a valid email address"));
        }
        users.findByEmailIgnoreCase(normalized)
                .filter(other -> !other.getId().equals(excludeUserId))
                .ifPresent(other -> {
                    throw ApiException.conflict("An account with this email already exists");
                });
        return normalized;
    }

    private String normalizeMobile(String mobile, Long excludeUserId, boolean required) {
        if (mobile == null || mobile.isBlank()) {
            if (required) {
                throw ApiException.validation("Mobile number is required",
                        Map.of("mobile", "Enter a valid mobile number"));
            }
            return null;
        }
        if (!mobile.trim().matches("^\\+?[0-9 ]{10,15}$")) {
            throw ApiException.validation("Enter a valid mobile number",
                    Map.of("mobile", "Enter a valid mobile number"));
        }
        String normalized = AuthService.normalizeMobile(mobile);
        users.findByMobile(normalized)
                .filter(other -> !other.getId().equals(excludeUserId))
                .ifPresent(other -> {
                    throw ApiException.conflict(
                            "An account with this mobile number already exists");
                });
        return normalized;
    }
}
