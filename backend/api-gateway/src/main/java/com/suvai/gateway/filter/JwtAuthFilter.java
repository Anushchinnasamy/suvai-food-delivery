package com.suvai.gateway.filter;

import com.suvai.common.correlation.CorrelationIds;
import com.suvai.gateway.security.JwtValidator;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

import java.util.List;

/**
 * Rejects unauthenticated requests except public paths:
 * auth register/login/partner-login/OTP/refresh, catalog browsing GETs
 * (but never GET /api/v1/catalog/admin/**, which needs a JWT),
 * the catalog AI chat POST (exact path only; it only reads the public
 * catalog), health checks and
 * the payment provider config GET (safe fields only: provider, enabled,
 * test-mode and the public Razorpay key id — never the secret).
 * Internal service-to-service paths are blocked outright (404).
 * Valid tokens are forwarded as X-User-Id / X-User-Role headers, plus
 * X-Token-Version when the token carries a "tv" claim. Client-supplied
 * identity headers are always overwritten/stripped, never trusted.
 */
@Component
public class JwtAuthFilter implements GlobalFilter, Ordered {

    private static final List<String> PUBLIC_POST_PATHS = List.of(
            "/api/v1/auth/register",
            "/api/v1/auth/login",
            "/api/v1/auth/partner/login",
            "/api/v1/auth/refresh",
            "/api/v1/auth/otp/request",
            "/api/v1/auth/otp/verify",
            // Razorpay webhook: no JWT; payment-service verifies the
            // X-Razorpay-Signature HMAC before applying anything.
            "/api/v1/payments/razorpay/webhook",
            // AI food assistant: exact path only (no prefix), so any other
            // catalog POST stays authenticated. It only searches the public
            // catalog; rate limiting still applies.
            "/api/v1/catalog/ai/chat"
    );
    private static final List<String> PUBLIC_GET_PREFIXES = List.of(
            "/api/v1/catalog/",
            "/actuator/health",
            "/actuator/info"
    );
    // Exact paths only (no prefix match) so sibling payment routes such as
    // /api/v1/payments/{id} and /by-order/{id} stay authenticated.
    private static final List<String> PUBLIC_GET_PATHS = List.of(
            "/api/v1/payments/config"
    );

    private final JwtValidator validator;
    private final String internalServiceKey;

    @Autowired
    public JwtAuthFilter(@Value("${suvai.gateway.jwt.secret}") String secret,
            @Value("${suvai.internal.service-key:}") String internalServiceKey) {
        this.validator = new JwtValidator(secret);
        this.internalServiceKey = internalServiceKey == null ? "" : internalServiceKey.trim();
    }

    public JwtAuthFilter(String secret) { this(secret, ""); }

    /** Downstream services only accept gateway/peer calls carrying
     *  the shared internal key; inject ours (client value stripped). */
    private void injectInternalKey(org.springframework.http.HttpHeaders headers) {
        headers.remove(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER);
        if (!internalServiceKey.isBlank()) {
            headers.set(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, internalServiceKey);
        }
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        var request = exchange.getRequest();
        // Service-to-service internal endpoints are never public: they
        // are reached directly between services with the internal
        // service key, never through the gateway.
        if (isInternalPath(request.getPath().value())) {
            return ErrorResponses.write(exchange, HttpStatus.NOT_FOUND,
                    "NOT_FOUND", "Not found");
        }
        if (isPublic(request.getMethod(), request.getPath().value())) {
            // Public routes get no identity: strip any client-supplied
            // identity headers so they can never be spoofed downstream.
            ServerWebExchange stripped = exchange.mutate()
                    .request(r -> r.headers(headers -> {
                        headers.remove(CorrelationIds.USER_ID_HEADER);
                        headers.remove(CorrelationIds.USER_ROLE_HEADER);
                        headers.remove(CorrelationIds.TOKEN_VERSION_HEADER);
                        injectInternalKey(headers);
                    }))
                    .build();
            return chain.filter(stripped);
        }
        String authorization = request.getHeaders().getFirst("Authorization");
        if (authorization == null || !authorization.startsWith("Bearer ")) {
            return ErrorResponses.write(exchange, HttpStatus.UNAUTHORIZED,
                    "UNAUTHORIZED", "Missing or invalid Authorization header");
        }
        var claims = validator.validate(authorization.substring("Bearer ".length()).trim());
        if (claims.isEmpty()) {
            return ErrorResponses.write(exchange, HttpStatus.UNAUTHORIZED,
                    "UNAUTHORIZED", "Token is invalid or expired");
        }
        ServerWebExchange mutated = exchange.mutate()
                .request(r -> r.headers(headers -> {
                    headers.set(CorrelationIds.USER_ID_HEADER, claims.get().subject());
                    headers.set(CorrelationIds.USER_ROLE_HEADER, claims.get().role().name());
                    if (claims.get().tokenVersion() != null) {
                        headers.set(CorrelationIds.TOKEN_VERSION_HEADER,
                                String.valueOf(claims.get().tokenVersion()));
                    } else {
                        headers.remove(CorrelationIds.TOKEN_VERSION_HEADER);
                    }
                    injectInternalKey(headers);
                }))
                .build();
        return chain.filter(mutated);
    }

    /** Internal service-to-service paths (…/internal/…) stay off the gateway. */
    public static boolean isInternalPath(String path) {
        return path != null && (path.contains("/internal/")
                || path.endsWith("/internal"));
    }

    public static boolean isPublic(HttpMethod method, String path) {
        // Catalog admin GETs sit under the public catalog prefix but must
        // require a JWT; other catalog GETs stay public. The trailing slash
        // keeps lookalikes such as /api/v1/catalog/administrator public.
        if (method == HttpMethod.GET
                && (path.equals("/api/v1/catalog/admin")
                    || path.startsWith("/api/v1/catalog/admin/")
                    || path.equals("/api/v1/catalog/partner")
                    || path.startsWith("/api/v1/catalog/partner/"))) {
            return false;
        }
        if (method == HttpMethod.POST && PUBLIC_POST_PATHS.contains(path)) {
            return true;
        }
        return method == HttpMethod.GET
                && (PUBLIC_GET_PATHS.contains(path)
                    || PUBLIC_GET_PREFIXES.stream().anyMatch(path::startsWith));
    }

    @Override
    public int getOrder() {
        return -80;
    }
}
