package com.suvai.common.api;

import com.suvai.common.error.ApiError;

import java.time.Instant;

/**
 * Standard response envelope returned by every Suvai API.
 * Exactly one of {@code data} / {@code error} is non-null.
 */
public record ApiResponse<T>(
        boolean success,
        T data,
        ApiError error,
        String correlationId,
        Instant timestamp
) {
    public static <T> ApiResponse<T> ok(T data, String correlationId) {
        return new ApiResponse<>(true, data, null, correlationId, Instant.now());
    }

    public static <T> ApiResponse<T> error(ApiError error, String correlationId) {
        return new ApiResponse<>(false, null, error, correlationId, Instant.now());
    }
}
