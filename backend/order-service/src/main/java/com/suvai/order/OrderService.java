package com.suvai.order;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.util.*;
@Service
public class OrderService {
    public static final List<String> FLOW=List.of("PLACED","ACCEPTED","PREPARING","PARTNER_ASSIGNED",
        "PICKED_UP","ON_THE_WAY","NEARBY","DELIVERED");
    public record CouponView(String code,String description,String discountType,int discountValue,
                             int minOrder,int maxDiscount,boolean eligible,int discount,String reason) {}
    public record ItemView(Long dishId,String name,boolean veg,int unitPrice,int addonTotal,List<String> addons,
                           String spiceLevel,String instructions,int quantity,int lineTotal) {}
    public record EventView(String fromStatus,String toStatus,String note,Instant createdAt) {}
    public record OrderView(Long id,String orderCode,Long userId,String status,String restaurantName,Long restaurantId,
        List<ItemView> items,String address,String addressLabel,String receiverName,String receiverPhone,
        String instructions,boolean contactless,Instant scheduledAt,String couponCode,
        int itemSubtotal,int couponDiscount,int deliveryFee,int gst,int platformFee,int tip,int total,
        String paymentMethod,String paymentStatus,String paymentRef,int etaMinutes,
        Instant createdAt,List<EventView> events,String paymentProvider,
        String razorpayKeyId,String razorpayOrderId,int amountPaise,boolean testMode) {}
    public record PlaceOrderRequest(String addressLabel,String flat,String street,String landmark,String city,
        String pinCode,String receiverName,String receiverPhone,String instructions,Boolean contactless,
        Instant scheduledAt,String couponCode,Integer tip,String paymentMethod,
        String upiId,String cardNumber,String bank) {}

    private final OrderRepository orders; private final CouponRepository coupons;
    private final OrderStatusEventRepository events;
    private final CartClient cartClient; private final PaymentClient paymentClient; private final WalletClient walletClient;
    private final NotificationClient notificationClient; private final ProfileClient profileClient;
    private final boolean progressionEnabled; private final long progressionSeconds;
    public OrderService(OrderRepository orders,CouponRepository coupons,OrderStatusEventRepository events,
        CartClient cartClient,PaymentClient paymentClient,WalletClient walletClient,
        NotificationClient notificationClient,ProfileClient profileClient,
        @Value("${suvai.order.demo-progression-enabled:true}") boolean progressionEnabled,
        @Value("${suvai.order.progression-interval-seconds:25}") long progressionSeconds){
        this.orders=orders;this.coupons=coupons;this.events=events;this.cartClient=cartClient;
        this.paymentClient=paymentClient;this.walletClient=walletClient;
        this.notificationClient=notificationClient;this.profileClient=profileClient;
        this.progressionEnabled=progressionEnabled;this.progressionSeconds=progressionSeconds;
    }
    // ---- coupons ----
    public CouponView evaluate(Coupon c,int subtotal,int deliveryFee){
        if(!c.active) return view(c,false,0,"This coupon is no longer active");
        if(subtotal<c.minOrder) return view(c,false,0,
            "Add \u20B9"+(c.minOrder-subtotal)+" more to use "+c.code+" (minimum order \u20B9"+c.minOrder+")");
        int discount=switch(c.discountType){
            case "PERCENT"->Math.min(c.maxDiscount,(int)Math.round(subtotal*c.discountValue/100.0));
            case "FLAT"->Math.min(c.maxDiscount,c.discountValue);
            case "FREE_DELIVERY"->deliveryFee;
            default->0; };
        String reason = c.discountType.equals("FREE_DELIVERY")&&deliveryFee==0
            ? "Delivery is already FREE on this order" : "Coupon applied";
        return view(c,true,discount,reason);
    }
    private CouponView view(Coupon c,boolean ok,int d,String r){ return new CouponView(c.code,c.description,
        c.discountType,c.discountValue,c.minOrder,c.maxDiscount,ok,d,r); }
    @Transactional(readOnly=true)
    public List<CouponView> listCoupons(int subtotal,int deliveryFee){
        return coupons.findByActiveTrueOrderByMinOrderAsc().stream()
            .map(c->evaluate(c,subtotal,deliveryFee)).toList(); }
    @Transactional(readOnly=true)
    public CouponView validateCoupon(String code,int subtotal,int deliveryFee){
        Coupon c=coupons.findByCodeIgnoreCase(code==null?"":code.trim())
            .orElseThrow(()->new ApiException(ErrorCode.UNPROCESSABLE,"Coupon code not recognised"));
        CouponView v=evaluate(c,subtotal,deliveryFee);
        if(!v.eligible()) throw new ApiException(ErrorCode.UNPROCESSABLE,v.reason());
        return v;
    }
    // ---- placement ----
    @Transactional
    public OrderView placeOrder(Long userId,String idempotencyKey,PlaceOrderRequest req){
        if(idempotencyKey==null||idempotencyKey.isBlank())
            throw ApiException.validation("Idempotency-Key header is required",Map.of("Idempotency-Key","required"));
        var existing=orders.findByIdempotencyKey(idempotencyKey);
        if(existing.isPresent()) return viewWithPayment(existing.get()); // replay: same order, no double charge
        if(req.flat()==null||req.flat().isBlank()||req.street()==null||req.street().isBlank()
            ||req.receiverName()==null||req.receiverName().isBlank()
            ||req.receiverPhone()==null||req.receiverPhone().replaceAll("[^0-9]","").length()<10)
            throw ApiException.validation("Delivery address and receiver phone are required",Map.of());
        var cart=cartClient.cart(userId);
        if(cart.items()==null||cart.items().isEmpty())
            throw new ApiException(ErrorCode.UNPROCESSABLE,"Your cart is empty");
        int subtotal=cart.bill().itemSubtotal(), delivery=cart.bill().deliveryFee();
        int gst=cart.bill().gst(), platform=cart.bill().platformFee();
        int discount=0; String couponCode=null;
        if(req.couponCode()!=null&&!req.couponCode().isBlank()){
            CouponView v=validateCoupon(req.couponCode(),subtotal,delivery);
            discount=v.discount(); couponCode=v.code();
            if(v.discountType().equals("FREE_DELIVERY")) delivery=0;
        }
        int tip=req.tip()==null?0:Math.max(0,Math.min(500,req.tip()));
        int total=Math.max(0,subtotal-discount+delivery+gst+platform+tip);
        String method=(req.paymentMethod()==null?"COD":req.paymentMethod()).toUpperCase(Locale.ROOT);
        String orderCode="SUV"+System.currentTimeMillis()%100000000L;
        String paymentStatus, paymentRef=null;
        PaymentClient.Payment gatewayPayment=null;
        switch(method){
            case "COD" -> paymentStatus="COD_PENDING";
            case "WALLET" -> { paymentStatus=walletClient.debit(userId,total,orderCode); paymentRef="wallet_"+orderCode; }
            case "UPI","CARD","NETBANKING" -> {
                Map<String,Object> body=new HashMap<>();
                body.put("orderId",orderCode); body.put("amount",total); body.put("method",method);
                if(req.upiId()!=null)body.put("upiId",req.upiId());
                if(req.cardNumber()!=null)body.put("cardNumber",req.cardNumber());
                if(req.bank()!=null)body.put("bank",req.bank());
                var pay=paymentClient.pay(userId,"pay-"+idempotencyKey,body);
                gatewayPayment=pay;
                if("PENDING".equals(pay.status())){
                    // Razorpay: order waits in PAYMENT_PENDING until the
                    // checkout signature / webhook confirms payment.
                    paymentStatus="PAYMENT_PENDING"; paymentRef=pay.razorpayOrderId();
                } else if(!"SUCCESS".equals(pay.status()))
                    throw new ApiException(ErrorCode.UNPROCESSABLE,
                        pay.failureReason()!=null?pay.failureReason():"Payment declined. Please retry or change method.");
                else { paymentStatus="PAID"; paymentRef=pay.gatewayRef(); }
            }
            default -> throw ApiException.validation("Unsupported payment method: "+method,Map.of("paymentMethod",method));
        }
        boolean awaitingPayment="PAYMENT_PENDING".equals(paymentStatus);
        Order o=new Order(); o.orderCode=orderCode; o.userId=userId;
        o.restaurantId=cart.restaurantId(); o.restaurantName=cart.restaurantName();
        o.status=awaitingPayment?"PAYMENT_PENDING":"PLACED";
        o.paymentMethod=method; o.paymentStatus=paymentStatus; o.paymentRef=paymentRef;
        o.idempotencyKey=idempotencyKey; o.addressLabel=req.addressLabel(); o.flat=req.flat();
        o.street=req.street(); o.landmark=req.landmark(); o.city=req.city()==null?"Chennai":req.city();
        o.pinCode=req.pinCode(); o.receiverName=req.receiverName(); o.receiverPhone=req.receiverPhone();
        o.instructions=req.instructions(); o.contactless=Boolean.TRUE.equals(req.contactless());
        o.scheduledAt=req.scheduledAt(); o.couponCode=couponCode;
        o.itemSubtotal=subtotal; o.couponDiscount=discount; o.deliveryFee=delivery; o.gst=gst;
        o.platformFee=platform; o.tip=tip; o.total=total;
        for(var ci:cart.items()){ OrderItem i=new OrderItem(); i.order=o; i.dishId=ci.dishId();
            i.dishName=ci.name(); i.veg=ci.veg(); i.unitPrice=ci.unitPrice(); i.addonTotal=ci.addonTotal();
            i.addons=ci.addons()==null?"":String.join(",",ci.addons()); i.spiceLevel=ci.spiceLevel();
            i.instructions=ci.instructions(); i.quantity=ci.quantity(); i.lineTotal=ci.lineTotal(); o.items.add(i); }
        Order saved=orders.save(o);
        if(awaitingPayment){
            // Cart retained until payment verifies; no "placed" notification yet.
            events.save(new OrderStatusEvent(saved,null,"PAYMENT_PENDING","Awaiting Razorpay payment"));
            return view(saved,true,gatewayPayment);
        }
        events.save(new OrderStatusEvent(saved,null,"PLACED",
            req.scheduledAt()!=null?"Scheduled order placed":"Order placed"));
        cartClient.clear(userId);
        notifyStatus(saved);
        return view(saved,true);
    }
    /**
     * Internal callback from payment-service after verified Razorpay payment
     * (checkout signature or webhook). Idempotent: confirming twice is a no-op.
     */
    @Transactional
    public OrderView confirmPayment(String orderCode,String paymentRef){
        Order o=orders.findByOrderCode(orderCode)
            .orElseThrow(()->ApiException.notFound("Order",orderCode));
        if(!o.status.equals("PAYMENT_PENDING")) return view(o,true);
        o.status="PLACED"; o.paymentStatus="PAID";
        if(paymentRef!=null&&!paymentRef.isBlank()) o.paymentRef=paymentRef;
        o.updatedAt=Instant.now();
        Order saved=orders.save(o);
        events.save(new OrderStatusEvent(saved,"PAYMENT_PENDING","PLACED","Payment verified (Razorpay)"));
        cartClient.clear(saved.userId);
        notifyStatus(saved);
        return view(saved,true);
    }
    /** Internal callback: payment failed; order stays retryable, cart retained. */
    @Transactional
    public OrderView paymentFailed(String orderCode){
        Order o=orders.findByOrderCode(orderCode)
            .orElseThrow(()->ApiException.notFound("Order",orderCode));
        if(o.status.equals("PAYMENT_PENDING")){
            o.paymentStatus="PAYMENT_FAILED"; o.updatedAt=Instant.now(); orders.save(o);
        }
        return view(o,true);
    }
    private OrderView viewWithPayment(Order o){
        if(o.status.equals("PAYMENT_PENDING")){
            var pays=paymentClient.byOrder(o.orderCode);
            if(!pays.isEmpty()) return view(o,true,pays.get(0));
        }
        return view(o,true);
    }
    // ---- state machine ----
    static boolean isLegal(String from,String to){
        if(to.equals("CANCELLED")) return from.equals("PLACED")||from.equals("ACCEPTED")
            ||from.equals("PAYMENT_PENDING");
        int f=FLOW.indexOf(from), t=FLOW.indexOf(to);
        return f>=0&&t==f+1;
    }
    @Transactional
    public OrderView transition(Long userId,String orderCode,String to,String note){
        Order o=requireOwned(userId,orderCode);
        if(!isLegal(o.status,to))
            throw ApiException.conflict("Cannot move order from "+o.status+" to "+to);
        String from=o.status; o.status=to; o.updatedAt=Instant.now();
        if(to.equals("DELIVERED")&&o.paymentStatus.equals("COD_PENDING")) o.paymentStatus="COD_COLLECTED";
        orders.save(o); events.save(new OrderStatusEvent(o,from,to,note));
        notifyStatus(o);
        if(to.equals("DELIVERED")) profileClient.orderDelivered(o.userId,o.orderCode,o.total);
        return view(o,true);
    }
    @Transactional
    public OrderView cancel(Long userId,String orderCode){
        Order o=requireOwned(userId,orderCode);
        if(!isLegal(o.status,"CANCELLED"))
            throw ApiException.conflict("Order can no longer be cancelled (status "+o.status+")");
        if("PAID".equals(o.paymentStatus)){ paymentClient.refundByOrder(o.orderCode); o.paymentStatus="REFUNDED"; }
        else if(o.paymentStatus.equals("WALLET_DEBITED"))
            o.paymentStatus=walletClient.credit(o.userId,o.total,o.orderCode,"Refund for cancelled order")
                ?"WALLET_REFUNDED":"WALLET_REFUND_PENDING";
        else if(o.paymentStatus.startsWith("WALLET")) o.paymentStatus="WALLET_REFUNDED";
        String from=o.status; o.status="CANCELLED"; o.updatedAt=Instant.now();
        orders.save(o); events.save(new OrderStatusEvent(o,from,"CANCELLED","Cancelled by customer"));
        notifyStatus(o);
        return view(o,true);
    }
    /** Demo progression: advance active orders one state per interval. Scheduled orders wait for their slot. */
    @Scheduled(fixedDelayString="${suvai.order.progression-interval-seconds:25}000")
    @Transactional
    public void advanceActiveOrders(){
        if(!progressionEnabled) return;
        Instant now=Instant.now();
        for(Order o:orders.findByStatusIn(FLOW.subList(0,FLOW.size()-1))){
            if(o.scheduledAt!=null&&o.scheduledAt.isAfter(now)&&o.status.equals("PLACED")) continue;
            if(o.updatedAt.plusSeconds(Math.max(5,progressionSeconds-5)).isAfter(now)) continue;
            String next=FLOW.get(FLOW.indexOf(o.status)+1);
            String from=o.status; o.status=next; o.updatedAt=now;
            if(next.equals("DELIVERED")&&o.paymentStatus.equals("COD_PENDING")) o.paymentStatus="COD_COLLECTED";
            orders.save(o); events.save(new OrderStatusEvent(o,from,next,"Demo progression"));
            notifyStatus(o);
            if(next.equals("DELIVERED")) profileClient.orderDelivered(o.userId,o.orderCode,o.total);
        }
    }
    // ---- reads ----
    @Transactional(readOnly=true)
    public List<OrderView> list(Long userId){
        return orders.findByUserIdOrderByCreatedAtDesc(userId).stream()
            .filter(o->!o.status.equals("PAYMENT_PENDING")).map(o->view(o,false)).toList(); }
    @Transactional(readOnly=true)
    public OrderView get(Long userId,String code){ return view(requireOwned(userId,code),true); }
    @Transactional(readOnly=true)
    public Map<String,Object> reorder(Long userId,String code){
        Order o=requireOwned(userId,code);
        return Map.of("restaurantId",o.restaurantId,"restaurantName",o.restaurantName,
            "items",o.items.stream().map(i->Map.of("dishId",i.dishId,"name",i.dishName,
                "quantity",i.quantity,"addons",i.addons.isBlank()?List.of():List.of(i.addons.split(",")),
                "spiceLevel",i.spiceLevel==null?"":i.spiceLevel)).toList());
    }
    @Transactional(readOnly=true)
    public Map<String,Object> invoice(Long userId,String code){
        Order o=requireOwned(userId,code);
        Map<String,Object> m=new LinkedHashMap<>();
        m.put("invoiceNo","INV-"+o.orderCode); m.put("orderCode",o.orderCode);
        m.put("restaurantName",o.restaurantName); m.put("placedAt",o.createdAt.toString());
        m.put("billedTo",o.receiverName); m.put("address",o.addressLine());
        m.put("items",view(o,false).items()); m.put("itemSubtotal",o.itemSubtotal);
        m.put("couponCode",o.couponCode==null?"":o.couponCode); m.put("couponDiscount",o.couponDiscount);
        m.put("deliveryFee",o.deliveryFee); m.put("gst",o.gst); m.put("platformFee",o.platformFee);
        m.put("tip",o.tip); m.put("total",o.total); m.put("paymentMethod",o.paymentMethod);
        m.put("paymentStatus",o.paymentStatus); m.put("paymentRef",o.paymentRef==null?"":o.paymentRef);
        return m;
    }
    /** Internal read for tracking-service sync (no ownership check; caller verifies user). */
    @Transactional(readOnly=true)
    public OrderView getInternal(String code){
        Order o=orders.findByOrderCode(code).orElseThrow(()->ApiException.notFound("Order",code));
        return view(o,true);
    }
    private void notifyStatus(Order o){
        String[] msg=switch(o.status){
            case "PLACED"->new String[]{"Order placed","Your order from "+o.restaurantName+" is confirmed."};
            case "ACCEPTED"->new String[]{"Restaurant accepted",o.restaurantName+" accepted your order."};
            case "PREPARING"->new String[]{"Food being prepared","Your food is being prepared at "+o.restaurantName+"."};
            case "PARTNER_ASSIGNED"->new String[]{"Partner assigned","A delivery partner has been assigned to your order."};
            case "PICKED_UP"->new String[]{"Order picked up","Your order was picked up from "+o.restaurantName+"."};
            case "ON_THE_WAY"->new String[]{"On the way","Your food is on the way!"};
            case "NEARBY"->new String[]{"Partner nearby","Your delivery partner is nearby. Keep your delivery OTP ready."};
            case "DELIVERED"->new String[]{"Delivered","Your order was delivered. Enjoy your meal!"};
            case "CANCELLED"->new String[]{"Order cancelled","Your order "+o.orderCode+" was cancelled."};
            default->new String[]{"Order update","Status: "+o.status};
        };
        notificationClient.notify(o.userId,"ORDER",msg[0],msg[1],o.orderCode);
    }
    private Order requireOwned(Long userId,String code){
        Order o=orders.findByOrderCode(code).orElseThrow(()->ApiException.notFound("Order",code));
        if(!o.userId.equals(userId)) throw ApiException.forbidden("This order belongs to another user");
        return o;
    }
    OrderView view(Order o,boolean withEvents){ return view(o,withEvents,null); }
    OrderView view(Order o,boolean withEvents,PaymentClient.Payment pay){
        List<ItemView> items=o.items.stream().map(i->new ItemView(i.dishId,i.dishName,i.veg,i.unitPrice,
            i.addonTotal,i.addons.isBlank()?List.of():List.of(i.addons.split(",")),i.spiceLevel,
            i.instructions,i.quantity,i.lineTotal)).toList();
        List<EventView> ev=withEvents&&o.id!=null
            ? events.findByOrderIdOrderByCreatedAtAsc(o.id).stream()
                .map(e->new EventView(e.fromStatus,e.toStatus,e.note,e.createdAt)).toList()
            : List.of();
        return new OrderView(o.id,o.orderCode,o.userId,o.status,o.restaurantName,o.restaurantId,items,o.addressLine(),
            o.addressLabel,o.receiverName,o.receiverPhone,o.instructions,o.contactless,o.scheduledAt,
            o.couponCode,o.itemSubtotal,o.couponDiscount,o.deliveryFee,o.gst,o.platformFee,o.tip,o.total,
            o.paymentMethod,o.paymentStatus,o.paymentRef,o.etaMinutes,o.createdAt,ev,
            pay==null?null:pay.provider(),pay==null?null:pay.razorpayKeyId(),
            pay==null?null:pay.razorpayOrderId(),pay==null?o.total*100:pay.amountPaise(),
            pay!=null&&pay.testMode());
    }
}
