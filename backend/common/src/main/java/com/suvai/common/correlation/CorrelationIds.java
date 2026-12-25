package com.suvai.common.correlation;

import java.util.UUID;

/** Correlation-id conventions so one request can be traced across services. */
public final class CorrelationIds {

    public static final String HEADER = "X-Correlation-Id";
    public static final String USER_ID_HEADER = "X-User-Id";
    public static final String USER_ROLE_HEADER = "X-User-Role";

    private CorrelationIds() {
    }

    public static String generate() {
        return UUID.randomUUID().toString();
    }

    /** Returns the incoming id if it looks sane, otherwise a fresh one. */
    public static String sanitizeOrGenerate(String incoming) {
        if (incoming != null && incoming.matches("[A-Za-z0-9._-]{8,128}")) {
            return incoming;
        }
        return generate();
    }
}
