package com.suvai.profile;
import com.suvai.common.correlation.CorrelationIds;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.suvai.common.api.ApiResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestClient;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import java.util.HashMap;
import java.util.Map;
import java.math.BigDecimal;
/** Service-to-service clients; every call is failure-tolerant (profile still works if a peer is down). */
@Component
class AuthClient {
    @JsonIgnoreProperties(ignoreUnknown=true)
    record AuthUser(Long id,String name,String email,String mobile,String referralCode,String referredBy) {}
    private final RestClient http;
    AuthClient(@Value("${suvai.auth.base-url:http://localhost:8081}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    AuthUser user(Long userId){
        try{ var r=http.get().uri("/api/v1/auth/internal/users/{id}",userId).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<AuthUser>>() {});
            return r==null?null:r.data();
        }catch(Exception e){ return null; }
    }
    /**
     * Push a profile edit (name/email) to auth-service, which owns identity.
     * Unlike the read lookups this is NOT failure-tolerant for email changes:
     * conflicts/validation from auth are surfaced to the user as-is, and a
     * null return means auth was unreachable (caller decides).
     */
    AuthUser updateUser(Long userId,String name,String email){
        try{
            Map<String,String> body=new HashMap<>();
            if(name!=null) body.put("name",name);
            if(email!=null) body.put("email",email);
            var r=http.put().uri("/api/v1/auth/internal/users/{id}",userId).body(body).retrieve()
                    .body(new ParameterizedTypeReference<ApiResponse<AuthUser>>() {});
            return r==null?null:r.data();
        }catch(HttpStatusCodeException e){
            int s=e.getStatusCode().value();
            if(s==409) throw ApiException.conflict("An account with this email already exists");
            if(s==400) throw ApiException.validation("Enter a valid email address",Map.of("email","invalid"));
            if(s==404) throw ApiException.notFound("User",userId);
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,"Could not update profile right now. Please try again");
        }catch(Exception e){ return null; }
    }
    AuthUser byReferralCode(String code){
        try{ var r=http.get().uri("/api/v1/auth/internal/by-referral-code/{c}",code).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<AuthUser>>() {});
            return r==null?null:r.data();
        }catch(Exception e){ return null; }
    }
}
@Component
class CatalogClient {
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Restaurant(Long id,String name,String area,String cuisines,BigDecimal rating,
                      String deliveryTime,Integer costForTwo,String offerText,Boolean pureVeg,
                      Boolean openNow,BigDecimal distanceKm,String imageUrl) {}
    private final RestClient http;
    CatalogClient(@Value("${suvai.catalog.base-url:http://localhost:8082}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    Restaurant restaurant(Long id){
        try{ var r=http.get().uri("/api/v1/catalog/restaurants/{id}",id).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<Restaurant>>() {});
            return r==null?null:r.data();
        }catch(Exception e){ return null; }
    }
}
