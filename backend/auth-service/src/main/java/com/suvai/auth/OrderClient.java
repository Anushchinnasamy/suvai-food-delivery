package com.suvai.auth;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Order-service client for delivery-partner profiles. Creating a
 * DELIVERY account without a selected rider auto-creates the profile in
 * order-service and links it both ways (auth riderId + order
 * linkedUserId); the internal endpoint is idempotent per account.
 */
@Component
class OrderClient {

    @JsonIgnoreProperties(ignoreUnknown = true)
    record DeliveryProfile(Long id, String name, String phone, String area,
                           String vehicle, boolean created) {
    }

    private final RestClient http;
    private final String serviceKey;

    OrderClient(@Value("${suvai.order.base-url:http://localhost:8084}") String base,
                @Value("${suvai.internal.service-key:}") String serviceKey) {
        this.http = RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build();
        this.serviceKey = serviceKey == null ? "" : serviceKey.trim();
    }

    /**
     * Ensure (create or return) the delivery profile for an account.
     * {@code riderId} is the admin-selected existing profile id, or null
     * to auto-create. Failures are 503 (or the downstream 4xx message) so
     * account creation rolls back instead of leaving an unlinked login.
     */
    DeliveryProfile ensureDeliveryProfile(Long userId, String name, String phone,
                                          String area, String vehicle, String riderId) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("userId", userId);
        body.put("name", name);
        body.put("phone", phone);
        body.put("area", area);
        body.put("vehicle", vehicle);
        body.put("riderId", riderId);
        try {
            var response = http.post()
                    .uri("/api/v1/orders/internal/delivery-profiles/ensure")
                    .header(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, serviceKey)
                    .body(body)
                    .retrieve()
                    .body(new ParameterizedTypeReference<ApiResponse<DeliveryProfile>>() {
                    });
            if (response == null || response.data() == null || response.data().id() == null) {
                throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                        "Delivery profile could not be created right now; please retry");
            }
            return response.data();
        } catch (ApiException e) {
            throw e;
        } catch (HttpClientErrorException e) {
            if (e.getStatusCode().value() == 401 || e.getStatusCode().value() == 403) {
                throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                        "Delivery profile service is unavailable; please retry shortly");
            }
            // e.g. selected profile already linked to another account.
            throw new ApiException(ErrorCode.CONFLICT,
                    "That delivery partner profile cannot be linked to this account");
        } catch (Exception e) {
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                    "Delivery profile service is unavailable; please retry shortly");
        }
    }
}
