package com.suvai.payment;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import java.util.*;
@RestController @RequestMapping("/api/v1/payments")
public class PaymentController {
    private final PaymentService service;
    public PaymentController(PaymentService s){this.service=s;}
    private static Long user(String h){ if(h==null||h.isBlank()) throw ApiException.unauthorized("Login required");
        try{return Long.parseLong(h);}catch(NumberFormatException e){throw ApiException.unauthorized("Invalid user");} }
    private static String cid(String c){return CorrelationIds.sanitizeOrGenerate(c);}
    @PostMapping public ApiResponse<PaymentService.PaymentView> pay(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value="Idempotency-Key",required=false) String key,
        @RequestBody PaymentService.PayRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.pay(user(u),key,req),cid(c)); }
    @GetMapping("/config") public ApiResponse<PaymentService.ProviderConfig> config(
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.config(),cid(c)); }
    @PostMapping("/razorpay/verify") public ApiResponse<PaymentService.PaymentView> verify(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestBody PaymentService.VerifyRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.verifyRazorpay(user(u),req),cid(c)); }
    /** Public at the gateway; authenticity comes from the webhook signature. */
    @PostMapping(value="/razorpay/webhook",consumes=MediaType.APPLICATION_JSON_VALUE)
    public Map<String,Object> webhook(@RequestBody String rawBody,
        @RequestHeader(value="X-Razorpay-Signature",required=false) String signature,
        @RequestHeader(value="X-Razorpay-Event-Id",required=false) String eventId){
        return service.handleWebhook(rawBody,signature,eventId); }
    @PostMapping("/{id}/refund") public ApiResponse<PaymentService.PaymentView> refund(
        @PathVariable Long id,@RequestBody(required=false) Map<String,Integer> body,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.refund(id,body==null?null:body.get("amount")),cid(c)); }
    @PostMapping("/refund-by-order/{orderId}") public ApiResponse<PaymentService.PaymentView> refundByOrder(
        @PathVariable String orderId,@RequestBody(required=false) Map<String,Integer> body,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.refundByOrder(orderId,body==null?null:body.get("amount")),cid(c)); }
    @GetMapping("/{id}") public ApiResponse<PaymentService.PaymentView> get(@PathVariable Long id,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.get(id),cid(c)); }
    @GetMapping("/by-order/{orderId}") public ApiResponse<List<PaymentService.PaymentView>> byOrder(
        @PathVariable String orderId,@RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.byOrder(orderId),cid(c)); }
}
