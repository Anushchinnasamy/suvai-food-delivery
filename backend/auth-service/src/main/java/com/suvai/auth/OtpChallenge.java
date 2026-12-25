package com.suvai.auth;

import jakarta.persistence.*;

import java.time.Instant;

/**
 * OTP challenge stored hashed in the DB (local equivalent of the
 * production Redis key {@code otp:{mobile}} with TTL — see
 * docs/kafka-redis-production-design.md).
 */
@Entity
@Table(name = "otp_challenges")
public class OtpChallenge {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 20)
    private String mobile;

    @Column(name = "code_hash", nullable = false, length = 100)
    private String codeHash;

    @Column(nullable = false, length = 30)
    private String purpose;

    @Column(nullable = false)
    private int attempts;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(nullable = false)
    private boolean consumed;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    protected OtpChallenge() {
    }

    public OtpChallenge(String mobile, String codeHash, String purpose, Instant expiresAt) {
        this.mobile = mobile;
        this.codeHash = codeHash;
        this.purpose = purpose;
        this.expiresAt = expiresAt;
    }

    public Long getId() { return id; }
    public String getMobile() { return mobile; }
    public String getCodeHash() { return codeHash; }
    public int getAttempts() { return attempts; }
    public void incrementAttempts() { this.attempts++; }
    public Instant getExpiresAt() { return expiresAt; }
    public boolean isConsumed() { return consumed; }
    public void setConsumed(boolean consumed) { this.consumed = consumed; }
}
