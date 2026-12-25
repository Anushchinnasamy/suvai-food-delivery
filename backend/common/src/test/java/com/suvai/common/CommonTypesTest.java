package com.suvai.common;

import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import com.suvai.common.event.EventEnvelope;
import com.suvai.common.pagination.PageResponse;
import com.suvai.common.security.Role;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class CommonTypesTest {

    @Test
    void okResponseCarriesDataAndCorrelationId() {
        var response = ApiResponse.ok(Map.of("status", "up"), "corr-12345678");
        assertTrue(response.success());
        assertEquals("up", response.data().get("status"));
        assertNull(response.error());
        assertEquals("corr-12345678", response.correlationId());
        assertNotNull(response.timestamp());
    }

    @Test
    void errorResponseCarriesStructuredError() {
        var ex = ApiException.notFound("Order", "SUV-42");
        var response = ApiResponse.error(ex.toApiError(), "corr-12345678");
        assertFalse(response.success());
        assertNull(response.data());
        assertEquals("NOT_FOUND", response.error().code());
        assertEquals(404, ex.httpStatus());
    }

    @Test
    void validationExceptionKeepsFieldErrors() {
        var ex = ApiException.validation("Invalid cart", Map.of("quantity", "must be positive"));
        assertEquals(ErrorCode.VALIDATION_FAILED, ex.errorCode());
        assertEquals("must be positive", ex.toApiError().details().get("quantity"));
    }

    @Test
    void rolesParseFromJwtClaimAndExposeAuthority() {
        assertEquals(Role.CUSTOMER, Role.fromClaim("customer"));
        assertEquals(Role.RESTAURANT, Role.fromClaim("RESTAURANT"));
        assertNull(Role.fromClaim("superuser"));
        assertNull(Role.fromClaim(null));
        assertEquals("ROLE_DELIVERY", Role.DELIVERY.authority());
    }

    @Test
    void correlationIdSanitizationRejectsUnsafeValues() {
        assertEquals("abc-12345678", CorrelationIds.sanitizeOrGenerate("abc-12345678"));
        String generated = CorrelationIds.sanitizeOrGenerate("bad id with spaces!");
        assertNotEquals("bad id with spaces!", generated);
        assertEquals(36, generated.length());
        assertEquals(36, CorrelationIds.sanitizeOrGenerate(null).length());
    }

    @Test
    void pageResponseComputesTotalsAndHasMore() {
        var first = PageResponse.of(List.of("a", "b", "c"), 0, 3, 8);
        assertEquals(3, first.totalPages());
        assertTrue(first.hasMore());
        var last = PageResponse.of(List.of("g", "h"), 2, 3, 8);
        assertFalse(last.hasMore());
        assertEquals(0, PageResponse.clampPage(-5));
        assertEquals(20, PageResponse.clampSize(null));
        assertEquals(100, PageResponse.clampSize(10_000));
    }

    @Test
    void eventEnvelopeGeneratesIdAndTimestamp() {
        var event = EventEnvelope.of("order.placed", "SUV-42", "corr-1", Map.of("total", 516));
        assertNotNull(event.eventId());
        assertEquals("order.placed", event.eventType());
        assertEquals("SUV-42", event.aggregateId());
        assertNotNull(event.occurredAt());
    }
}
