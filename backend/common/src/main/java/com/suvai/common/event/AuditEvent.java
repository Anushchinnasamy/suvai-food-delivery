package com.suvai.common.event;

import com.suvai.common.security.Role;

import java.time.Instant;
import java.util.Map;

/** Append-only audit record for account, order and payment actions. */
public record AuditEvent(
        String actorId,
        Role actorRole,
        String action,
        String entityType,
        String entityId,
        String correlationId,
        Instant occurredAt,
        Map<String, String> metadata
) {
    public static AuditEvent of(String actorId, Role actorRole, String action,
                                String entityType, String entityId, String correlationId) {
        return new AuditEvent(actorId, actorRole, action, entityType, entityId,
                correlationId, Instant.now(), Map.of());
    }
}
