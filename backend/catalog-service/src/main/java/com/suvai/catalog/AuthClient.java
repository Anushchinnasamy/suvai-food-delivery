package com.suvai.catalog;
import com.suvai.common.correlation.CorrelationIds;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/**
 * Service-to-service client for auth-service identity lookups.
 *
 * <p>Unlike the best-effort enrichment clients in other services, this
 * lookup is an authorization input for the partner catalog APIs: it
 * tells us which catalog restaurant a RESTAURANT account is linked to.
 * Every failure (auth down, non-2xx, empty body) therefore surfaces as
 * 503 instead of returning null — partner access must fail closed,
 * never fall back to trusting client-supplied ids.
 */
@Component
class AuthClient {

    /** Subset of auth-service's internal user view used for partner scoping. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record User(Long id, String role, Long restaurantId, String riderId) {
    }

    private final RestClient http;

    AuthClient(@Value("${suvai.auth.base-url:http://localhost:8081}") String base) {
        http = RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build();
    }

    /** Internal user view, or 503 when auth-service cannot answer. */
    User user(Long userId) {
        try {
            var response = http.get()
                    .uri("/api/v1/auth/internal/users/{id}", userId)
                    .retrieve()
                    .body(new ParameterizedTypeReference<ApiResponse<User>>() {
                    });
            if (response == null || response.data() == null) {
                throw unavailable();
            }
            return response.data();
        } catch (ApiException e) {
            throw e;
        } catch (Exception e) {
            throw unavailable();
        }
    }

    private static ApiException unavailable() {
        return new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                "Could not verify your restaurant account right now. Please try again");
    }
}
