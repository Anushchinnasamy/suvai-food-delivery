package com.suvai.catalog;

import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiError;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.LinkedHashMap;
import java.util.Map;

/** Converts exceptions to the shared structured error envelope. */
@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ApiResponse<Void>> handle(ApiException ex, HttpServletRequest request) {
        return ResponseEntity.status(ex.httpStatus())
                .body(ApiResponse.error(ex.toApiError(), cid(request)));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiResponse<Void>> handle(MethodArgumentNotValidException ex,
                                                    HttpServletRequest request) {
        Map<String, String> fields = new LinkedHashMap<>();
        ex.getBindingResult().getFieldErrors()
                .forEach(e -> fields.put(e.getField(), e.getDefaultMessage()));
        ApiError error = new ApiError(ErrorCode.VALIDATION_FAILED.name(),
                "Please fix the highlighted fields", fields);
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.error(error, cid(request)));
    }

    /** Backstop for unique-constraint races the service pre-check missed. */
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ApiResponse<Void>> handle(DataIntegrityViolationException ex,
                                                    HttpServletRequest request) {
        ApiError error = new ApiError(ErrorCode.CONFLICT.name(),
                "That change conflicts with existing catalog data");
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(ApiResponse.error(error, cid(request)));
    }

    /** Malformed JSON / wrong field types in an admin request body. */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiResponse<Void>> handle(HttpMessageNotReadableException ex,
                                                    HttpServletRequest request) {
        ApiError error = new ApiError(ErrorCode.VALIDATION_FAILED.name(),
                "Request body could not be read; check field types");
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.error(error, cid(request)));
    }

    /** Non-numeric id / restaurantId style query or path values. */
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ApiResponse<Void>> handle(MethodArgumentTypeMismatchException ex,
                                                    HttpServletRequest request) {
        ApiError error = new ApiError(ErrorCode.VALIDATION_FAILED.name(),
                "Invalid value for '" + ex.getName() + "'",
                Map.of(ex.getName(), "Invalid value"));
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(ApiResponse.error(error, cid(request)));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Void>> handle(Exception ex, HttpServletRequest request) {
        ApiError error = new ApiError(ErrorCode.INTERNAL_ERROR.name(),
                "Something went wrong. Please try again");
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResponse.error(error, cid(request)));
    }

    private static String cid(HttpServletRequest request) {
        return CorrelationIds.sanitizeOrGenerate(request.getHeader(CorrelationIds.HEADER));
    }
}
