package com.suvai.auth;

import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Locale;
import java.util.UUID;

/**
 * Registration, OTP login, password login and rotating refresh tokens.
 * OTPs are simulated locally: when demo mode is on the code is returned in
 * the response (clearly flagged) instead of being sent by SMS.
 */
@Service
public class AuthService {

    public record UserView(Long id, String name, String email, String mobile,
                           String role, String referralCode, boolean verified,
                           String username, boolean mustChangePassword,
                           Long restaurantId, String riderId) {
        static UserView of(UserAccount u) {
            return new UserView(u.getId(), u.getName(), u.getEmail(), u.getMobile(),
                    u.getRole().name(), u.getReferralCode(), u.isVerified(),
                    u.getUsername(), u.isMustChangePassword(),
                    u.getPartnerRestaurantId(), u.getRiderId());
        }
    }

    public record OtpIssued(String mobile, boolean demo, String demoOtp, long expiresInSeconds) {
    }

    public record AuthTokens(String accessToken, String refreshToken, long expiresInSeconds,
                             UserView user) {
    }

    private final UserRepository users;
    private final OtpRepository otps;
    private final RefreshTokenRepository refreshTokens;
    private final JwtService jwt;
    private final BCryptPasswordEncoder passwordEncoder = new BCryptPasswordEncoder();
    private final long otpExpiryMinutes;
    private final int otpMaxAttempts;
    private final boolean demoOtpEnabled;
    private final long refreshTokenDays;

    public AuthService(UserRepository users, OtpRepository otps,
                       RefreshTokenRepository refreshTokens, JwtService jwt,
                       @Value("${suvai.auth.otp.expiry-minutes:5}") long otpExpiryMinutes,
                       @Value("${suvai.auth.otp.max-attempts:5}") int otpMaxAttempts,
                       @Value("${suvai.auth.otp.demo-enabled:true}") boolean demoOtpEnabled,
                       @Value("${suvai.auth.jwt.refresh-token-days:30}") long refreshTokenDays) {
        this.users = users;
        this.otps = otps;
        this.refreshTokens = refreshTokens;
        this.jwt = jwt;
        this.otpExpiryMinutes = otpExpiryMinutes;
        this.otpMaxAttempts = otpMaxAttempts;
        this.demoOtpEnabled = demoOtpEnabled;
        this.refreshTokenDays = refreshTokenDays;
    }

    @Transactional
    public OtpIssued register(String name, String email, String mobile,
                              String referralCode, String password) {
        String normalizedMobile = normalizeMobile(mobile);
        String normalizedEmail = email.trim().toLowerCase(Locale.ROOT);
        if (users.existsByMobile(normalizedMobile)) {
            throw ApiException.conflict("An account with this mobile number already exists");
        }
        if (users.existsByEmailIgnoreCase(normalizedEmail)) {
            throw ApiException.conflict("An account with this email already exists");
        }
        String referredBy = null;
        if (referralCode != null && !referralCode.isBlank()) {
            String code = referralCode.trim().toUpperCase(Locale.ROOT);
            if (!users.existsByReferralCode(code)) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "Referral code is not valid");
            }
            referredBy = code;
        }
        String passwordHash = (password == null || password.isBlank())
                ? null : passwordEncoder.encode(password);
        UserAccount user = new UserAccount(name.trim(), normalizedEmail, normalizedMobile,
                passwordHash, generateReferralCode(name), referredBy);
        users.save(user);
        return issueOtp(normalizedMobile, "REGISTER");
    }

    @Transactional
    public OtpIssued requestOtp(String mobile) {
        String normalizedMobile = normalizeMobile(mobile);
        if (!users.existsByMobile(normalizedMobile)) {
            throw ApiException.notFound("Account for mobile", normalizedMobile);
        }
        return issueOtp(normalizedMobile, "LOGIN");
    }

    @Transactional
    public AuthTokens verifyOtp(String mobile, String code) {
        String normalizedMobile = normalizeMobile(mobile);
        OtpChallenge challenge = otps
                .findFirstByMobileAndConsumedFalseOrderByCreatedAtDesc(normalizedMobile)
                .orElseThrow(() -> ApiException.unauthorized("No OTP pending for this mobile number"));
        if (challenge.getExpiresAt().isBefore(Instant.now())) {
            challenge.setConsumed(true);
            otps.save(challenge);
            throw ApiException.unauthorized("OTP has expired. Request a new one");
        }
        if (challenge.getAttempts() >= otpMaxAttempts) {
            challenge.setConsumed(true);
            otps.save(challenge);
            throw ApiException.unauthorized("Too many wrong attempts. Request a new OTP");
        }
        if (!Hashes.matches(code.trim(), challenge.getCodeHash())) {
            challenge.incrementAttempts();
            otps.save(challenge);
            throw ApiException.unauthorized("Incorrect OTP");
        }
        challenge.setConsumed(true);
        otps.save(challenge);
        UserAccount user = users.findByMobile(normalizedMobile)
                .orElseThrow(() -> ApiException.notFound("Account for mobile", normalizedMobile));
        if (!user.isEnabled()) {
            throw ApiException.forbidden("This account has been disabled. Contact your administrator");
        }
        if (!user.isVerified()) {
            user.setVerified(true);
            users.save(user);
        }
        return startSession(user);
    }

    @Transactional
    public AuthTokens loginWithPassword(String mobile, String password) {
        String normalizedMobile = normalizeMobile(mobile);
        UserAccount user = users.findByMobile(normalizedMobile)
                .orElseThrow(() -> ApiException.unauthorized("Invalid mobile number or password"));
        if (user.getPasswordHash() == null
                || !passwordEncoder.matches(password, user.getPasswordHash())) {
            throw ApiException.unauthorized("Invalid mobile number or password");
        }
        if (!user.isEnabled()) {
            throw ApiException.forbidden("This account has been disabled. Contact your administrator");
        }
        return startSession(user);
    }

    @Transactional
    public AuthTokens refresh(String rawRefreshToken) {
        RefreshToken stored = refreshTokens.findByTokenHash(Hashes.sha256(rawRefreshToken))
                .orElseThrow(() -> ApiException.unauthorized("Refresh token is not recognised"));
        if (stored.isRevoked() || stored.getReplacedBy() != null) {
            // Reuse of an already-rotated token: possible theft. Kill the family.
            refreshTokens.revokeFamily(stored.getFamilyId());
            throw ApiException.unauthorized("Refresh token reuse detected. Please log in again");
        }
        if (stored.getExpiresAt().isBefore(Instant.now())) {
            throw ApiException.unauthorized("Refresh token has expired. Please log in again");
        }
        UserAccount user = users.findById(stored.getUserId())
                .orElseThrow(() -> ApiException.unauthorized("Account no longer exists"));
        if (!user.isEnabled()) {
            refreshTokens.revokeFamily(stored.getFamilyId());
            throw ApiException.forbidden("This account has been disabled. Contact your administrator");
        }
        if (user.isMustChangePassword() && user.getTempPasswordExpiresAt() != null
                && user.getTempPasswordExpiresAt().isBefore(Instant.now())) {
            // An expired temporary password must not keep a session alive
            // through refresh; the holder needs an admin reset + new login.
            refreshTokens.revokeFamily(stored.getFamilyId());
            throw ApiException.unauthorized(
                    "Your temporary password has expired. Ask your administrator to reset it");
        }
        String newRaw = Hashes.randomToken();
        stored.setRevoked(true);
        stored.setReplacedBy(Hashes.sha256(newRaw));
        refreshTokens.save(stored);
        refreshTokens.save(new RefreshToken(user.getId(), stored.getFamilyId(),
                Hashes.sha256(newRaw), Instant.now().plusSeconds(refreshTokenDays * 86400)));
        return new AuthTokens(jwt.issueAccessToken(user), newRaw,
                jwt.accessTokenSeconds(), UserView.of(user));
    }

    @Transactional
    public void logout(String rawRefreshToken) {
        refreshTokens.findByTokenHash(Hashes.sha256(rawRefreshToken))
                .ifPresent(token -> refreshTokens.revokeFamily(token.getFamilyId()));
    }

    @Transactional(readOnly = true)
    public UserView me(Long userId) {
        return users.findById(userId).map(UserView::of)
                .orElseThrow(() -> ApiException.notFound("User", userId));
    }

    /** Internal identity view for profile-service (includes who referred this user). */
    public record InternalUserView(Long id, String name, String email, String mobile,
                                   String referralCode, String referredBy,
                                   String role, Long restaurantId, String riderId) {
        static InternalUserView of(UserAccount u) {
            return new InternalUserView(u.getId(), u.getName(), u.getEmail(), u.getMobile(),
                    u.getReferralCode(), u.getReferredBy(),
                    u.getRole() == null ? null : u.getRole().name(),
                    u.getPartnerRestaurantId(), u.getRiderId());
        }
    }

    public InternalUserView internalUser(Long userId) {
        return users.findById(userId).map(InternalUserView::of)
                .orElseThrow(() -> ApiException.notFound("User", userId));
    }

    /**
     * Internal profile update (called by profile-service when the user edits
     * their profile). Email is the login identity record, so it is validated
     * and must stay unique across accounts (case-insensitive).
     */
    @Transactional
    public InternalUserView updateInternalUser(Long userId, String name, String email) {
        UserAccount user = users.findById(userId)
                .orElseThrow(() -> ApiException.notFound("User", userId));
        if (name != null) {
            String trimmed = name.trim();
            if (trimmed.isBlank() || trimmed.length() > 120) {
                throw ApiException.validation("Name is required",
                        java.util.Map.of("name", "Enter your name (max 120 characters)"));
            }
            user.setName(trimmed);
        }
        if (email != null && !email.isBlank()) {
            String normalized = email.trim().toLowerCase(Locale.ROOT);
            if (!normalized.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$") || normalized.length() > 200) {
                throw ApiException.validation("Enter a valid email address",
                        java.util.Map.of("email", "Enter a valid email address"));
            }
            users.findByEmailIgnoreCase(normalized)
                    .filter(other -> !other.getId().equals(userId))
                    .ifPresent(other -> {
                        throw ApiException.conflict("An account with this email already exists");
                    });
            user.setEmail(normalized);
        }
        users.save(user);
        return InternalUserView.of(user);
    }

    public InternalUserView internalByReferralCode(String code) {
        return users.findByReferralCode(code == null ? "" : code.trim().toUpperCase(Locale.ROOT))
                .map(InternalUserView::of)
                .orElseThrow(() -> ApiException.notFound("Referral code", code));
    }

    private AuthTokens startSession(UserAccount user) {
        String raw = Hashes.randomToken();
        refreshTokens.save(new RefreshToken(user.getId(), UUID.randomUUID().toString(),
                Hashes.sha256(raw), Instant.now().plusSeconds(refreshTokenDays * 86400)));
        return new AuthTokens(jwt.issueAccessToken(user), raw,
                jwt.accessTokenSeconds(), UserView.of(user));
    }

    private OtpIssued issueOtp(String mobile, String purpose) {
        String code = Hashes.sixDigitCode();
        otps.save(new OtpChallenge(mobile, Hashes.sha256(code), purpose,
                Instant.now().plusSeconds(otpExpiryMinutes * 60)));
        // Simulated SMS: in demo mode the code is returned, clearly flagged.
        return new OtpIssued(mobile, demoOtpEnabled,
                demoOtpEnabled ? code : null, otpExpiryMinutes * 60);
    }

    private String generateReferralCode(String name) {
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

    static String normalizeMobile(String mobile) {
        String digits = mobile.replaceAll("[^0-9]", "");
        if (digits.length() == 10) {
            digits = "91" + digits;
        }
        return "+" + digits;
    }
}
