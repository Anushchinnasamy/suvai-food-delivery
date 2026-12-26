package com.suvai.gateway;

import com.suvai.common.correlation.CorrelationIds;
import com.suvai.gateway.filter.JwtAuthFilter;
import com.suvai.gateway.filter.RateLimitFilter;
import org.junit.jupiter.api.Test;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import reactor.core.publisher.Mono;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class GatewayFiltersTest {

    private static final String SECRET = "test-secret-at-least-32-characters-long";

    private String token(String subject, String role, long expEpochSecond) throws Exception {
        return token(subject, role, expEpochSecond, null);
    }

    private String token(String subject, String role, long expEpochSecond,
                         Integer tokenVersion) throws Exception {
        String header = b64("{\"alg\":\"HS256\",\"typ\":\"JWT\"}");
        String payload = b64(tokenVersion == null
                ? "{\"sub\":\"%s\",\"role\":\"%s\",\"exp\":%d}"
                        .formatted(subject, role, expEpochSecond)
                : "{\"sub\":\"%s\",\"role\":\"%s\",\"tv\":%d,\"exp\":%d}"
                        .formatted(subject, role, tokenVersion, expEpochSecond));
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        String signature = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(mac.doFinal((header + "." + payload).getBytes(StandardCharsets.UTF_8)));
        return header + "." + payload + "." + signature;
    }

    private static String b64(String json) {
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(json.getBytes(StandardCharsets.UTF_8));
    }

    private GatewayFilterChain recordingChain(AtomicBoolean called,
                                              AtomicReference<HttpHeaders> seenHeaders) {
        return exchange -> {
            called.set(true);
            seenHeaders.set(exchange.getRequest().getHeaders());
            return Mono.empty();
        };
    }

    @Test
    void validTokenPassesAndForwardsIdentityHeaders() throws Exception {
        var filter = new JwtAuthFilter(SECRET);
        String token = token("user-42", "CUSTOMER", Instant.now().plusSeconds(900).getEpochSecond());
        var exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/orders").header("Authorization", "Bearer " + token));
        var called = new AtomicBoolean(false);
        var headers = new AtomicReference<HttpHeaders>();

        filter.filter(exchange, recordingChain(called, headers)).block();

        assertTrue(called.get());
        assertEquals("user-42", headers.get().getFirst(CorrelationIds.USER_ID_HEADER));
        assertEquals("CUSTOMER", headers.get().getFirst(CorrelationIds.USER_ROLE_HEADER));
    }

    @Test
    void expiredTokenIsRejected() throws Exception {
        var filter = new JwtAuthFilter(SECRET);
        String token = token("user-42", "CUSTOMER", Instant.now().minusSeconds(60).getEpochSecond());
        var exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/orders").header("Authorization", "Bearer " + token));
        var called = new AtomicBoolean(false);

        filter.filter(exchange, recordingChain(called, new AtomicReference<>())).block();

        assertFalse(called.get());
        assertEquals(HttpStatus.UNAUTHORIZED, exchange.getResponse().getStatusCode());
    }

    @Test
    void missingTokenIsRejectedOnProtectedPath() {
        var filter = new JwtAuthFilter(SECRET);
        var exchange = MockServerWebExchange.from(MockServerHttpRequest.get("/api/v1/profile"));
        var called = new AtomicBoolean(false);

        filter.filter(exchange, recordingChain(called, new AtomicReference<>())).block();

        assertFalse(called.get());
        assertEquals(HttpStatus.UNAUTHORIZED, exchange.getResponse().getStatusCode());
    }

    @Test
    void tamperedTokenIsRejected() throws Exception {
        var filter = new JwtAuthFilter(SECRET);
        String token = token("user-42", "CUSTOMER", Instant.now().plusSeconds(900).getEpochSecond());
        String tampered = token.substring(0, token.length() - 2) + "xx";
        var exchange = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/orders").header("Authorization", "Bearer " + tampered));
        var called = new AtomicBoolean(false);

        filter.filter(exchange, recordingChain(called, new AtomicReference<>())).block();

        assertFalse(called.get());
        assertEquals(HttpStatus.UNAUTHORIZED, exchange.getResponse().getStatusCode());
    }

    @Test
    void publicPathsDoNotNeedToken() {
        var filter = new JwtAuthFilter(SECRET);
        for (var request : new MockServerHttpRequest[]{
                MockServerHttpRequest.post("/api/v1/auth/login").build(),
                MockServerHttpRequest.post("/api/v1/auth/partner/login").build(),
                MockServerHttpRequest.post("/api/v1/auth/otp/verify").build(),
                MockServerHttpRequest.post("/api/v1/payments/razorpay/webhook").build(),
                MockServerHttpRequest.get("/api/v1/payments/config").build(),
                MockServerHttpRequest.get("/api/v1/catalog/restaurants?area=Adyar").build(),
                MockServerHttpRequest.get("/api/v1/catalog/meal-context").build(),
                MockServerHttpRequest.post("/api/v1/catalog/ai/chat").build(),
                MockServerHttpRequest.get("/actuator/health").build()
        }) {
            var exchange = MockServerWebExchange.from(request);
            var called = new AtomicBoolean(false);
            filter.filter(exchange, recordingChain(called, new AtomicReference<>())).block();
            assertTrue(called.get(), "expected public: " + request.getMethod() + " " + request.getPath());
        }
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/orders"));
        // Partner login is the only new public auth route; password change
        // and admin partner management stay authenticated.
        assertTrue(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/auth/partner/login"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/auth/change-password"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/auth/admin/partners"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/auth/admin/partners"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/catalog/restaurants"));
        // AI chat is public on the exact POST path only; sibling catalog
        // POSTs and sub-paths stay authenticated.
        assertTrue(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/catalog/ai/chat"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/catalog/ai"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/catalog/ai/chat/extra"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/catalog/dishes"));
        // Only the webhook POST and the exact config GET are public;
        // every other payment route stays authenticated.
        assertTrue(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/payments/config"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/payments/config"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/payments"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/payments/razorpay/verify"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/payments/1"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/payments/by-order/SUV-1"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.POST, "/api/v1/payments/1/refund"));
    }

    @Test
    void tokenVersionClaimForwardedAndSpoofedHeaderReplaced() throws Exception {
        var filter = new JwtAuthFilter(SECRET);
        String token = token("user-7", "RESTAURANT",
                Instant.now().plusSeconds(900).getEpochSecond(), 3);
        var exchange = MockServerWebExchange.from(MockServerHttpRequest
                .post("/api/v1/auth/change-password")
                .header("Authorization", "Bearer " + token)
                .header(CorrelationIds.TOKEN_VERSION_HEADER, "99")
                .header(CorrelationIds.USER_ID_HEADER, "1")
                .build());
        var called = new AtomicBoolean(false);
        var headers = new AtomicReference<HttpHeaders>();

        filter.filter(exchange, recordingChain(called, headers)).block();

        assertTrue(called.get());
        assertEquals("3", headers.get().getFirst(CorrelationIds.TOKEN_VERSION_HEADER));
        assertEquals("user-7", headers.get().getFirst(CorrelationIds.USER_ID_HEADER));

        // A token without a tv claim forwards no X-Token-Version at all,
        // even if the client sent one.
        String legacyToken = token("user-7", "RESTAURANT",
                Instant.now().plusSeconds(900).getEpochSecond());
        var legacyExchange = MockServerWebExchange.from(MockServerHttpRequest
                .post("/api/v1/auth/change-password")
                .header("Authorization", "Bearer " + legacyToken)
                .header(CorrelationIds.TOKEN_VERSION_HEADER, "99")
                .build());
        filter.filter(legacyExchange, recordingChain(called, headers)).block();
        assertNull(headers.get().getFirst(CorrelationIds.TOKEN_VERSION_HEADER));
    }

    @Test
    void spoofedIdentityHeadersStrippedOnPublicPaths() {
        var filter = new JwtAuthFilter(SECRET);
        var exchange = MockServerWebExchange.from(MockServerHttpRequest
                .post("/api/v1/auth/partner/login")
                .header(CorrelationIds.USER_ID_HEADER, "1")
                .header(CorrelationIds.USER_ROLE_HEADER, "ADMIN")
                .header(CorrelationIds.TOKEN_VERSION_HEADER, "0")
                .build());
        var called = new AtomicBoolean(false);
        var headers = new AtomicReference<HttpHeaders>();

        filter.filter(exchange, recordingChain(called, headers)).block();

        assertTrue(called.get());
        assertNull(headers.get().getFirst(CorrelationIds.USER_ID_HEADER));
        assertNull(headers.get().getFirst(CorrelationIds.USER_ROLE_HEADER));
        assertNull(headers.get().getFirst(CorrelationIds.TOKEN_VERSION_HEADER));
    }

    @Test
    void catalogAdminGetRequiresJwtOtherCatalogGetsStayPublic() throws Exception {
        // Admin catalog GETs are not public, unlike catalog browsing GETs.
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/catalog/admin"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/catalog/admin/restaurants"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/catalog/admin/stats"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/catalog/partner/restaurant"));
        assertFalse(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/catalog/partner/dishes"));
        assertTrue(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/catalog/restaurants"));
        assertTrue(JwtAuthFilter.isPublic(HttpMethod.GET, "/api/v1/catalog/administrator"));

        var filter = new JwtAuthFilter(SECRET);
        var anonymous = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/catalog/admin/restaurants"));
        var called = new AtomicBoolean(false);
        filter.filter(anonymous, recordingChain(called, new AtomicReference<>())).block();
        assertFalse(called.get());
        assertEquals(HttpStatus.UNAUTHORIZED, anonymous.getResponse().getStatusCode());

        String token = token("admin-1", "ADMIN", Instant.now().plusSeconds(900).getEpochSecond());
        var authenticated = MockServerWebExchange.from(MockServerHttpRequest
                .get("/api/v1/catalog/admin/restaurants")
                .header("Authorization", "Bearer " + token));
        var headers = new AtomicReference<HttpHeaders>();
        filter.filter(authenticated, recordingChain(called, headers)).block();
        assertTrue(called.get());
        assertEquals("ADMIN", headers.get().getFirst(CorrelationIds.USER_ROLE_HEADER));
    }

    @Test
    void rateLimiterAllowsCapacityThenRejects() {
        var filter = new RateLimitFilter(3, 3);
        assertTrue(filter.tryAcquire("1.2.3.4"));
        assertTrue(filter.tryAcquire("1.2.3.4"));
        assertTrue(filter.tryAcquire("1.2.3.4"));
        assertFalse(filter.tryAcquire("1.2.3.4"));
        // A different client still has its own bucket.
        assertTrue(filter.tryAcquire("5.6.7.8"));
    }

    @Test
    void rateLimitedRequestGets429() {
        var filter = new RateLimitFilter(1, 1);
        var chainCalled = new AtomicBoolean(false);
        GatewayFilterChain chain = exchange -> {
            chainCalled.set(true);
            return Mono.empty();
        };
        var first = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/catalog/restaurants").remoteAddress(
                        new java.net.InetSocketAddress("1.2.3.4", 1234)));
        filter.filter(first, chain).block();
        assertTrue(chainCalled.get());

        chainCalled.set(false);
        var second = MockServerWebExchange.from(
                MockServerHttpRequest.get("/api/v1/catalog/restaurants").remoteAddress(
                        new java.net.InetSocketAddress("1.2.3.4", 1234)));
        filter.filter(second, chain).block();
        assertFalse(chainCalled.get());
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, second.getResponse().getStatusCode());
        assertEquals("60", second.getResponse().getHeaders().getFirst("Retry-After"));
    }

    @Test
    void internalPathsBlockedAtGateway() {
        assertTrue(JwtAuthFilter.isInternalPath(
                "/api/v1/orders/internal/delivery-profiles/ensure"));
        assertTrue(JwtAuthFilter.isInternalPath("/api/v1/auth/internal/users/3/rider-link"));
        assertFalse(JwtAuthFilter.isInternalPath("/api/v1/orders/partner/delivery/profile"));
        var filter = new JwtAuthFilter(SECRET);
        var exchange = MockServerWebExchange.from(MockServerHttpRequest
                .post("/api/v1/orders/internal/delivery-profiles/ensure")
                .header(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, "anything")
                .build());
        var called = new AtomicBoolean(false);
        filter.filter(exchange, recordingChain(called, new AtomicReference<>())).block();
        assertFalse(called.get());
        assertEquals(HttpStatus.NOT_FOUND, exchange.getResponse().getStatusCode());
    }
}
