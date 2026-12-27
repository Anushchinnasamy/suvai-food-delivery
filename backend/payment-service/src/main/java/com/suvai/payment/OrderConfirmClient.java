package com.suvai.payment;
import com.suvai.common.correlation.CorrelationIds;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import java.util.Map;
/**
 * Service-to-service callback into order-service after a verified Razorpay
 * payment (checkout verify or webhook). Direct localhost call, like the
 * other internal clients; order-service confirm is idempotent, and a
 * failure here is retryable via verify replay / webhook redelivery.
 */
@Component
class OrderConfirmClient {
    private final RestClient http;
    OrderConfirmClient(@Value("${suvai.order.base-url:http://localhost:8084}") String base) {
        http = RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build();
    }
    void paymentConfirmed(String orderCode, String paymentRef) {
        try { http.post().uri("/api/v1/orders/internal/{c}/payment-confirmed", orderCode)
                .body(Map.of("paymentRef", paymentRef == null ? "" : paymentRef))
                .retrieve().toBodilessEntity(); }
        catch (Exception ignored) { /* idempotent retry via verify replay / webhook */ }
    }
    void paymentFailed(String orderCode, String reason) {
        try { http.post().uri("/api/v1/orders/internal/{c}/payment-failed", orderCode)
                .body(Map.of("reason", reason == null ? "" : reason))
                .retrieve().toBodilessEntity(); }
        catch (Exception ignored) { /* order stays PAYMENT_PENDING and retryable */ }
    }
}
