package com.suvai.order;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import org.springframework.web.bind.annotation.*;
import java.util.*;
@RestController
public class OrderController {
    private final OrderService service;
    private final String internalServiceKey;
    @org.springframework.beans.factory.annotation.Autowired
    public OrderController(OrderService s,
            @org.springframework.beans.factory.annotation.Value(
                "${suvai.internal.service-key:}") String internalServiceKey){
        this.service=s;
        this.internalServiceKey=internalServiceKey==null?"":internalServiceKey.trim(); }
    /** Test constructor. */
    OrderController(OrderService s){ this(s,"test-internal-key"); }
    private void requireInternalKey(String presented){
        boolean ok=!internalServiceKey.isBlank()&&presented!=null
            &&java.security.MessageDigest.isEqual(
                internalServiceKey.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                presented.trim().getBytes(java.nio.charset.StandardCharsets.UTF_8));
        if(!ok) throw ApiException.unauthorized("Internal service key required");
    }
    private static Long user(String h){ if(h==null||h.isBlank()) throw ApiException.unauthorized("Login required");
        try{return Long.parseLong(h);}catch(NumberFormatException e){throw ApiException.unauthorized("Invalid user");} }
    private static String cid(String c){return CorrelationIds.sanitizeOrGenerate(c);}
    /** Admin routes: the gateway forwards the JWT role; only ADMIN may pass. */
    private static void requireAdmin(String role){
        if(role==null||role.isBlank()) throw ApiException.unauthorized("Login required");
        String r=role.trim();
        if(!"ADMIN".equals(r)&&!"PLATFORM_ADMIN".equals(r))
            throw ApiException.forbidden("Admin access required");
    }
    /** Partner routes: gateway forwards X-User-Id + X-User-Role; the
     *  account link (restaurantId / rider) is enforced in the service. */
    private static Long requirePartner(String u,String role,String expected){
        Long userId=user(u); // 401 when missing/invalid
        if(role==null||role.isBlank()) throw ApiException.unauthorized("Login required");
        if(!expected.equals(role.trim()))
            throw ApiException.forbidden(expected.equals("RESTAURANT")
                ?"Restaurant access required":"Delivery access required");
        return userId;
    }
    @GetMapping("/api/v1/orders/coupons")
    public ApiResponse<List<OrderService.CouponView>> coupons(
        @RequestParam(defaultValue="0") int subtotal,@RequestParam(defaultValue="29") int deliveryFee,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.listCoupons(subtotal,deliveryFee),cid(c)); }
    @PostMapping("/api/v1/checkout/validate-coupon")
    public ApiResponse<OrderService.CouponView> validateCoupon(@RequestBody Map<String,Object> body,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.validateCoupon(String.valueOf(body.getOrDefault("code","")),
            ((Number)body.getOrDefault("subtotal",0)).intValue(),
            ((Number)body.getOrDefault("deliveryFee",29)).intValue()),cid(c)); }
    @PostMapping("/api/v1/orders")
    public ApiResponse<OrderService.OrderView> place(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value="Idempotency-Key",required=false) String key,
        @RequestBody OrderService.PlaceOrderRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.placeOrder(user(u),key,req),cid(c)); }
    @GetMapping("/api/v1/orders")
    public ApiResponse<List<OrderService.OrderView>> list(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.list(user(u)),cid(c)); }
    // ---- admin ----
    @GetMapping("/api/v1/orders/admin/delivery-partners")
    public ApiResponse<List<OrderService.DeliveryPartnerView>> adminDeliveryPartners(
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @RequestParam(required=false) String search,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireAdmin(role);
        return ApiResponse.ok(service.listDeliveryPartners(search),cid(c)); }
    @PostMapping("/api/v1/orders/admin/delivery-partners")
    public ApiResponse<OrderService.DeliveryPartnerView> adminCreateDeliveryPartner(
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @RequestBody(required=false) OrderService.DeliveryPartnerRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireAdmin(role);
        return ApiResponse.ok(service.createDeliveryPartner(req),cid(c)); }
    @PutMapping("/api/v1/orders/admin/delivery-partners/{id}")
    public ApiResponse<OrderService.DeliveryPartnerView> adminUpdateDeliveryPartner(
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable Long id,
        @RequestBody(required=false) OrderService.DeliveryPartnerRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireAdmin(role);
        return ApiResponse.ok(service.updateDeliveryPartner(id,req),cid(c)); }
    /** Deactivates the partner (active=false, online=false); never hard-deletes. */
    @DeleteMapping("/api/v1/orders/admin/delivery-partners/{id}")
    public ApiResponse<OrderService.DeliveryPartnerView> adminDeleteDeliveryPartner(
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable Long id,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireAdmin(role);
        return ApiResponse.ok(service.deactivateDeliveryPartner(id),cid(c)); }
    @GetMapping("/api/v1/orders/admin/orders")
    public ApiResponse<List<OrderService.OrderView>> adminOrders(
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @RequestParam(required=false) String search,
        @RequestParam(required=false) String status,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireAdmin(role);
        return ApiResponse.ok(service.adminOrders(search,status),cid(c)); }
    /** Complete order detail for the admin click-through view. */
    @GetMapping("/api/v1/orders/admin/orders/{code}")
    public ApiResponse<OrderService.AdminOrderDetail> adminOrderDetail(
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireAdmin(role);
        return ApiResponse.ok(service.adminOrderDetail(code),cid(c)); }
    @GetMapping("/api/v1/orders/admin/stats")
    public ApiResponse<OrderService.AdminStats> adminStats(
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireAdmin(role);
        return ApiResponse.ok(service.adminStats(),cid(c)); }
    @PostMapping("/api/v1/orders/admin/orders/{code}/status")
    public ApiResponse<OrderService.OrderView> adminOrderStatus(
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable String code,
        @RequestBody(required=false) OrderService.AdminStatusRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireAdmin(role);
        return ApiResponse.ok(service.adminTransition(code,req),cid(c)); }
    @PostMapping("/api/v1/orders/admin/orders/{code}/assign")
    public ApiResponse<OrderService.OrderView> adminAssignPartner(
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable String code,
        @RequestBody(required=false) OrderService.AssignPartnerRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireAdmin(role);
        return ApiResponse.ok(service.assignDeliveryPartner(code,req),cid(c)); }
    @PostMapping("/api/v1/orders/admin/orders/{code}/unassign")
    public ApiResponse<OrderService.OrderView> adminUnassignPartner(
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireAdmin(role);
        return ApiResponse.ok(service.unassignDeliveryPartner(code),cid(c)); }
    // ---- restaurant partner (X-User-Role: RESTAURANT, linked restaurantId) ----
    @GetMapping("/api/v1/orders/partner/restaurant/orders")
    public ApiResponse<List<OrderService.OrderView>> restaurantOrders(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @RequestParam(required=false) String search,
        @RequestParam(required=false) String status,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.restaurantOrders(
            requirePartner(u,role,"RESTAURANT"),search,status),cid(c)); }
    @GetMapping("/api/v1/orders/partner/restaurant/orders/{code}")
    public ApiResponse<OrderService.AdminOrderDetail> restaurantOrderDetail(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.restaurantOrderDetail(
            requirePartner(u,role,"RESTAURANT"),code),cid(c)); }
    @PostMapping("/api/v1/orders/partner/restaurant/orders/{code}/status")
    public ApiResponse<OrderService.OrderView> restaurantOrderStatus(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable String code,
        @RequestBody(required=false) OrderService.StatusRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.restaurantTransition(
            requirePartner(u,role,"RESTAURANT"),code,req),cid(c)); }
    // ---- delivery partner (X-User-Role: DELIVERY, linked rider) ----
    @GetMapping("/api/v1/orders/partner/delivery/profile")
    public ApiResponse<OrderService.DeliveryPartnerView> deliveryProfile(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.deliveryProfile(
            requirePartner(u,role,"DELIVERY")),cid(c)); }
    @PutMapping("/api/v1/orders/partner/delivery/profile")
    public ApiResponse<OrderService.DeliveryPartnerView> updateDeliveryProfile(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @RequestBody(required=false) OrderService.DeliveryProfileRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.updateDeliveryProfile(
            requirePartner(u,role,"DELIVERY"),req),cid(c)); }
    @PostMapping("/api/v1/orders/partner/delivery/online")
    public ApiResponse<OrderService.DeliveryPartnerView> deliveryOnline(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @RequestBody(required=false) OrderService.OnlineRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.setDeliveryOnline(
            requirePartner(u,role,"DELIVERY"),req),cid(c)); }
    @GetMapping("/api/v1/orders/partner/delivery/orders")
    public ApiResponse<List<OrderService.OrderView>> deliveryOrders(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.deliveryOrders(
            requirePartner(u,role,"DELIVERY")),cid(c)); }
    @GetMapping("/api/v1/orders/partner/delivery/orders/{code}")
    public ApiResponse<OrderService.AdminOrderDetail> deliveryOrderDetail(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.deliveryOrderDetail(
            requirePartner(u,role,"DELIVERY"),code),cid(c)); }
    @PostMapping("/api/v1/orders/partner/delivery/orders/{code}/accept")
    public ApiResponse<OrderService.OrderView> deliveryAccept(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.deliveryAccept(
            requirePartner(u,role,"DELIVERY"),code),cid(c)); }
    @PostMapping("/api/v1/orders/partner/delivery/orders/{code}/status")
    public ApiResponse<OrderService.OrderView> deliveryOrderStatus(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable String code,
        @RequestBody(required=false) OrderService.StatusRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.deliveryTransition(
            requirePartner(u,role,"DELIVERY"),code,req),cid(c)); }
    @PostMapping("/api/v1/orders/partner/delivery/orders/{code}/deliver")
    public ApiResponse<OrderService.OrderView> deliveryDeliver(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.USER_ROLE_HEADER,required=false) String role,
        @PathVariable String code,
        @RequestBody(required=false) OrderService.DeliverRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.deliveryDeliver(
            requirePartner(u,role,"DELIVERY"),code,req),cid(c)); }
    /**
     * Service-to-service (auth-service admin creation): ensure/auto-create
     * the rider profile for a DELIVERY account. Internal service key
     * required; the gateway never routes /internal/ paths.
     */
    @PostMapping("/api/v1/orders/internal/delivery-profiles/ensure")
    public ApiResponse<OrderService.EnsuredDeliveryProfile> ensureDeliveryProfile(
        @RequestHeader(value=CorrelationIds.INTERNAL_SERVICE_KEY_HEADER,required=false) String key,
        @RequestBody(required=false) OrderService.EnsureDeliveryProfileRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        requireInternalKey(key);
        return ApiResponse.ok(service.ensureDeliveryProfile(req),cid(c)); }
    /** Service-to-service read for tracking-service sync. */
    @GetMapping("/api/v1/orders/internal/{code}")
    public ApiResponse<OrderService.OrderView> getInternal(@PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.getInternal(code),cid(c)); }
    /** Service-to-service: payment-service confirms a verified Razorpay payment. */
    @PostMapping("/api/v1/orders/internal/{code}/payment-confirmed")
    public ApiResponse<OrderService.OrderView> paymentConfirmed(@PathVariable String code,
        @RequestBody(required=false) Map<String,String> body,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.confirmPayment(code,body==null?null:body.get("paymentRef")),cid(c)); }
    @PostMapping("/api/v1/orders/internal/{code}/payment-failed")
    public ApiResponse<OrderService.OrderView> paymentFailed(@PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.paymentFailed(code),cid(c)); }
    @GetMapping("/api/v1/orders/{code}")
    public ApiResponse<OrderService.OrderView> get(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,@PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.get(user(u),code),cid(c)); }
    @PostMapping("/api/v1/orders/{code}/cancel")
    public ApiResponse<OrderService.OrderView> cancel(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,@PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.cancel(user(u),code),cid(c)); }
    @PostMapping("/api/v1/orders/{code}/advance")
    public ApiResponse<OrderService.OrderView> advance(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,@PathVariable String code,
        @RequestBody(required=false) Map<String,String> body,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        String to=body==null?null:body.get("toStatus");
        if(to==null){ var cur=service.get(user(u),code).status();
            int i=OrderService.FLOW.indexOf(cur);
            to=i>=0&&i<OrderService.FLOW.size()-1?OrderService.FLOW.get(i+1):cur; }
        return ApiResponse.ok(service.transition(user(u),code,to,"Manual advance"),cid(c)); }
    @GetMapping("/api/v1/orders/{code}/reorder")
    public ApiResponse<Map<String,Object>> reorder(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,@PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.reorder(user(u),code),cid(c)); }
    @GetMapping("/api/v1/orders/{code}/invoice")
    public ApiResponse<Map<String,Object>> invoice(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,@PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.invoice(user(u),code),cid(c)); }
}
