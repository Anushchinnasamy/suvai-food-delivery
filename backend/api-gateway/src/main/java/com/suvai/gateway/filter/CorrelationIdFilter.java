package com.suvai.gateway.filter;

import com.suvai.common.correlation.CorrelationIds;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

/** Ensures every request carries a correlation id, echoed on the response. */
@Component
public class CorrelationIdFilter implements GlobalFilter, Ordered {

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        String correlationId = CorrelationIds.sanitizeOrGenerate(
                exchange.getRequest().getHeaders().getFirst(CorrelationIds.HEADER));
        ServerWebExchange mutated = exchange.mutate()
                .request(r -> r.header(CorrelationIds.HEADER, correlationId))
                .build();
        mutated.getResponse().getHeaders().set(CorrelationIds.HEADER, correlationId);
        return chain.filter(mutated);
    }

    @Override
    public int getOrder() {
        return -100;
    }
}
