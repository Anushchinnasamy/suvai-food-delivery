package com.suvai.notification;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiError;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;
import java.util.*;
@RestControllerAdvice
public class GlobalExceptionHandler {
    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ApiResponse<Void>> handle(ApiException ex, HttpServletRequest r) {
        return ResponseEntity.status(ex.httpStatus()).body(ApiResponse.error(ex.toApiError(), cid(r)));
    }
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiResponse<Void>> handle(MethodArgumentNotValidException ex, HttpServletRequest r) {
        Map<String,String> f=new LinkedHashMap<>();
        ex.getBindingResult().getFieldErrors().forEach(e->f.put(e.getField(),e.getDefaultMessage()));
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(ApiResponse.error(
            new ApiError(ErrorCode.VALIDATION_FAILED.name(),"Please fix the highlighted fields",f),cid(r)));
    }
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Void>> handle(Exception ex, HttpServletRequest r) {
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(ApiResponse.error(
            new ApiError(ErrorCode.INTERNAL_ERROR.name(),"Something went wrong. Please try again"),cid(r)));
    }
    private static String cid(HttpServletRequest r){return CorrelationIds.sanitizeOrGenerate(r.getHeader(CorrelationIds.HEADER));}
}
