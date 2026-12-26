package com.suvai.order;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import org.springframework.web.bind.annotation.*;
import java.util.*;
@RestController
public class OrderController {
    private final OrderService service;
    public OrderController(OrderService s){this.service=s;}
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
