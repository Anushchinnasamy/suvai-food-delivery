package com.suvai.cart;
import com.suvai.common.correlation.CorrelationIds;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
/** Server-side pricing source: dish price/restaurant always come from catalog-service, never the client. */
@Component
public class CatalogClient {
    @JsonIgnoreProperties(ignoreUnknown=true)
    public record DishInfo(Long id, Long restaurantId, String restaurantName, String name,
                           int price, boolean veg, boolean restaurantOpen) {}
    private final RestClient http;
    public CatalogClient(@Value("${suvai.catalog.base-url:http://localhost:8082}") String baseUrl) {
        this.http = RestClient.builder().defaultHeader(CorrelationIds.INTERNAL_SERVICE_KEY_HEADER, System.getenv().getOrDefault("INTERNAL_SERVICE_KEY","")).baseUrl(baseUrl).build();
    }
    public DishInfo dish(Long dishId) {
        try {
            ApiResponse<DishInfo> r = http.get().uri("/api/v1/catalog/internal/dishes/{id}", dishId)
                .retrieve().body(new ParameterizedTypeReference<ApiResponse<DishInfo>>() {});
            if (r == null || r.data() == null) throw ApiException.notFound("Dish", dishId);
            return r.data();
        } catch (ApiException e) { throw e; }
          catch (RestClientResponseException e) {
            // Surface catalog's exact answer (e.g. dish deleted after a
            // reseed) instead of a generic unavailable message.
            String body=e.getResponseBodyAsString();
            String msg=null;
            if(body!=null){
                var m=java.util.regex.Pattern.compile("\"message\"\\s*:\\s*\"([^\"]+)\"").matcher(body);
                if(m.find()) msg=m.group(1);
            }
            if(e.getStatusCode().value()==404)
                throw ApiException.notFound("Dish",dishId);
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                "Catalog service error ("+e.getStatusCode().value()+")"
                +(msg==null?"":": "+msg)+"; please try again");
          }
          catch (Exception e) {
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                "Catalog service is unavailable ("+e.getClass().getSimpleName()
                +"); please try again");
        }
    }
}
