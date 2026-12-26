package com.suvai.gateway.security;

import com.suvai.common.security.Role;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Validates HS256 JWTs issued by the auth service using a shared secret
 * (env {@code JWT_SECRET}). The gateway only verifies signature + expiry
 * and forwards identity headers; each service re-checks role/ownership.
 */
public class JwtValidator {

    /** tokenVersion is the optional "tv" claim; null on older tokens. */
    public record Claims(String subject, Role role, Instant expiresAt, Integer tokenVersion) {
    }

    private static final Pattern SUB = Pattern.compile("\"sub\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern ROLE = Pattern.compile("\"role\"\\s*:\\s*\"([^\"]+)\"");
    private static final Pattern EXP = Pattern.compile("\"exp\"\\s*:\\s*(\\d+)");
    private static final Pattern TV = Pattern.compile("\"tv\"\\s*:\\s*(-?\\d+)");
    private static final Pattern ALG = Pattern.compile("\"alg\"\\s*:\\s*\"([^\"]+)\"");

    private final byte[] secret;

    public JwtValidator(String secret) {
        if (secret == null || secret.length() < 32) {
            throw new IllegalArgumentException("JWT secret must be at least 32 characters");
        }
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
    }

    public Optional<Claims> validate(String token) {
        try {
            String[] parts = token.split("\\.");
            if (parts.length != 3) {
                return Optional.empty();
            }
            String headerJson = new String(Base64.getUrlDecoder().decode(parts[0]), StandardCharsets.UTF_8);
            if (!"HS256".equals(extract(ALG, headerJson))) {
                return Optional.empty();
            }
            byte[] expected = hmac(parts[0] + "." + parts[1]);
            byte[] actual = Base64.getUrlDecoder().decode(parts[2]);
            if (!MessageDigest.isEqual(expected, actual)) {
                return Optional.empty();
            }
            String payloadJson = new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
            String expValue = extract(EXP, payloadJson);
            if (expValue == null) {
                return Optional.empty();
            }
            Instant expiresAt = Instant.ofEpochSecond(Long.parseLong(expValue));
            if (expiresAt.isBefore(Instant.now())) {
                return Optional.empty();
            }
            String subject = extract(SUB, payloadJson);
            Role role = Role.fromClaim(extract(ROLE, payloadJson));
            if (subject == null || role == null) {
                return Optional.empty();
            }
            String tvValue = extract(TV, payloadJson);
            Integer tokenVersion = tvValue == null ? null : Integer.valueOf(tvValue);
            return Optional.of(new Claims(subject, role, expiresAt, tokenVersion));
        } catch (Exception e) {
            return Optional.empty();
        }
    }

    private byte[] hmac(String data) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret, "HmacSHA256"));
        return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
    }

    private static String extract(Pattern pattern, String json) {
        Matcher matcher = pattern.matcher(json);
        return matcher.find() ? matcher.group(1) : null;
    }
}
