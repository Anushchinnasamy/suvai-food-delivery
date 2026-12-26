package com.suvai.auth;

import com.suvai.common.security.Role;
import jakarta.persistence.*;

import java.time.Instant;

@Entity
@Table(name = "users")
public class UserAccount {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 120)
    private String name;

    // Nullable: admin-provisioned partner accounts may have no email/mobile.
    // Uniqueness still applies to non-null values.
    @Column(unique = true, length = 200)
    private String email;

    @Column(unique = true, length = 20)
    private String mobile;

    @Column(name = "password_hash", length = 100)
    private String passwordHash;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 30)
    private Role role = Role.CUSTOMER;

    @Column(name = "referral_code", nullable = false, unique = true, length = 20)
    private String referralCode;

    @Column(name = "referred_by", length = 20)
    private String referredBy;

    @Column(nullable = false)
    private boolean verified;

    // Partner-login fields (V2). Username is the partner login identity;
    // customers leave it null. partnerRestaurantId links a RESTAURANT
    // account to its catalog restaurant, riderId a DELIVERY account to
    // its rider record.
    @Column(unique = true, length = 40)
    private String username;

    @Column(name = "partner_restaurant_id")
    private Long partnerRestaurantId;

    @Column(name = "rider_id", length = 64)
    private String riderId;

    @Column(nullable = false)
    private boolean enabled = true;

    @Column(name = "must_change_password", nullable = false)
    private boolean mustChangePassword;

    @Column(name = "temp_password_expires_at")
    private Instant tempPasswordExpiresAt;

    // Bumped on password change/reset and on disable; carried in the JWT
    // as the "tv" claim so stale access tokens can be recognised.
    @Column(name = "token_version", nullable = false)
    private int tokenVersion;

    @Column(name = "last_login_at")
    private Instant lastLoginAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    protected UserAccount() {
    }

    public UserAccount(String name, String email, String mobile, String passwordHash,
                       String referralCode, String referredBy) {
        this.name = name;
        this.email = email;
        this.mobile = mobile;
        this.passwordHash = passwordHash;
        this.referralCode = referralCode;
        this.referredBy = referredBy;
    }

    /**
     * Admin-provisioned partner account (RESTAURANT / DELIVERY / ADMIN).
     * Starts verified and enabled, with a temporary password the holder
     * must replace before {@code tempPasswordExpiresAt}.
     */
    public static UserAccount partner(String name, String username, String email, String mobile,
                                      String passwordHash, Role role, Long partnerRestaurantId,
                                      String riderId, String referralCode,
                                      Instant tempPasswordExpiresAt) {
        UserAccount user = new UserAccount(name, email, mobile, passwordHash, referralCode, null);
        user.username = username;
        user.role = role;
        user.partnerRestaurantId = partnerRestaurantId;
        user.riderId = riderId;
        user.verified = true;
        user.enabled = true;
        user.mustChangePassword = true;
        user.tempPasswordExpiresAt = tempPasswordExpiresAt;
        return user;
    }

    public Long getId() { return id; }
    public String getName() { return name; }
    public String getEmail() { return email; }
    public String getMobile() { return mobile; }
    public String getPasswordHash() { return passwordHash; }
    public Role getRole() { return role; }
    public String getReferralCode() { return referralCode; }
    public String getReferredBy() { return referredBy; }
    public boolean isVerified() { return verified; }
    public String getUsername() { return username; }
    public Long getPartnerRestaurantId() { return partnerRestaurantId; }
    public String getRiderId() { return riderId; }
    public boolean isEnabled() { return enabled; }
    public boolean isMustChangePassword() { return mustChangePassword; }
    public Instant getTempPasswordExpiresAt() { return tempPasswordExpiresAt; }
    public int getTokenVersion() { return tokenVersion; }
    public Instant getLastLoginAt() { return lastLoginAt; }
    public Instant getCreatedAt() { return createdAt; }

    public void setVerified(boolean verified) { this.verified = verified; }
    public void setName(String name) { this.name = name; }
    public void setEmail(String email) { this.email = email; }
    public void setMobile(String mobile) { this.mobile = mobile; }
    public void setPasswordHash(String passwordHash) { this.passwordHash = passwordHash; }
    public void setRole(Role role) { this.role = role; }
    public void setUsername(String username) { this.username = username; }
    public void setPartnerRestaurantId(Long partnerRestaurantId) {
        this.partnerRestaurantId = partnerRestaurantId;
    }
    public void setRiderId(String riderId) { this.riderId = riderId; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public void setMustChangePassword(boolean mustChangePassword) {
        this.mustChangePassword = mustChangePassword;
    }
    public void setTempPasswordExpiresAt(Instant tempPasswordExpiresAt) {
        this.tempPasswordExpiresAt = tempPasswordExpiresAt;
    }
    public void setTokenVersion(int tokenVersion) { this.tokenVersion = tokenVersion; }
    public void incrementTokenVersion() { this.tokenVersion++; }
    public void setLastLoginAt(Instant lastLoginAt) { this.lastLoginAt = lastLoginAt; }
}
