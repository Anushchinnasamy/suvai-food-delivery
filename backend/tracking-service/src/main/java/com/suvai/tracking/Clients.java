package com.suvai.tracking;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import java.time.Instant;
import java.util.*;
/** Order-service client: tracking lazily syncs/mirrors order status from here. */
@Component
class OrderClient {
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Item(Long dishId,String name,boolean veg,int unitPrice,int quantity,int lineTotal) {}
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Event(String fromStatus,String toStatus,String note,Instant createdAt) {}
    /** Admin-assigned delivery partner from order-service (null when unassigned). */
    @JsonIgnoreProperties(ignoreUnknown=true)
    record DeliveryPartner(Long id,String name,String phone,String area,String vehicle,
                           boolean online,double rating,int trips) {}
    @JsonIgnoreProperties(ignoreUnknown=true)
    record Order(Long id,String orderCode,Long userId,String status,String restaurantName,Long restaurantId,
                 List<Item> items,String address,String receiverName,int total,String paymentMethod,
                 String paymentStatus,int tip,int etaMinutes,Integer originalEtaMinutes,
                 Instant scheduledAt,Instant createdAt,List<Event> events,
                 DeliveryPartner deliveryPartner) {}
    private final RestClient http;
    OrderClient(@Value("${suvai.order.base-url:http://localhost:8084}") String base){
        http=RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(base).build(); }
    Order order(String code){
        try{ var r=http.get().uri("/api/v1/orders/internal/{c}",code).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<Order>>() {});
            if(r==null||r.data()==null) throw ApiException.notFound("Order",code);
            return r.data();
        }catch(HttpClientErrorException.NotFound e){ throw ApiException.notFound("Order",code);
        }catch(ApiException e){throw e;}catch(Exception e){
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                "Order service is unavailable; is it running on 8084?"); }
    }
    Order cancel(Long userId,String code){
        try{ var r=http.post().uri("/api/v1/orders/{c}/cancel",code)
                .header(CorrelationIds.USER_ID_HEADER,String.valueOf(userId)).body(Map.of()).retrieve()
                .body(new ParameterizedTypeReference<ApiResponse<Order>>() {});
            if(r==null||r.data()==null) throw ApiException.notFound("Order",code);
            return r.data();
        }catch(HttpClientErrorException e){
            throw ApiException.conflict("Order can no longer be cancelled");
        }catch(ApiException e){throw e;}catch(Exception e){
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                "Order service is unavailable; is it running on 8084?"); }
    }
}
