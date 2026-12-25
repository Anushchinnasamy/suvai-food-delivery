package com.suvai.gateway.filter;

import com.suvai.common.correlation.CorrelationIds;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

import java.nio.charset.StandardCharsets;
import java.time.Instant;

/** Writes the standard ApiResponse error envelope as JSON from gateway filters. */
final class ErrorResponses {

    private ErrorResponses() {
    }

    static Mono<Void> write(ServerWebExchange exchange, HttpStatus status, String code, String message) {
        String correlationId = exchange.getRequest().getHeaders().getFirst(CorrelationIds.HEADER);
        if (correlationId == null) {
            correlationId = CorrelationIds.generate();
        }
        String body = """
                {"success":false,"data":null,"error":{"code":"%s","message":"%s","details":{}},\
                "correlationId":"%s","timestamp":"%s"}"""
                .formatted(code, escape(message), correlationId, Instant.now());
        exchange.getResponse().setStatusCode(status);
        exchange.getResponse().getHeaders().setContentType(MediaType.APPLICATION_JSON);
        exchange.getResponse().getHeaders().set(CorrelationIds.HEADER, correlationId);
        DataBuffer buffer = exchange.getResponse().bufferFactory()
                .wrap(body.getBytes(StandardCharsets.UTF_8));
        return exchange.getResponse().writeWith(Mono.just(buffer));
    }

    private static String escape(String value) {
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
