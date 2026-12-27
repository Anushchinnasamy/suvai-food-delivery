package com.suvai.notification;
import com.suvai.common.correlation.CorrelationIds;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
/**
 * Downstream services trust gateway-forwarded identity headers, so
 * they must only accept calls from the gateway / peer services.
 * Every /api/v1 call must carry the shared internal service key
 * (gateway injects it after stripping any client-supplied value;
 * service-to-service clients send it directly). Direct public calls
 * to a service URL without the key are rejected, so X-User-Id /
 * X-User-Role cannot be spoofed by bypassing the gateway.
 * Razorpay webhook is exempt (signature-verified). When no key is
 * configured (local dev), only loopback callers are allowed.
 */
@Component
public class InternalKeyFilter extends OncePerRequestFilter {
    private final String serviceKey;
    public InternalKeyFilter(@Value("${suvai.internal.service-key:}") String serviceKey) {
        this.serviceKey = serviceKey == null ? "" : serviceKey.trim();
    }
    @Override protected boolean shouldNotFilter(HttpServletRequest req) {
        String p = req.getRequestURI();
        return !p.startsWith("/api/v1/")
            || p.equals("/api/v1/payments/razorpay/webhook");
    }
    @Override protected void doFilterInternal(HttpServletRequest req,
            HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        boolean ok;
        if (!serviceKey.isBlank()) {
            String presented = req.getHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER);
            ok = presented != null && MessageDigest.isEqual(
                presented.getBytes(StandardCharsets.UTF_8),
                serviceKey.getBytes(StandardCharsets.UTF_8));
        } else {
            String addr = req.getRemoteAddr();
            ok = "127.0.0.1".equals(addr) || "::1".equals(addr) || "0:0:0:0:0:0:0:1".equals(addr);
        }
        if (!ok) {
            res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            res.setContentType("application/json");
            res.getWriter().write("{\"success\":false,\"error\":{\"code\":\"UNAUTHORIZED\",\"message\":\"Direct service access is not allowed\"}}");
            return;
        }
        chain.doFilter(req, res);
    }
}
