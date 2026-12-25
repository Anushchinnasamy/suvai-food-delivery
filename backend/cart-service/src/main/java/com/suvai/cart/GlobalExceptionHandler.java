package com.suvai.cart;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiError;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import java.util.*;
@RestControllerAdvice
public class GlobalExceptionHandler {
    private static final Logger log=LoggerFactory.getLogger(GlobalExceptionHandler.class);
    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ApiResponse<Void>> handle(ApiException ex, HttpServletRequest r) {
        return ResponseEntity.status(ex.httpStatus()).body(ApiResponse.error(ex.toApiError(), cid(r)));
    }
    /** Unknown endpoint (e.g. frontend newer than the running backend jar):
     *  surface a precise 404 instead of masking it as a generic 500. */
    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiResponse<Void>> handle(NoResourceFoundException ex, HttpServletRequest r) {
        log.warn("No handler for {} {} - backend may need rebuild/restart",r.getMethod(),r.getRequestURI());
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(ApiResponse.error(
            new ApiError(ErrorCode.NOT_FOUND.name(),
                "Endpoint not found: "+r.getMethod()+" "+r.getRequestURI()
                +". The running backend may be older than the frontend - rebuild the backend (mvn -DskipTests install) and restart services, then retry.",
                Map.of("path",r.getRequestURI())),cid(r)));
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
        log.error("Unhandled error on {} {}",r.getMethod(),r.getRequestURI(),ex);
        String detail=ex.getClass().getSimpleName()
            +(ex.getMessage()==null||ex.getMessage().isBlank()?"":": "+ex.getMessage());
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(ApiResponse.error(
            new ApiError(ErrorCode.INTERNAL_ERROR.name(),
                "Something went wrong ("+detail+"). Please try again",
                Map.of("exception",detail,"path",r.getRequestURI())),cid(r)));
    }
    private static String cid(HttpServletRequest r){return CorrelationIds.sanitizeOrGenerate(r.getHeader(CorrelationIds.HEADER));}
}
