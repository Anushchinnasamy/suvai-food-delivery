package com.suvai.payment;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

/**
 * Razorpay integration via its REST API (https://api.razorpay.com/v1)
 * with HTTP Basic auth. The official Java SDK was deliberately not used:
 * the REST surface we need (create order, refund) is two calls, and this
 * keeps the build free of extra transitive dependencies.
 *
 * Keys come ONLY from environment variables (RAZORPAY_KEY_ID /
 * RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET) — never hardcode them.
 * PAYMENT_PROVIDER=razorpay|simulated; default is razorpay when keys are
 * present, otherwise the simulated gateway so the project runs keyless.
 */
@Component
class RazorpayProperties {
    final String providerSetting, keyId, keySecret, webhookSecret, apiBaseUrl;
    RazorpayProperties(
            @Value("${suvai.payment.provider:${PAYMENT_PROVIDER:}}") String providerSetting,
            @Value("${suvai.payment.razorpay.key-id:${RAZORPAY_KEY_ID:}}") String keyId,
            @Value("${suvai.payment.razorpay.key-secret:${RAZORPAY_KEY_SECRET:}}") String keySecret,
            @Value("${suvai.payment.razorpay.webhook-secret:${RAZORPAY_WEBHOOK_SECRET:}}") String webhookSecret,
            @Value("${suvai.payment.razorpay.api-base-url:https://api.razorpay.com/v1}") String apiBaseUrl) {
        this.providerSetting = providerSetting == null ? "" : providerSetting.trim().toLowerCase(Locale.ROOT);
        this.keyId = keyId == null ? "" : keyId.trim();
        this.keySecret = keySecret == null ? "" : keySecret.trim();
        this.webhookSecret = webhookSecret == null ? "" : webhookSecret.trim();
        this.apiBaseUrl = apiBaseUrl;
    }
    boolean hasKeys() { return !keyId.isBlank() && !keySecret.isBlank(); }
    boolean testMode() { return keyId.startsWith("rzp_test_"); }
    /** Effective provider: explicit simulated wins; razorpay needs keys, else simulated fallback. */
    String effectiveProvider() {
        if (providerSetting.equals("simulated")) return "simulated";
        return hasKeys() ? "razorpay" : "simulated";
    }
    boolean razorpayActive() { return effectiveProvider().equals("razorpay"); }
}

/** Razorpay API calls, behind an interface so tests mock it (no real keys/network in tests). */
interface RazorpayClient {
    /** Creates a Razorpay order; returns its id (order_xxx). Amount in paise. */
    String createOrder(int amountPaise, String receipt, Map<String,String> notes);
    /** Refunds a captured payment; returns refund id (rfnd_xxx). Amount in paise. */
    String refund(String razorpayPaymentId, int amountPaise);
}

@Component
class RestRazorpayClient implements RazorpayClient {
    private final RazorpayProperties props;
    RestRazorpayClient(RazorpayProperties props) { this.props = props; }
    private RestClient http() {
        return RestClient.builder().baseUrl(props.apiBaseUrl)
                .defaultHeaders(h -> h.setBasicAuth(props.keyId, props.keySecret))
                .build();
    }
    @Override public String createOrder(int amountPaise, String receipt, Map<String,String> notes) {
        try {
            Map<String,Object> body = new LinkedHashMap<>();
            body.put("amount", amountPaise); body.put("currency", "INR");
            body.put("receipt", receipt); body.put("notes", notes);
            @SuppressWarnings("unchecked")
            Map<String,Object> r = http().post().uri("/orders")
                    .contentType(MediaType.APPLICATION_JSON).body(body)
                    .retrieve().body(Map.class);
            if (r == null || r.get("id") == null) throw new IllegalStateException("empty response");
            return String.valueOf(r.get("id"));
        } catch (Exception e) {
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                    "Razorpay order could not be created. Check RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET and retry.");
        }
    }
    @Override public String refund(String razorpayPaymentId, int amountPaise) {
        try {
            @SuppressWarnings("unchecked")
            Map<String,Object> r = http().post()
                    .uri("/payments/{id}/refund", razorpayPaymentId)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("amount", amountPaise, "speed", "normal"))
                    .retrieve().body(Map.class);
            if (r == null || r.get("id") == null) throw new IllegalStateException("empty response");
            return String.valueOf(r.get("id"));
        } catch (Exception e) {
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                    "Razorpay refund could not be processed right now; please retry cancellation.");
        }
    }
}

/** HMAC-SHA256 signature helpers (checkout verify + webhook verify). */
final class RazorpaySignatures {
    private RazorpaySignatures() {}
    static String hmacSha256Hex(String secret, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] raw = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(raw.length * 2);
            for (byte b : raw) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) { throw new IllegalStateException("HMAC failed", e); }
    }
    static boolean verifyCheckout(String keySecret, String razorpayOrderId,
                                  String razorpayPaymentId, String signature) {
        if (signature == null || razorpayOrderId == null || razorpayPaymentId == null) return false;
        String expected = hmacSha256Hex(keySecret, razorpayOrderId + "|" + razorpayPaymentId);
        return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),
                signature.trim().toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8));
    }
    static boolean verifyWebhook(String webhookSecret, String rawBody, String signature) {
        if (signature == null || rawBody == null || webhookSecret == null || webhookSecret.isBlank()) return false;
        String expected = hmacSha256Hex(webhookSecret, rawBody);
        return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),
                signature.trim().toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8));
    }
}
