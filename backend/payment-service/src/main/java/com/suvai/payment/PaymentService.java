package com.suvai.payment;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.suvai.common.error.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.util.*;
/**
 * Payment gateway with two providers behind one flow:
 *  - razorpay (test or live keys from env): creates a Razorpay order,
 *    payment stays PENDING until checkout signature / webhook verifies.
 *  - simulated (default without keys): no real money moves; decline
 *    simulation via UPI fail@okbank or card ending 0002.
 * COD and Suvai wallet never go through Razorpay.
 * Idempotent by Idempotency-Key: replay returns the original payment.
 */
@Service
public class PaymentService {
    public record PayRequest(String orderId,Integer amount,String method,String upiId,
                             String cardNumber,String bank) {}
    public record PaymentView(Long id,String orderId,Long userId,int amount,String method,String status,
                              String gatewayRef,String detailMasked,String failureReason,
                              int refundedAmount,Instant createdAt,String provider,
                              String razorpayKeyId,String razorpayOrderId,String razorpayPaymentId,
                              int amountPaise,boolean testMode) {}
    public record VerifyRequest(String razorpayOrderId,String razorpayPaymentId,String razorpaySignature) {}
    public record ProviderConfig(String provider,boolean razorpayEnabled,boolean testMode,String keyId) {}
    static final Set<String> METHODS=Set.of("UPI","CARD","NETBANKING","COD","WALLET");
    private final PaymentRepository repo;
    private final WebhookEventRepository webhookEvents;
    private final RazorpayProperties props;
    private final RazorpayClient razorpay;
    private final OrderConfirmClient orderConfirm;
    private final ObjectMapper mapper=new ObjectMapper();
    public PaymentService(PaymentRepository repo,WebhookEventRepository webhookEvents,
                          RazorpayProperties props,RazorpayClient razorpay,
                          OrderConfirmClient orderConfirm){
        this.repo=repo;this.webhookEvents=webhookEvents;this.props=props;
        this.razorpay=razorpay;this.orderConfirm=orderConfirm;
    }
    public ProviderConfig config(){
        boolean rzp=props.razorpayActive();
        return new ProviderConfig(props.effectiveProvider(),rzp,rzp&&props.testMode(),rzp?props.keyId:null);
    }

    @Transactional
    public PaymentView pay(Long userId, String idempotencyKey, PayRequest req){
        if(idempotencyKey==null||idempotencyKey.isBlank())
            throw ApiException.validation("Idempotency-Key header is required",Map.of("Idempotency-Key","required"));
        var existing=repo.findByIdempotencyKey(idempotencyKey);
        if(existing.isPresent()){
            if(!existing.get().userId.equals(userId))
                throw ApiException.conflict("Idempotency-Key already used");
            return view(existing.get());
        }
        if(req.orderId()==null||req.amount()==null||req.amount()<=0)
            throw ApiException.validation("orderId and a positive amount are required",Map.of());
        String method=req.method()==null?"":req.method().toUpperCase(Locale.ROOT);
        if(!METHODS.contains(method))
            throw ApiException.validation("Unsupported payment method: "+req.method(),Map.of("method",method));
        Payment p=new Payment(); p.orderId=req.orderId(); p.userId=userId; p.amount=req.amount();
        p.method=method; p.idempotencyKey=idempotencyKey;
        if(props.razorpayActive()&&Set.of("UPI","CARD","NETBANKING").contains(method)){
            // Razorpay collects the instrument in Checkout.js; we only create
            // the order here and confirm after signature/webhook verification.
            p.provider="razorpay";
            p.razorpayOrderId=razorpay.createOrder(req.amount()*100,req.orderId(),
                    Map.of("orderId",req.orderId(),"userId",String.valueOf(userId),"method",method));
            p.gatewayRef=p.razorpayOrderId;
            p.status="PENDING"; p.detailMasked="Razorpay"+(props.testMode()?" (test mode)":"");
            return view(repo.save(p));
        }
        p.provider="simulated";
        p.gatewayRef="pay_"+UUID.randomUUID().toString().replace("-","").substring(0,20);
        String decline=declineReason(method,req);
        p.detailMasked=mask(method,req);
        if(decline!=null){ p.status="DECLINED"; p.failureReason=decline; }
        else p.status = method.equals("COD") ? "COD_PENDING" : "SUCCESS";
        return view(repo.save(p));
    }
    static String declineReason(String method, PayRequest req){
        if(method.equals("UPI") && req.upiId()!=null
            && req.upiId().toLowerCase(Locale.ROOT).contains("fail@okbank"))
            return "UPI payment declined by bank (simulated). Try another UPI id or method.";
        if(method.equals("CARD") && req.cardNumber()!=null
            && req.cardNumber().replaceAll("[^0-9]","").endsWith("0002"))
            return "Card declined by issuer (simulated). Try another card or method.";
        return null;
    }
    static String mask(String method, PayRequest req){
        return switch(method){
            case "UPI" -> req.upiId()==null?null:req.upiId().replaceAll("(?<=.).(?=[^@]*@)","*");
            case "CARD" -> { String d=req.cardNumber()==null?"":req.cardNumber().replaceAll("[^0-9]","");
                yield d.length()>=4?"Card •••• "+d.substring(d.length()-4):"Card"; }
            case "NETBANKING" -> req.bank();
            default -> method;
        };
    }
    /** Checkout handler callback: verify HMAC signature, then confirm the order. */
    @Transactional
    public PaymentView verifyRazorpay(Long userId, VerifyRequest req){
        if(req==null||req.razorpayOrderId()==null||req.razorpayPaymentId()==null)
            throw ApiException.validation("razorpayOrderId and razorpayPaymentId are required",Map.of());
        Payment p=repo.findByRazorpayOrderId(req.razorpayOrderId())
            .orElseThrow(()->ApiException.notFound("Razorpay payment",req.razorpayOrderId()));
        if(!p.userId.equals(userId)) throw ApiException.forbidden("This payment belongs to another user");
        if(p.status.equals("SUCCESS")){ orderConfirm.paymentConfirmed(p.orderId,p.gatewayRef); return view(p); }
        if(!RazorpaySignatures.verifyCheckout(props.keySecret,req.razorpayOrderId(),
                req.razorpayPaymentId(),req.razorpaySignature()))
            throw ApiException.unauthorized("Razorpay signature verification failed");
        p.razorpayPaymentId=req.razorpayPaymentId(); p.gatewayRef=req.razorpayPaymentId();
        p.status="SUCCESS"; p.failureReason=null; p.updatedAt=Instant.now();
        Payment saved=repo.save(p);
        orderConfirm.paymentConfirmed(saved.orderId,saved.gatewayRef);
        return view(saved);
    }
    /**
     * Razorpay webhook (public at the gateway, signature-verified here).
     * Idempotent by X-Razorpay-Event-Id: replays are acknowledged, not reapplied.
     * Returns a small status map for the controller to return as JSON.
     */
    @Transactional
    public Map<String,Object> handleWebhook(String rawBody,String signature,String eventId){
        if(!RazorpaySignatures.verifyWebhook(props.webhookSecret,rawBody,signature))
            throw ApiException.unauthorized("Webhook signature verification failed");
        JsonNode root;
        try{ root=mapper.readTree(rawBody); }
        catch(Exception e){ throw ApiException.validation("Invalid webhook payload",Map.of()); }
        String event=root.path("event").asText("");
        String evtId=(eventId==null||eventId.isBlank())
            ? event+":"+root.path("created_at").asText("")+":"+Integer.toHexString(rawBody.hashCode())
            : eventId;
        if(webhookEvents.findByEventId(evtId).isPresent())
            return Map.of("status","duplicate","event",event);
        String orderCode=null;
        JsonNode payment=root.path("payload").path("payment").path("entity");
        JsonNode refund=root.path("payload").path("refund").path("entity");
        switch(event){
            case "payment.captured" -> {
                var found=repo.findByRazorpayOrderId(payment.path("order_id").asText(""));
                if(found.isPresent()){ Payment p=found.get(); orderCode=p.orderId;
                    if(!p.status.equals("SUCCESS")){
                        p.razorpayPaymentId=payment.path("id").asText(p.razorpayPaymentId);
                        p.gatewayRef=p.razorpayPaymentId; p.status="SUCCESS";
                        p.failureReason=null; p.updatedAt=Instant.now(); repo.save(p);
                    }
                    orderConfirm.paymentConfirmed(p.orderId,p.gatewayRef);
                }
            }
            case "payment.failed" -> {
                var found=repo.findByRazorpayOrderId(payment.path("order_id").asText(""));
                if(found.isPresent()){ Payment p=found.get(); orderCode=p.orderId;
                    if(p.status.equals("PENDING")){
                        p.status="DECLINED";
                        p.failureReason=payment.path("error_description").asText("Payment failed at Razorpay");
                        p.updatedAt=Instant.now(); repo.save(p);
                        orderConfirm.paymentFailed(p.orderId,p.failureReason);
                    }
                }
            }
            case "refund.processed" -> {
                var found=repo.findByRazorpayPaymentId(refund.path("payment_id").asText(""));
                if(found.isPresent()){ Payment p=found.get(); orderCode=p.orderId;
                    int refundedPaise=refund.path("amount").asInt(0);
                    p.razorpayRefundId=refund.path("id").asText(p.razorpayRefundId);
                    if(refundedPaise>0) p.refundedAmount=Math.max(p.refundedAmount,refundedPaise/100);
                    p.status=p.refundedAmount>=p.amount?"REFUNDED":"PARTIALLY_REFUNDED";
                    p.updatedAt=Instant.now(); repo.save(p);
                }
            }
            default -> { /* acknowledged, not handled */ }
        }
        webhookEvents.save(new WebhookEvent(evtId,event,orderCode));
        return Map.of("status","ok","event",event);
    }
    @Transactional
    public PaymentView refund(Long userId, boolean privileged, Long paymentId, Integer amount){
        Payment p=repo.findById(paymentId).orElseThrow(()->ApiException.notFound("Payment",paymentId));
        requireOwner(userId,privileged,p);
        return doRefund(p,amount);
    }
    private static void requireOwner(Long userId, boolean privileged, Payment p){
        if(!privileged && (userId==null || !p.userId.equals(userId)))
            throw ApiException.notFound("Payment",p.id);
    }
    @Transactional
    public PaymentView refundByOrder(Long userId, boolean privileged, String orderId, Integer amount){
        Payment p=repo.findByOrderIdOrderByIdDesc(orderId).stream()
            .filter(x->privileged || (userId!=null && x.userId.equals(userId)))
            .filter(x->x.status.equals("SUCCESS")||x.status.equals("PARTIALLY_REFUNDED"))
            .findFirst().orElseThrow(()->ApiException.notFound("Successful payment for order",orderId));
        return doRefund(p,amount);
    }
    private PaymentView doRefund(Payment p, Integer amount){
        if(p.status.equals("REFUNDED")) return view(p); // idempotent replay
        if(!p.status.equals("SUCCESS")&&!p.status.equals("PARTIALLY_REFUNDED"))
            throw ApiException.conflict("Only a successful payment can be refunded (status "+p.status+")");
        int amt = amount==null ? p.amount-p.refundedAmount : amount;
        if(amt<=0||p.refundedAmount+amt>p.amount)
            throw ApiException.validation("Invalid refund amount",Map.of("amount",String.valueOf(amt)));
        if("razorpay".equals(p.provider)&&props.razorpayActive()&&p.razorpayPaymentId!=null)
            p.razorpayRefundId=razorpay.refund(p.razorpayPaymentId,amt*100);
        p.refundedAmount+=amt;
        p.status = p.refundedAmount>=p.amount ? "REFUNDED" : "PARTIALLY_REFUNDED";
        p.updatedAt=Instant.now();
        return view(repo.save(p));
    }
    @Transactional(readOnly=true)
    public PaymentView get(Long userId, boolean privileged, Long id){
        Payment p=repo.findById(id).orElseThrow(()->ApiException.notFound("Payment",id));
        requireOwner(userId,privileged,p);
        return view(p);
    }
    @Transactional(readOnly=true)
    public List<PaymentView> byOrder(Long userId, boolean privileged, String orderId){
        return repo.findByOrderIdOrderByIdDesc(orderId).stream()
            .filter(x->privileged || (userId!=null && x.userId.equals(userId)))
            .map(this::view).toList(); }
    PaymentView view(Payment p){ boolean rzp="razorpay".equals(p.provider);
        return new PaymentView(p.id,p.orderId,p.userId,p.amount,p.method,p.status,
        p.gatewayRef,p.detailMasked,p.failureReason,p.refundedAmount,p.createdAt,p.provider,
        rzp?props.keyId:null,p.razorpayOrderId,p.razorpayPaymentId,p.amount*100,rzp&&props.testMode()); }
}
