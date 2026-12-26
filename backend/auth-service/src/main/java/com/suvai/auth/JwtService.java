package com.suvai.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;

/**
 * Issues HS256 access tokens with the shared secret the API gateway
 * validates. Claims: sub (user id), role, name, tv (token version,
 * bumped on password change/reset and disable), iat, exp (15 minutes).
 */
@Service
public class JwtService {

    private final byte[] secret;
    private final long accessTokenMinutes;

    public JwtService(@Value("${suvai.auth.jwt.secret}") String secret,
                      @Value("${suvai.auth.jwt.access-token-minutes:15}") long accessTokenMinutes) {
        if (secret == null || secret.length() < 32) {
            throw new IllegalArgumentException("JWT secret must be at least 32 characters");
        }
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
        this.accessTokenMinutes = accessTokenMinutes;
    }

    public String issueAccessToken(UserAccount user) {
        Instant now = Instant.now();
        Instant exp = now.plusSeconds(accessTokenMinutes * 60);
        String header = "{\"alg\":\"HS256\",\"typ\":\"JWT\"}";
        String payload = "{"
                + "\"sub\":\"" + user.getId() + "\","
                + "\"role\":\"" + user.getRole().name() + "\","
                + "\"name\":\"" + escapeJson(user.getName()) + "\","
                + "\"tv\":" + user.getTokenVersion() + ","
                + "\"iat\":" + now.getEpochSecond() + ","
                + "\"exp\":" + exp.getEpochSecond()
                + "}";
        String unsigned = b64(header) + "." + b64(payload);
        return unsigned + "." + b64Bytes(hmac(unsigned));
    }

    public long accessTokenSeconds() {
        return accessTokenMinutes * 60;
    }

    private byte[] hmac(String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IllegalStateException("Could not sign token", e);
        }
    }

    private static String b64(String json) {
        return b64Bytes(json.getBytes(StandardCharsets.UTF_8));
    }

    private static String b64Bytes(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String escapeJson(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
