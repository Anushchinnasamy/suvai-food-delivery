package com.suvai.common.event;

import java.time.Instant;
import java.util.UUID;

/**
 * Envelope for domain events published through the transactional outbox
 * (e.g. {@code order.placed}, {@code payment.succeeded},
 * {@code order.delivered}). Locally the outbox relay dispatches these as
 * in-process Spring events; in the production design the same envelope is
 * published to Kafka — see docs/kafka-redis-production-design.md.
 * Consumers must be idempotent: delivery is at-least-once.
 */
public record EventEnvelope<T>(
        String eventId,
        String eventType,
        String aggregateId,
        String correlationId,
        Instant occurredAt,
        T payload
) {
    public static <T> EventEnvelope<T> of(String eventType, String aggregateId,
                                          String correlationId, T payload) {
        return new EventEnvelope<>(UUID.randomUUID().toString(), eventType,
                aggregateId, correlationId, Instant.now(), payload);
    }
}
