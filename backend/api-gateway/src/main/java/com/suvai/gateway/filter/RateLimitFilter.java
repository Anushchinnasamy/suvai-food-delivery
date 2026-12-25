package com.suvai.gateway.filter;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Per-IP token-bucket rate limiter.
 * Local implementation: buckets in memory (single gateway instance, no
 * Redis needed). Production design moves this to Redis so limits hold
 * across replicas — see docs/kafka-redis-production-design.md.
 */
@Component
public class RateLimitFilter implements GlobalFilter, Ordered {

    private final int capacity;
    private final double refillPerSecond;
    private final ConcurrentHashMap<String, AtomicReference<Bucket>> buckets = new ConcurrentHashMap<>();

    private record Bucket(double tokens, long lastRefillMillis) {
    }

    public RateLimitFilter(
            @Value("${suvai.gateway.rate-limit.capacity:120}") int capacity,
            @Value("${suvai.gateway.rate-limit.refill-per-minute:120}") int refillPerMinute) {
        this.capacity = capacity;
        this.refillPerSecond = refillPerMinute / 60.0;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        if (!tryAcquire(clientIp(exchange))) {
            exchange.getResponse().getHeaders().set("Retry-After", "60");
            return ErrorResponses.write(exchange, HttpStatus.TOO_MANY_REQUESTS,
                    "RATE_LIMITED", "Too many requests, please retry shortly");
        }
        return chain.filter(exchange);
    }

    /** Visible for tests. */
    public boolean tryAcquire(String key) {
        long now = System.currentTimeMillis();
        AtomicReference<Bucket> ref = buckets.computeIfAbsent(key,
                k -> new AtomicReference<>(new Bucket(capacity, now)));
        while (true) {
            Bucket current = ref.get();
            double elapsedSeconds = (now - current.lastRefillMillis()) / 1000.0;
            double refilled = Math.min(capacity, current.tokens() + elapsedSeconds * refillPerSecond);
            if (refilled < 1.0) {
                return false;
            }
            if (ref.compareAndSet(current, new Bucket(refilled - 1.0, now))) {
                return true;
            }
        }
    }

    private String clientIp(ServerWebExchange exchange) {
        String forwarded = exchange.getRequest().getHeaders().getFirst("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        var address = exchange.getRequest().getRemoteAddress();
        return address == null ? "unknown" : address.getAddress().getHostAddress();
    }

    @Override
    public int getOrder() {
        return -90;
    }
}
