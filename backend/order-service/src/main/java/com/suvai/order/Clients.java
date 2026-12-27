package com.suvai.order;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import java.util.*;
/** Service-to-service clients (direct localhost URLs locally; service discovery in production). */
@Component
class CartClient {
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Item(Long id,Long dishId,String name,boolean veg,int unitPrice,int addonTotal,
                List<String> addons,String spiceLevel,String instructions,int quantity,int lineTotal) {}
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Bill(int itemSubtotal,int deliveryFee,int gst,int platformFee,int total) {}
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Cart(Long id,Long userId,Long restaurantId,String restaurantName,List<Item> items,int itemCount,Bill bill) {}
    private final RestClient http;
    CartClient(@Value("${suvai.cart.base-url:http://localhost:8083}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    Cart cart(Long userId){
        try{ var r=http.get().uri("/api/v1/cart/internal/{u}",userId).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<Cart>>() {});
            if(r==null||r.data()==null) throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,"Cart unavailable");
            return r.data();
        }catch(ApiException e){throw e;}catch(Exception e){
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,"Cart service is unavailable; is it running on 8083?"); }
    }
    void clear(Long userId){ try{ http.delete().uri("/api/v1/cart/internal/{u}",userId).retrieve().toBodilessEntity(); }
        catch(Exception ignored){ /* order already placed; cart clear is best-effort */ } }
}
@Component
class PaymentClient {
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Payment(Long id,String orderId,int amount,String method,String status,String gatewayRef,String failureReason,
                   String provider,String razorpayKeyId,String razorpayOrderId,int amountPaise,boolean testMode) {}
    private final RestClient http;
    PaymentClient(@Value("${suvai.payment.base-url:http://localhost:8085}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    Payment pay(Long userId,String idempotencyKey,Map<String,Object> body){
        try{ var r=http.post().uri("/api/v1/payments")
                .header(CorrelationIds.USER_ID_HEADER,String.valueOf(userId))
                .header("Idempotency-Key",idempotencyKey).body(body).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<Payment>>() {});
            if(r==null||r.data()==null) throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,"Payment unavailable");
            return r.data();
        }catch(ApiException e){throw e;}catch(Exception e){
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,"Payment service is unavailable; is it running on 8085?"); }
    }
    java.util.List<Payment> byOrder(Long userId,String orderCode){
        try{ var r=http.get().uri("/api/v1/payments/by-order/{c}",orderCode)
                .header(CorrelationIds.USER_ID_HEADER,String.valueOf(userId)).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<java.util.List<Payment>>>() {});
            return r==null||r.data()==null?java.util.List.of():r.data();
        }catch(Exception e){ return java.util.List.of(); }
    }
    void refundByOrder(Long userId,String orderCode){
        try{ http.post().uri("/api/v1/payments/refund-by-order/{c}",orderCode)
                .header(CorrelationIds.USER_ID_HEADER,String.valueOf(userId))
                .body(Map.of()).retrieve().toBodilessEntity(); }
        catch(Exception e){ throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
            "Refund could not be processed right now; please retry cancellation"); }
    }
}
@Component
class WalletClient {
    private final RestClient http;
    WalletClient(@Value("${suvai.profile.base-url:http://localhost:8088}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    /**
     * Phase 4: profile-service owns the wallet, so this really debits
     * (idempotent per order, balance-guarded). An insufficient-balance
     * rejection fails checkout; only an unreachable profile service falls
     * back to the documented simulated debit so local checkout completes.
     */
    String debit(Long userId,int amount,String orderCode){
        try{ http.post().uri("/api/v1/wallet/internal/debit")
                .header(CorrelationIds.USER_ID_HEADER,String.valueOf(userId))
                .body(Map.of("amount",amount,"orderId",orderCode,"reason","Order payment",
                    "idempotencyKey","order-debit-"+orderCode))
                .retrieve().toBodilessEntity();
            return "WALLET_DEBITED";
        }catch(org.springframework.web.client.HttpClientErrorException e){
            throw new ApiException(ErrorCode.UNPROCESSABLE,
                "Insufficient Suvai wallet balance. Add money in Profile or choose another payment method.");
        }catch(Exception e){ return "WALLET_SIMULATED"; }
    }
    /** Refund a wallet-paid cancellation back into the wallet (idempotent). */
    boolean credit(Long userId,int amount,String orderCode,String reason){
        try{ http.post().uri("/api/v1/wallet/internal/credit")
                .header(CorrelationIds.USER_ID_HEADER,String.valueOf(userId))
                .body(Map.of("amount",amount,"orderId",orderCode,"reason",reason,
                    "idempotencyKey","refund-"+orderCode))
                .retrieve().toBodilessEntity();
            return true;
        }catch(Exception e){ return false; }
    }
}
@Component
class NotificationClient {
    private final RestClient http;
    NotificationClient(@Value("${suvai.notification.base-url:http://localhost:8087}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    /** Best-effort: a notification failure must never break the order flow. */
    void notify(Long userId,String type,String title,String body,String orderCode){
        try{ http.post().uri("/api/v1/notifications/internal")
                .body(Map.of("userId",userId,"type",type,"title",title,"body",body,"orderId",orderCode))
                .retrieve().toBodilessEntity();
        }catch(Exception ignored){ /* notification centre is best-effort */ }
    }
}
@Component
class ProfileClient {
    private final RestClient http;
    ProfileClient(@Value("${suvai.profile.base-url:http://localhost:8088}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    /** Best-effort delivered hook: loyalty points + referral reward in profile-service. */
    void orderDelivered(Long userId,String orderCode,int orderTotal){
        try{ http.post().uri("/api/v1/profile/internal/order-delivered")
                .body(Map.of("userId",userId,"orderCode",orderCode,"orderTotal",orderTotal))
                .retrieve().toBodilessEntity();
        }catch(Exception ignored){ /* loyalty/referral are best-effort */ }
    }
}

@Component
class AuthClient {
    /** Mirrors auth-service UserView; restaurantId links a RESTAURANT
     *  account to its catalog restaurant, riderId a DELIVERY account to
     *  its delivery-partner row (stored as text there). */
    @JsonIgnoreProperties(ignoreUnknown=true)
    record User(Long id,String name,String email,String mobile,String role,
                Long restaurantId,String riderId) {}
    private final RestClient http;
    private final String serviceKey;
    AuthClient(@Value("${suvai.auth.base-url:http://localhost:8081}") String base,
               @Value("${suvai.internal.service-key:}") String serviceKey){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build();
        this.serviceKey=serviceKey==null?"":serviceKey.trim(); }
    /** Best-effort enrichment for the admin order detail; null when unavailable. */
    User user(Long userId){
        try{ var r=http.get().uri("/api/v1/auth/internal/users/{id}",userId).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<User>>() {});
            return r==null?null:r.data();
        }catch(Exception e){ return null; }
    }
    /**
     * Strict read for partner authorisation: null only when the account
     * genuinely does not exist (404); an unreachable auth service is a
     * 503, never silently treated as "not linked".
     */
    /**
     * Record the auto-created rider profile id on the auth account
     * (internal, service-key protected). Best-effort for dashboard loads:
     * the profile's linkedUserId already resolves the rider, and a blank
     * auth riderId simply retries this link on the next load.
     */
    boolean linkRider(Long userId,Long riderProfileId,boolean replaceStale){
        try{ http.put().uri("/api/v1/auth/internal/users/{id}/rider-link",userId)
                .header(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER,serviceKey)
                .body(Map.of("riderId",String.valueOf(riderProfileId),
                    "replaceStale",replaceStale))
                .retrieve().toBodilessEntity();
            return true;
        }catch(Exception e){ return false; }
    }
    User requireUser(Long userId){
        try{ var r=http.get().uri("/api/v1/auth/internal/users/{id}",userId).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<User>>() {});
            return r==null?null:r.data();
        }catch(org.springframework.web.client.HttpClientErrorException.NotFound e){
            return null;
        }catch(Exception e){
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                "Account service is unavailable; please retry shortly"); }
    }
}
@Component
class TrackingClient {
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Tracking(String orderCode,String status,String deliveryOtp) {}
    private final RestClient http;
    TrackingClient(@Value("${suvai.tracking.base-url:http://localhost:8086}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    /**
     * The delivery OTP is a random 4-digit code generated and stored by
     * tracking-service (tracking_records.delivery_otp, created lazily on
     * first tracking read) — it is not derivable from the order, so the
     * rider-entered code is verified against tracking-service's record
     * via its existing internal init/sync endpoint, which returns the
     * stored OTP (creating the record first if the customer has not
     * opened tracking yet; the customer then sees the same code).
     * Any failure is a 503: an order is never delivered unverified.
     */
    String deliveryOtp(String orderCode,Long customerUserId){
        try{ var r=http.post().uri("/api/v1/tracking/internal/orders/{code}/init",orderCode)
                .body(Map.of("userId",customerUserId)).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<Tracking>>() {});
            if(r==null||r.data()==null||r.data().deliveryOtp()==null
                    ||r.data().deliveryOtp().isBlank())
                throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                    "Delivery OTP could not be verified right now; please retry");
            return r.data().deliveryOtp();
        }catch(ApiException e){throw e;}catch(Exception e){
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                "Delivery OTP could not be verified right now; please retry"); }
    }
}
@Component
class CatalogClient {
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Restaurant(Long id,String name,String area,String cuisines,java.math.BigDecimal rating,
                      int ratingCount,String deliveryTime,int costForTwo,boolean pureVeg,
                      boolean openNow) {}
    private final RestClient http;
    CatalogClient(@Value("${suvai.catalog.base-url:http://localhost:8082}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    /** Best-effort enrichment; inactive restaurants 404 here and stay name-only. */
    Restaurant restaurant(Long restaurantId){
        try{ var r=http.get().uri("/api/v1/catalog/restaurants/{id}",restaurantId).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<Restaurant>>() {});
            return r==null?null:r.data();
        }catch(Exception e){ return null; }
    }
}
@Component
class GroupClient {
    @JsonIgnoreProperties(ignoreUnknown=true)
    record MemberSplit(Long userId,String displayName,boolean host,int itemCount,int subtotal,
                       java.math.BigDecimal equalShare) {}
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Split(List<MemberSplit> members) {}
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Group(String code,Long hostUserId,String hostName,String status,
                 java.time.Instant createdAt,int memberCount,int itemCount,int subtotal,
                 int deliveryFee,int grandTotal,Split split,String orderCode,
                 java.time.Instant orderedAt) {}
    private final RestClient http;
    GroupClient(@Value("${suvai.cart.base-url:http://localhost:8083}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    /** Null for solo orders (cart-service 404s) and when cart is unavailable. */
    Group byOrderCode(String orderCode){
        try{ var r=http.get().uri("/api/v1/cart/groups/internal/by-order/{code}",orderCode)
                .retrieve().body(new ParameterizedTypeReference<ApiResponse<Group>>() {});
            return r==null?null:r.data();
        }catch(Exception e){ return null; }
    }
}
