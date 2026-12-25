package com.suvai.cart;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import static org.junit.jupiter.api.Assertions.*;
class GlobalExceptionHandlerTest {
    @Test void unknownEndpointIsPrecise404NotGeneric500(){
        var req=new MockHttpServletRequest("POST","/api/v1/cart/groups/RCFG4N/checkout");
        var res=new GlobalExceptionHandler().handle(
            new NoResourceFoundException(HttpMethod.POST,"/api/v1/cart/groups/RCFG4N/checkout"),req);
        assertEquals(404,res.getStatusCode().value());
        assertTrue(res.getBody().error().message().contains("Endpoint not found"));
        assertTrue(res.getBody().error().message().contains("rebuild"));
    }
    @Test void genericErrorCarriesExactCause(){
        var req=new MockHttpServletRequest("POST","/api/v1/cart/groups/RCFG4N/checkout");
        var res=new GlobalExceptionHandler().handle(new IllegalStateException("boom-detail"),req);
        assertEquals(500,res.getStatusCode().value());
        assertTrue(res.getBody().error().message().contains("boom-detail"));
    }
}
