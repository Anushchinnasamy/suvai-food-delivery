package com.suvai.common.error;

import java.util.Map;

/** Structured error body. {@code code} is stable for clients; {@code message} is human-readable. */
public record ApiError(String code, String message, Map<String, String> details) {

    public ApiError(String code, String message) {
        this(code, message, Map.of());
    }

    public static ApiError of(ErrorCode errorCode, String message) {
        return new ApiError(errorCode.name(), message);
    }
}
