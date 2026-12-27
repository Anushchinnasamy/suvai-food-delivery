package com.suvai.order;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import com.suvai.common.eta.EtaCalculator;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.*;
import java.util.*;
@Service
public class OrderService {
    public static final List<String> FLOW=List.of("PLACED","ACCEPTED","PREPARING","WAITING_PARTNER_ASSIGNMENT","PARTNER_ASSIGNED",
        "PICKED_UP","ON_THE_WAY","NEARBY","DELIVERED");
    /** Statuses that count as an in-flight (active) order. */
    static final List<String> ACTIVE_STATUSES=FLOW.subList(0,FLOW.size()-1);
    /** "Today" for admin stats is the Chennai calendar day. */
    private static final ZoneId STATS_ZONE=ZoneId.of("Asia/Kolkata");
    public record CouponView(String code,String description,String discountType,int discountValue,
                             int minOrder,int maxDiscount,boolean eligible,int discount,String reason) {}
    public record ItemView(Long dishId,String name,boolean veg,int unitPrice,int addonTotal,List<String> addons,
                           String spiceLevel,String instructions,int quantity,int lineTotal) {}
    public record EventView(String fromStatus,String toStatus,String note,Instant createdAt) {}
    /** Assigned delivery partner as shown on an order (null when unassigned). */
    public record DeliveryPartnerSummary(Long id,String name,String phone,String area,String vehicle,
                                         boolean online,double rating,int trips) {}
    public record OrderView(Long id,String orderCode,Long userId,String status,String restaurantName,Long restaurantId,
        List<ItemView> items,String address,String addressLabel,String receiverName,String receiverPhone,
        String instructions,boolean contactless,Instant scheduledAt,String couponCode,
        int itemSubtotal,int couponDiscount,int deliveryFee,int gst,int platformFee,int tip,int total,
        String paymentMethod,String paymentStatus,String paymentRef,int etaMinutes,
        int originalEtaMinutes,Instant originalEtaAt,Instant etaAt,Instant etaUpdatedAt,
        boolean delayed,int delayMinutes,
        Instant createdAt,List<EventView> events,String paymentProvider,
        String razorpayKeyId,String razorpayOrderId,int amountPaise,boolean testMode,
        DeliveryPartnerSummary deliveryPartner,Instant assignedAt) {}
    // ---- admin DTOs ----
    public record DeliveryPartnerView(Long id,String name,String phone,String area,String vehicle,
        boolean online,boolean active,Long linkedUserId,double rating,int trips,long activeOrderCount,
        Instant createdAt,Instant updatedAt) {}
    /** Editable partner fields; on update, null online/active/rating/trips keep the stored value. */
    public record DeliveryPartnerRequest(String name,String phone,String area,String vehicle,
        Boolean online,Boolean active,Long linkedUserId,Double rating,Integer trips) {}
    public record TrendPoint(String date,long orders,long revenue) {}
    public record StatusCount(String status,long count) {}
    public record TopRestaurant(Long restaurantId,String restaurantName,long orders,long revenue) {}
    public record CityOrders(String city,long orders) {}
    public record PartnerWorkload(Long partnerId,String name,long activeOrders,
                                  long deliveredOrders,boolean online) {}
    public record VegSplit(String label,long items) {}
    public record AdminStats(long orders,long ordersToday,long activeOrders,long deliveredOrders,
        long cancelledOrders,long revenue,long deliveredRevenueToday,long unassignedActiveOrders,
        long deliveryPartners,long onlineDeliveryPartners,
        List<TrendPoint> trend,List<StatusCount> ordersByStatus,
        List<TopRestaurant> topRestaurants,List<CityOrders> ordersByCity,
        List<PartnerWorkload> partnerWorkload,List<VegSplit> vegSplit) {}
    public record AdminStatusRequest(String toStatus) {}
    /** Complete admin order detail: stored order + best-effort enrichment. */
    public record CustomerDetail(Long userId,String accountName,String email,String mobile,
                                 String receiverName,String receiverPhone) {}
    public record AddressDetail(String label,String flat,String street,String landmark,
                                String city,String pinCode,String fullAddress) {}
    public record RestaurantDetail(Long id,String name,String area,String cuisines,
                                   java.math.BigDecimal rating,Integer ratingCount,
                                   String deliveryTime,Integer costForTwo,Boolean pureVeg,
                                   Boolean openNow,String phone) {}
    public record GroupMemberDetail(Long userId,String displayName,boolean host,
                                    int itemCount,int subtotal,java.math.BigDecimal equalShare) {}
    public record GroupDetail(String code,Long hostUserId,String hostName,String status,
                              Instant createdAt,int memberCount,int itemCount,int subtotal,
                              int deliveryFee,int grandTotal,Instant orderedAt,
                              List<GroupMemberDetail> members) {}
    public record AdminOrderDetail(OrderView order,CustomerDetail customer,
                                   AddressDetail address,RestaurantDetail restaurant,
                                   GroupDetail group,int codCollectAmount,Instant updatedAt) {}
    public record AssignPartnerRequest(Long deliveryPartnerId) {}
    // ---- partner DTOs (restaurant / delivery dashboards) ----
    public record StatusRequest(String toStatus) {}
    /** Self-service delivery profile fields; online/active/rating/trips
     *  and the account link are never editable through this request. */
    public record DeliveryProfileRequest(String name,String phone,String area,String vehicle) {}
    public record OnlineRequest(Boolean online) {}
    /** Internal ensure-profile request from auth-service (admin creation). */
    public record EnsureDeliveryProfileRequest(Long userId,String name,String phone,
        String area,String vehicle,String riderId) {}
    public record EnsuredDeliveryProfile(Long id,String name,String phone,String area,
        String vehicle,boolean created) {}
    public record DeliverRequest(String otp) {}
    public record PlaceOrderRequest(String addressLabel,String flat,String street,String landmark,String city,
        String pinCode,String receiverName,String receiverPhone,String instructions,Boolean contactless,
        Instant scheduledAt,String couponCode,Integer tip,String paymentMethod,
        String upiId,String cardNumber,String bank) {}

    private final OrderRepository orders; private final CouponRepository coupons;
    private final OrderStatusEventRepository events; private final DeliveryPartnerRepository partners;
    private final CartClient cartClient; private final PaymentClient paymentClient; private final WalletClient walletClient;
    private final NotificationClient notificationClient; private final ProfileClient profileClient;
    private final AuthClient authClient; private final CatalogClient catalogClient;
    private final GroupClient groupClient; private final TrackingClient trackingClient;
    private final boolean progressionEnabled;
    private final long acceptDelaySeconds,preparingDelaySeconds,readyDelaySeconds,
        pickupDelaySeconds,onTheWayDelaySeconds,nearbyDelaySeconds;
    public OrderService(OrderRepository orders,CouponRepository coupons,OrderStatusEventRepository events,
        DeliveryPartnerRepository partners,
        CartClient cartClient,PaymentClient paymentClient,WalletClient walletClient,
        NotificationClient notificationClient,ProfileClient profileClient,
        AuthClient authClient,CatalogClient catalogClient,GroupClient groupClient,
        TrackingClient trackingClient,
        @Value("${suvai.order.progression-enabled:${suvai.order.demo-progression-enabled:true}}") boolean progressionEnabled,
        @Value("${suvai.order.accept-delay-seconds:60}") long acceptDelaySeconds,
        @Value("${suvai.order.preparing-delay-seconds:60}") long preparingDelaySeconds,
        @Value("${suvai.order.ready-delay-seconds:180}") long readyDelaySeconds,
        @Value("${suvai.order.pickup-delay-seconds:120}") long pickupDelaySeconds,
        @Value("${suvai.order.on-the-way-delay-seconds:60}") long onTheWayDelaySeconds,
        @Value("${suvai.order.nearby-delay-seconds:60}") long nearbyDelaySeconds){
        this.orders=orders;this.coupons=coupons;this.events=events;this.partners=partners;
        this.cartClient=cartClient;
        this.paymentClient=paymentClient;this.walletClient=walletClient;
        this.notificationClient=notificationClient;this.profileClient=profileClient;
        this.authClient=authClient;this.catalogClient=catalogClient;this.groupClient=groupClient;
        this.trackingClient=trackingClient;
        this.progressionEnabled=progressionEnabled;
        this.acceptDelaySeconds=acceptDelaySeconds;this.preparingDelaySeconds=preparingDelaySeconds;
        this.readyDelaySeconds=readyDelaySeconds;this.pickupDelaySeconds=pickupDelaySeconds;
        this.onTheWayDelaySeconds=onTheWayDelaySeconds;this.nearbyDelaySeconds=nearbyDelaySeconds;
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
        if(existing.isPresent()){
            if(!existing.get().userId.equals(userId))
                throw ApiException.conflict("Idempotency-Key already used");
            return viewWithPayment(existing.get()); // replay: same order, no double charge
        }
        // Checkout cannot proceed without a complete delivery address.
        Map<String,String> addrErrors=new LinkedHashMap<>();
        if(req.flat()==null||req.flat().isBlank()) addrErrors.put("flat","Flat / house number is required");
        if(req.street()==null||req.street().isBlank()) addrErrors.put("street","Street / area is required");
        if(req.city()==null||req.city().isBlank()) addrErrors.put("city","City is required");
        if(req.pinCode()==null||!req.pinCode().trim().matches("\\d{6}"))
            addrErrors.put("pinCode","Valid 6-digit PIN code is required");
        if(req.receiverName()==null||req.receiverName().isBlank())
            addrErrors.put("receiverName","Receiver name is required");
        String phoneDigits=req.receiverPhone()==null?"":req.receiverPhone().replaceAll("[^0-9]","");
        if(phoneDigits.length()>10) phoneDigits=phoneDigits.substring(phoneDigits.length()-10);
        if(!phoneDigits.matches("[6-9]\\d{9}"))
            addrErrors.put("receiverPhone","Valid 10-digit receiver phone is required");
        if(!addrErrors.isEmpty())
            throw ApiException.validation("Delivery address is incomplete — please fill all required address fields",addrErrors);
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
            var pays=paymentClient.byOrder(o.userId,o.orderCode);
            if(!pays.isEmpty()) return view(o,true,pays.get(0));
        }
        return view(o,true);
    }
    // ---- state machine ----
    static boolean isLegal(String from,String to){
        if(to.equals("CANCELLED")) return from.equals("PLACED")||from.equals("ACCEPTED")
            ||from.equals("PAYMENT_PENDING");
        if(from.equals("PREPARING")&&to.equals("PARTNER_ASSIGNED")) return true;
        int f=FLOW.indexOf(from), t=FLOW.indexOf(to);
        return f>=0&&t==f+1;
    }
    @Transactional
    public OrderView transition(Long userId,String orderCode,String to,String note){
        return transitionOrder(requireOwned(userId,orderCode),to,note);
    }
    @Transactional
    public OrderView cancel(Long userId,String orderCode){
        return cancelOrder(requireOwned(userId,orderCode),"Cancelled by customer");
    }
    /**
     * Shared legal next-step transition used by the customer advance endpoint
     * and the admin status endpoint, so COD collection, the delivered
     * profile hook and notifications behave identically. A move to
     * CANCELLED goes through the refund path instead of a bare status flip.
     */
    private OrderView transitionOrder(Order o,String to,String note){
        return transitionOrder(o,to,note,false);
    }
    /**
     * DELIVERED is reserved for the assigned delivery partner confirming
     * with the customer OTP (deliveryDeliver below): customer advance,
     * admin, restaurant and the background scheduler can never mark an
     * order delivered, so COD collection only happens on that path.
     */
    private OrderView transitionOrder(Order o,String to,String note,
                                      boolean partnerDelivery){
        if(to==null||!isLegal(o.status,to))
            throw ApiException.conflict("Cannot move order from "+o.status+" to "+to);
        if(to.equals("DELIVERED")&&!partnerDelivery)
            throw ApiException.forbidden("Only the assigned delivery partner"
                +" can mark this order delivered (OTP confirmation)");
        if(to.equals("CANCELLED")) return cancelOrder(o,note==null?"Cancelled":note);
        if(to.equals("PARTNER_ASSIGNED")&&o.assignedPartner==null)
            throw ApiException.conflict("Assign a delivery partner before moving to PARTNER_ASSIGNED");
        String from=o.status; o.status=to; o.updatedAt=Instant.now();
        if(to.equals("DELIVERED")&&o.paymentStatus.equals("COD_PENDING")) o.paymentStatus="COD_COLLECTED";
        if(to.equals("DELIVERED")) countTrip(o);
        orders.save(o); events.save(new OrderStatusEvent(o,from,to,note));
        notifyStatus(o);
        if(to.equals("DELIVERED")) profileClient.orderDelivered(o.userId,o.orderCode,o.total);
        return view(o,true);
    }
    /** A completed delivery counts as one trip for the assigned partner. */
    private void countTrip(Order o){
        if(o.assignedPartner!=null){ o.assignedPartner.trips++;
            o.assignedPartner.updatedAt=Instant.now(); partners.save(o.assignedPartner); }
    }
    /** Shared cancellation: gateway/wallet refund, event, notification. */
    private OrderView cancelOrder(Order o,String note){
        if(!isLegal(o.status,"CANCELLED"))
            throw ApiException.conflict("Order can no longer be cancelled (status "+o.status+")");
        if("PAID".equals(o.paymentStatus)){ paymentClient.refundByOrder(o.userId,o.orderCode); o.paymentStatus="REFUNDED"; }
        else if(o.paymentStatus.equals("WALLET_DEBITED"))
            o.paymentStatus=walletClient.credit(o.userId,o.total,o.orderCode,"Refund for cancelled order")
                ?"WALLET_REFUNDED":"WALLET_REFUND_PENDING";
        else if(o.paymentStatus.startsWith("WALLET")) o.paymentStatus="WALLET_REFUNDED";
        String from=o.status; o.status="CANCELLED"; o.updatedAt=Instant.now();
        orders.save(o); events.save(new OrderStatusEvent(o,from,"CANCELLED",note));
        notifyStatus(o);
        return view(o,true);
    }
    /**
     * Server-side lifecycle progression. Runs whether or not any browser
     * is open: PLACED -> ACCEPTED -> PREPARING ->
     * WAITING_PARTNER_ASSIGNMENT, where it stops until an admin assigns
     * a partner. After assignment it advances PARTNER_ASSIGNED ->
     * PICKED_UP -> ON_THE_WAY -> NEARBY in the background, then stops:
     * only the assigned delivery partner can mark DELIVERED, by
     * confirming the customer's OTP. Each phase is due a configurable
     * delay after the order entered it (updatedAt); overdue orders
     * catch up through every due phase in one poll, so downtime/sleep
     * does not stall the order. Rows are locked for the poll, making
     * concurrent schedulers idempotent.
     */
    @Scheduled(fixedDelayString="${suvai.order.progression-poll-seconds:15}000")
    @Transactional
    public void advanceActiveOrders(){
        if(!progressionEnabled) return;
        Instant now=Instant.now();
        for(Order o:orders.findByStatusInForUpdate(ACTIVE_STATUSES))
            advanceDue(o,now);
    }
    private void advanceDue(Order o,Instant now){
        while(ACTIVE_STATUSES.contains(o.status)){
            String next=nextAutomaticStatus(o);
            if(next==null) return; // waiting for admin assignment
            Instant due=o.updatedAt.plusSeconds(delaySeconds(o.status));
            if(o.status.equals("PLACED")&&o.scheduledAt!=null&&o.scheduledAt.isAfter(due))
                due=o.scheduledAt;
            if(due.isAfter(now)) return;
            String from=o.status; o.status=next; o.updatedAt=due;
            orders.save(o);
            events.save(new OrderStatusEvent(o,from,next,"Automatic progression"));
            notifyStatus(o);
        }
    }
    private String nextAutomaticStatus(Order o){
        return switch(o.status){
            case "PLACED"->"ACCEPTED";
            case "ACCEPTED"->"PREPARING";
            case "PREPARING"->o.assignedPartner==null
                ?"WAITING_PARTNER_ASSIGNMENT":"PARTNER_ASSIGNED";
            case "WAITING_PARTNER_ASSIGNMENT"->o.assignedPartner==null
                ?null:"PARTNER_ASSIGNED";
            case "PARTNER_ASSIGNED"->o.assignedPartner==null
                ?"WAITING_PARTNER_ASSIGNMENT":"PICKED_UP";
            case "PICKED_UP"->"ON_THE_WAY";
            case "ON_THE_WAY"->"NEARBY";
            case "NEARBY"->null; // partner confirms delivery with the OTP
            default->null;
        };
    }
    private long delaySeconds(String status){
        return Math.max(0,switch(status){
            case "PLACED"->acceptDelaySeconds;
            case "ACCEPTED"->preparingDelaySeconds;
            case "PREPARING"->readyDelaySeconds;
            case "PARTNER_ASSIGNED"->pickupDelaySeconds;
            case "PICKED_UP"->onTheWayDelaySeconds;
            case "ON_THE_WAY"->nearbyDelaySeconds;
            default->0;
        });
    }
    // ---- admin (role checked in the controller: X-User-Role == ADMIN) ----
    @Transactional(readOnly=true)
    public List<DeliveryPartnerView> listDeliveryPartners(String search){
        Map<Long,Long> counts=activeOrderCounts();
        return partners.findAll().stream()
            .filter(p->matches(search,p.name,p.phone,p.area,p.vehicle))
            .sorted(Comparator.comparing((DeliveryPartner p)->p.name.toLowerCase(Locale.ROOT)))
            .map(p->partnerView(p,counts)).toList();
    }
    @Transactional
    public DeliveryPartnerView createDeliveryPartner(DeliveryPartnerRequest req){
        DeliveryPartner p=new DeliveryPartner();
        applyPartner(p,req,true);
        return partnerView(partners.save(p),activeOrderCounts());
    }
    @Transactional
    public DeliveryPartnerView updateDeliveryPartner(Long id,DeliveryPartnerRequest req){
        DeliveryPartner p=requirePartner(id);
        applyPartner(p,req,false);
        return partnerView(partners.save(p),activeOrderCounts());
    }
    /** DELETE deactivates: the row (and its order history) is kept. */
    @Transactional
    public DeliveryPartnerView deactivateDeliveryPartner(Long id){
        DeliveryPartner p=requirePartner(id);
        p.active=false; p.online=false; p.updatedAt=Instant.now();
        return partnerView(partners.save(p),activeOrderCounts());
    }
    private DeliveryPartner requirePartner(Long id){
        return partners.findById(id)
            .orElseThrow(()->ApiException.notFound("Delivery partner",id));
    }
    /** Shared name/phone/area/vehicle validation (admin + self-service). */
    private static Map<String,String> partnerFieldErrors(String name,String phone,
                                                         String area,String vehicle){
        Map<String,String> errors=new LinkedHashMap<>();
        if(isBlank(name)) errors.put("name","required");
        else if(name.trim().length()>120) errors.put("name","max 120 characters");
        if(isBlank(phone)) errors.put("phone","required");
        else if(phone.trim().length()>20) errors.put("phone","max 20 characters");
        if(isBlank(area)) errors.put("area","required");
        else if(area.trim().length()>120) errors.put("area","max 120 characters");
        if(vehicle!=null&&vehicle.trim().length()>120)
            errors.put("vehicle","max 120 characters");
        return errors;
    }
    private void applyPartner(DeliveryPartner p,DeliveryPartnerRequest req,boolean creating){
        if(req==null) throw ApiException.validation("Delivery partner details are required",Map.of());
        Map<String,String> errors=partnerFieldErrors(req.name(),req.phone(),req.area(),req.vehicle());
        if(req.rating()!=null&&(!Double.isFinite(req.rating())||req.rating()<0||req.rating()>5))
            errors.put("rating","must be between 0 and 5");
        if(req.trips()!=null&&req.trips()<0) errors.put("trips","must be 0 or more");
        if(!errors.isEmpty())
            throw ApiException.validation("Please fix the highlighted fields",errors);
        p.name=req.name().trim(); p.phone=req.phone().trim(); p.area=req.area().trim();
        p.vehicle=isBlank(req.vehicle())?null:req.vehicle().trim();
        p.linkedUserId=req.linkedUserId();
        p.online=req.online()!=null?req.online():(creating?false:p.online);
        p.active=req.active()!=null?req.active():(creating?true:p.active);
        if(!p.active) p.online=false; // an inactive partner is never online
        p.rating=req.rating()!=null?req.rating():(creating?0:p.rating);
        p.trips=req.trips()!=null?req.trips():(creating?0:p.trips);
        p.updatedAt=Instant.now();
    }
    private DeliveryPartnerView partnerView(DeliveryPartner p,Map<Long,Long> counts){
        return new DeliveryPartnerView(p.id,p.name,p.phone,p.area,p.vehicle,p.online,p.active,
            p.linkedUserId,p.rating,p.trips,counts.getOrDefault(p.id,0L),p.createdAt,p.updatedAt);
    }
    private Map<Long,Long> activeOrderCounts(){
        Map<Long,Long> counts=new HashMap<>();
        for(Order o:orders.findByStatusIn(ACTIVE_STATUSES))
            if(o.assignedPartner!=null&&o.assignedPartner.id!=null)
                counts.merge(o.assignedPartner.id,1L,Long::sum);
        return counts;
    }
    /** All orders, newest first; search matches code/restaurant/receiver/phone. */
    @Transactional(readOnly=true)
    public List<OrderView> adminOrders(String search,String status){
        String wanted=isBlank(status)?null:status.trim().toUpperCase(Locale.ROOT);
        return orders.findAll().stream()
            .filter(o->wanted==null||wanted.equals(o.status))
            .filter(o->matches(search,o.orderCode,o.restaurantName,o.receiverName,o.receiverPhone))
            .sorted(OrderService::newestFirst)
            .map(o->view(o,false)).toList();
    }
    private static int newestFirst(Order a,Order b){
        if(a.createdAt==null&&b.createdAt==null) return 0;
        if(a.createdAt==null) return 1;
        if(b.createdAt==null) return -1;
        return b.createdAt.compareTo(a.createdAt);
    }
    /**
     * Complete detail for one order (admin click-through). The stored
     * order is authoritative; customer account, restaurant catalog data
     * and group-order info are best-effort enrichment from auth/catalog/
     * cart services and simply come back null/absent when unavailable
     * (e.g. a deactivated restaurant no longer reads from catalog).
     * Restaurants carry no phone number in the catalog schema.
     */
    @Transactional(readOnly=true)
    public AdminOrderDetail adminOrderDetail(String orderCode){
        return buildOrderDetail(requireOrder(orderCode));
    }
    /** Shared complete-detail builder (admin + partner dashboards). */
    private AdminOrderDetail buildOrderDetail(Order o){
        var account=authClient.user(o.userId);
        var customer=new CustomerDetail(o.userId,
            account==null?null:account.name(),account==null?null:account.email(),
            account==null?null:account.mobile(),o.receiverName,o.receiverPhone);
        var address=new AddressDetail(o.addressLabel,o.flat,o.street,o.landmark,
            o.city,o.pinCode,o.addressLine());
        var cat=catalogClient.restaurant(o.restaurantId);
        var restaurant=cat==null
            ? new RestaurantDetail(o.restaurantId,o.restaurantName,null,null,null,null,
                null,null,null,null,null)
            : new RestaurantDetail(cat.id(),cat.name(),cat.area(),cat.cuisines(),cat.rating(),
                cat.ratingCount(),cat.deliveryTime(),cat.costForTwo(),cat.pureVeg(),
                cat.openNow(),null);
        var g=groupClient.byOrderCode(o.orderCode);
        GroupDetail group=null;
        if(g!=null){
            List<GroupMemberDetail> members=g.split()==null||g.split().members()==null
                ? List.of()
                : g.split().members().stream().map(m->new GroupMemberDetail(m.userId(),
                    m.displayName(),m.host(),m.itemCount(),m.subtotal(),m.equalShare())).toList();
            group=new GroupDetail(g.code(),g.hostUserId(),g.hostName(),g.status(),g.createdAt(),
                g.memberCount(),g.itemCount(),g.subtotal(),g.deliveryFee(),g.grandTotal(),
                g.orderedAt(),members);
        }
        int codCollect="COD".equals(o.paymentMethod)&&"COD_PENDING".equals(o.paymentStatus)
            ? o.total : 0;
        return new AdminOrderDetail(view(o,true),customer,address,restaurant,group,
            codCollect,o.updatedAt);
    }
    /**
     * Headline revenue counts DELIVERED orders only (deliveredRevenueToday
     * by the delivery-day updatedAt); deliveryPartners counts active
     * partners. Chart aggregations use Asia/Kolkata calendar days:
     * trend covers the last 14 days including today, zero-filled, where
     * orders counts every order created that day and revenue sums the
     * total of placed orders that day (excluding CANCELLED and
     * PAYMENT_PENDING). topRestaurants / ordersByCity / vegSplit likewise
     * count placed orders only; ordersByStatus counts every order and is
     * zero-filled for all known statuses. Orders carry no area, so the
     * geographic split is honestly ordersByCity (blank city = "Unknown").
     */
    @Transactional(readOnly=true)
    public AdminStats adminStats(){
        List<Order> all=orders.findAll();
        LocalDate today=LocalDate.now(STATS_ZONE);
        long ordersToday=0,active=0,delivered=0,cancelled=0,revenue=0,
            deliveredRevenueToday=0,unassignedActive=0;
        Map<LocalDate,long[]> trendByDay=new HashMap<>(); // [orders, revenue]
        Map<String,Long> byStatus=new LinkedHashMap<>();
        for(String s:FLOW) byStatus.put(s,0L);
        byStatus.put("CANCELLED",0L); byStatus.put("PAYMENT_PENDING",0L);
        Map<Long,long[]> byRestaurant=new HashMap<>(); // [orders, revenue]
        Map<Long,String> restaurantNames=new HashMap<>();
        Map<String,Long> byCity=new HashMap<>();
        Map<Long,long[]> byPartner=new HashMap<>(); // [active, delivered]
        long vegItems=0,nonVegItems=0;
        // Newest first so a restaurant's current name wins in topRestaurants.
        List<Order> newestFirst=new ArrayList<>(all);
        newestFirst.sort(OrderService::newestFirst);
        for(Order o:newestFirst){
            boolean placed=isPlaced(o);
            if(isToday(o.createdAt,today)) ordersToday++;
            if(ACTIVE_STATUSES.contains(o.status)){
                active++;
                if(o.assignedPartner==null) unassignedActive++;
            }
            if(o.status.equals("DELIVERED")){
                delivered++; revenue+=o.total;
                if(isToday(o.updatedAt!=null?o.updatedAt:o.createdAt,today))
                    deliveredRevenueToday+=o.total;
            }
            if(o.status.equals("CANCELLED")) cancelled++;
            byStatus.merge(o.status,1L,Long::sum);
            if(o.createdAt!=null){
                long[] day=trendByDay.computeIfAbsent(
                    LocalDate.ofInstant(o.createdAt,STATS_ZONE),d->new long[2]);
                day[0]++;
                if(placed) day[1]+=o.total;
            }
            if(o.assignedPartner!=null&&o.assignedPartner.id!=null){
                long[] workload=byPartner.computeIfAbsent(
                    o.assignedPartner.id,id->new long[2]);
                if(ACTIVE_STATUSES.contains(o.status)) workload[0]++;
                if(o.status.equals("DELIVERED")) workload[1]++;
            }
            if(!placed) continue;
            long[] restaurant=byRestaurant.computeIfAbsent(
                o.restaurantId,id->new long[2]);
            restaurant[0]++; restaurant[1]+=o.total;
            restaurantNames.putIfAbsent(o.restaurantId,o.restaurantName);
            byCity.merge(isBlank(o.city)?"Unknown":o.city.trim(),1L,Long::sum);
            for(OrderItem item:o.items)
                if(item.veg) vegItems+=item.quantity; else nonVegItems+=item.quantity;
        }
        List<TrendPoint> trend=new ArrayList<>();
        for(int i=13;i>=0;i--){
            LocalDate date=today.minusDays(i);
            long[] day=trendByDay.getOrDefault(date,new long[2]);
            trend.add(new TrendPoint(date.toString(),day[0],day[1]));
        }
        List<StatusCount> ordersByStatus=byStatus.entrySet().stream()
            .map(e->new StatusCount(e.getKey(),e.getValue())).toList();
        List<TopRestaurant> topRestaurants=byRestaurant.entrySet().stream()
            .map(e->new TopRestaurant(e.getKey(),restaurantNames.get(e.getKey()),
                e.getValue()[0],e.getValue()[1]))
            .sorted(Comparator.comparingLong(TopRestaurant::orders).reversed()
                .thenComparing(Comparator.comparingLong(TopRestaurant::revenue).reversed())
                .thenComparing(TopRestaurant::restaurantName,
                    Comparator.nullsLast(Comparator.<String>naturalOrder())))
            .limit(6).toList();
        List<CityOrders> ordersByCity=byCity.entrySet().stream()
            .map(e->new CityOrders(e.getKey(),e.getValue()))
            .sorted(Comparator.comparingLong(CityOrders::orders).reversed()
                .thenComparing(CityOrders::city)).toList();
        long partnerCount=0,onlinePartners=0;
        List<PartnerWorkload> partnerWorkload=new ArrayList<>();
        for(DeliveryPartner p:partners.findAll()){
            if(!p.active) continue;
            partnerCount++; if(p.online) onlinePartners++;
            long[] workload=byPartner.getOrDefault(p.id,new long[2]);
            partnerWorkload.add(new PartnerWorkload(p.id,p.name,
                workload[0],workload[1],p.online));
        }
        partnerWorkload.sort(Comparator
            .comparingLong(PartnerWorkload::activeOrders).reversed()
            .thenComparing(PartnerWorkload::name,
                Comparator.nullsLast(Comparator.<String>naturalOrder())));
        return new AdminStats(all.size(),ordersToday,active,delivered,cancelled,revenue,
            deliveredRevenueToday,unassignedActive,partnerCount,onlinePartners,
            trend,ordersByStatus,topRestaurants,ordersByCity,partnerWorkload,
            List.of(new VegSplit("Veg",vegItems),new VegSplit("Non-veg",nonVegItems)));
    }
    /** A real placed order: not cancelled and not still awaiting payment. */
    private static boolean isPlaced(Order o){
        return !o.status.equals("CANCELLED")&&!o.status.equals("PAYMENT_PENDING");
    }
    private static boolean isToday(Instant at,LocalDate today){
        return at!=null&&LocalDate.ofInstant(at,STATS_ZONE).equals(today);
    }
    /** Admin status move: same legality and side effects as the customer paths. */
    @Transactional
    public OrderView adminTransition(String orderCode,AdminStatusRequest req){
        String to=req==null||isBlank(req.toStatus())?null
            :req.toStatus().trim().toUpperCase(Locale.ROOT);
        if(to==null) throw ApiException.validation("toStatus is required",
            Map.of("toStatus","required"));
        Order o=requireOrder(orderCode);
        return to.equals("CANCELLED")?cancelOrder(o,"Cancelled by admin")
            :transitionOrder(o,to,"Admin status update");
    }
    /**
     * Assign (or reassign) an active, online partner. From PREPARING or
     * WAITING_PARTNER_ASSIGNMENT this
     * also moves the order to PARTNER_ASSIGNED with event + notification;
     * earlier/later statuses keep their status and only record the event.
     */
    @Transactional
    public OrderView assignDeliveryPartner(String orderCode,AssignPartnerRequest req){
        if(req==null||req.deliveryPartnerId()==null)
            throw ApiException.validation("deliveryPartnerId is required",
                Map.of("deliveryPartnerId","required"));
        Order o=requireOrder(orderCode);
        if(o.status.equals("DELIVERED")||o.status.equals("CANCELLED")
                ||o.status.equals("PAYMENT_PENDING"))
            throw ApiException.conflict(
                "Cannot assign a delivery partner to a "+o.status+" order");
        DeliveryPartner p=requirePartner(req.deliveryPartnerId());
        if(!p.active) throw ApiException.conflict("Delivery partner is inactive");
        if(!p.online) throw ApiException.conflict("Delivery partner is offline");
        boolean reassign=o.assignedPartner!=null
            &&!Objects.equals(o.assignedPartner.id,p.id);
        o.assignedPartner=p; o.assignedAt=Instant.now(); o.updatedAt=Instant.now();
        String note=(reassign?"Delivery partner reassigned: ":"Delivery partner assigned: ")+p.name;
        if(o.status.equals("PREPARING")||o.status.equals("WAITING_PARTNER_ASSIGNMENT")){
            String from=o.status; o.status="PARTNER_ASSIGNED";
            orders.save(o);
            events.save(new OrderStatusEvent(o,from,"PARTNER_ASSIGNED",note));
            notifyStatus(o);
        }else{
            orders.save(o);
            events.save(new OrderStatusEvent(o,o.status,o.status,note));
        }
        return view(o,true);
    }
    /** Unassign is only possible before pickup; PARTNER_ASSIGNED reverts to waiting. */
    @Transactional
    public OrderView unassignDeliveryPartner(String orderCode){
        Order o=requireOrder(orderCode);
        if(!List.of("PLACED","ACCEPTED","PREPARING","WAITING_PARTNER_ASSIGNMENT","PARTNER_ASSIGNED").contains(o.status))
            throw ApiException.conflict("Delivery partner can no longer be unassigned"
                +" (status "+o.status+")");
        if(o.assignedPartner==null&&!o.status.equals("PARTNER_ASSIGNED"))
            throw ApiException.conflict("Order has no assigned delivery partner");
        String previous=o.assignedPartner==null?null:o.assignedPartner.name;
        String note="Delivery partner unassigned"+(previous==null?"":": "+previous);
        o.assignedPartner=null; o.assignedAt=null; o.updatedAt=Instant.now();
        if(o.status.equals("PARTNER_ASSIGNED")){
            o.status="WAITING_PARTNER_ASSIGNMENT";
            orders.save(o);
            events.save(new OrderStatusEvent(o,"PARTNER_ASSIGNED","WAITING_PARTNER_ASSIGNMENT",note));
            notifyStatus(o);
        }else{
            orders.save(o);
            events.save(new OrderStatusEvent(o,o.status,o.status,note));
        }
        return view(o,true);
    }
    /**
     * Internal (service-key checked in the controller): ensure the rider
     * profile for a DELIVERY account exists and is linked. With a
     * selected riderId the existing profile is validated and linked;
     * without one a profile is auto-created from the account name and
     * the optional phone/area/vehicle (defaults: account mobile or
     * "Not provided", Chennai, Bike). Idempotent per linkedUserId; the
     * unique partial index on linked_user_id makes concurrent ensures
     * converge on one row.
     */
    @Transactional
    public EnsuredDeliveryProfile ensureDeliveryProfile(EnsureDeliveryProfileRequest req){
        if(req==null||req.userId()==null||req.userId()<=0)
            throw ApiException.validation("userId is required",Map.of("userId","required"));
        var existing=partners.findFirstByLinkedUserIdOrderByIdAsc(req.userId());
        if(existing.isPresent()){
            DeliveryPartner p=existing.get();
            return new EnsuredDeliveryProfile(p.id,p.name,p.phone,p.area,p.vehicle,false);
        }
        if(!isBlank(req.riderId())){
            long riderRowId;
            try{ riderRowId=Long.parseLong(req.riderId().trim()); }
            catch(NumberFormatException e){
                throw ApiException.validation("riderId must be a delivery profile id",
                    Map.of("riderId","Select a delivery partner or auto-create")); }
            DeliveryPartner p=requirePartner(riderRowId);
            if(p.linkedUserId!=null&&!p.linkedUserId.equals(req.userId()))
                throw ApiException.conflict(
                    "This delivery profile is linked to another account");
            p.linkedUserId=req.userId(); p.updatedAt=Instant.now();
            partners.save(p);
            return new EnsuredDeliveryProfile(p.id,p.name,p.phone,p.area,p.vehicle,false);
        }
        DeliveryPartner p=newDeliveryProfile(req.userId(),req.name(),req.phone(),
            req.area(),req.vehicle());
        boolean created=true;
        try{ partners.saveAndFlush(p); }
        catch(org.springframework.dao.DataIntegrityViolationException race){
            // Concurrent ensure won the unique linked_user_id index.
            p=partners.findFirstByLinkedUserIdOrderByIdAsc(req.userId())
                .orElseThrow(()->new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                    "Delivery profile could not be created right now; please retry"));
            created=false;
        }
        return new EnsuredDeliveryProfile(p.id,p.name,p.phone,p.area,p.vehicle,created);
    }
    private static DeliveryPartner newDeliveryProfile(Long userId,String name,
            String phone,String area,String vehicle){
        DeliveryPartner p=new DeliveryPartner();
        p.name=isBlank(name)?"Delivery partner":name.trim();
        if(p.name.length()>120) p.name=p.name.substring(0,120);
        p.phone=isBlank(phone)?"Not provided":phone.trim();
        if(p.phone.length()>20) p.phone=p.phone.substring(0,20);
        p.area=isBlank(area)?"Chennai":area.trim();
        if(p.area.length()>120) p.area=p.area.substring(0,120);
        p.vehicle=isBlank(vehicle)?"Bike":vehicle.trim();
        if(p.vehicle.length()>120) p.vehicle=p.vehicle.substring(0,120);
        p.online=false; p.active=true; p.linkedUserId=userId;
        p.rating=0; p.trips=0;
        p.createdAt=Instant.now(); p.updatedAt=Instant.now();
        return p;
    }
    // ---- partner dashboards (role checked in the controller;
    //      account link + ownership enforced here) ----
    /**
     * Resolve the catalog restaurant a RESTAURANT account manages, from
     * auth-service (the JWT role alone does not carry the link). An
     * account with no link, or whose stored role is not RESTAURANT
     * (e.g. a stale token after demotion), is forbidden.
     */
    private Long requireRestaurantId(Long userId){
        var account=authClient.requireUser(userId);
        if(account==null||account.restaurantId()==null)
            throw ApiException.forbidden(
                "This restaurant account is not linked to a restaurant");
        if(account.role()!=null&&!"RESTAURANT".equals(account.role()))
            throw ApiException.forbidden("Restaurant access required");
        return account.restaurantId();
    }
    private Order requireRestaurantOrder(Long userId,String orderCode){
        Long restaurantId=requireRestaurantId(userId);
        Order o=requireOrder(orderCode);
        if(!restaurantId.equals(o.restaurantId))
            throw ApiException.forbidden("This order belongs to another restaurant");
        return o;
    }
    /** Own restaurant's orders, newest first; unpaid PAYMENT_PENDING
     *  orders are not placed yet and stay hidden from the kitchen. */
    @Transactional(readOnly=true)
    public List<OrderView> restaurantOrders(Long userId,String search,String status){
        Long restaurantId=requireRestaurantId(userId);
        String wanted=isBlank(status)?null:status.trim().toUpperCase(Locale.ROOT);
        return orders.findByRestaurantIdOrderByCreatedAtDesc(restaurantId).stream()
            .filter(o->!o.status.equals("PAYMENT_PENDING"))
            .filter(o->wanted==null||wanted.equals(o.status))
            .filter(o->matches(search,o.orderCode,o.restaurantName,o.receiverName,o.receiverPhone))
            .sorted(OrderService::newestFirst)
            .map(o->view(o,false)).toList();
    }
    @Transactional(readOnly=true)
    public AdminOrderDetail restaurantOrderDetail(Long userId,String orderCode){
        return buildOrderDetail(requireRestaurantOrder(userId,orderCode));
    }
    /**
     * Kitchen moves only: ACCEPTED, PREPARING, ready
     * (WAITING_PARTNER_ASSIGNMENT, or PARTNER_ASSIGNED when a partner is
     * already assigned), and CANCELLED as a rejection (same refund path
     * as a customer/admin cancel, legal only before PREPARING).
     * Delivery-leg statuses are forbidden for this role; illegal steps
     * within the allowed set conflict via the shared state machine.
     */
    @Transactional
    public OrderView restaurantTransition(Long userId,String orderCode,StatusRequest req){
        String to=requireToStatus(req);
        if(!Set.of("ACCEPTED","PREPARING","WAITING_PARTNER_ASSIGNMENT",
                "PARTNER_ASSIGNED","CANCELLED").contains(to))
            throw ApiException.forbidden(
                "Restaurant partners cannot move orders to "+to);
        Order o=requireRestaurantOrder(userId,orderCode);
        if(o.status.equals("PAYMENT_PENDING"))
            throw ApiException.conflict("Order is not placed yet (payment pending)");
        if(to.equals("CANCELLED")) return cancelOrder(o,"Rejected by restaurant");
        if(to.equals("WAITING_PARTNER_ASSIGNMENT")&&o.assignedPartner!=null)
            throw ApiException.conflict("A delivery partner is already assigned;"
                +" move the order to PARTNER_ASSIGNED when it is ready");
        return transitionOrder(o,to,"Restaurant status update");
    }
    /**
     * Resolve the delivery-partner row for a DELIVERY account: the row
     * whose linkedUserId is this user, else the row whose id is the
     * account's riderId. An existing account with no matching profile
     * (blank, legacy non-numeric, or stale riderId) auto-creates one on
     * first delivery load and links it back to auth (idempotent and
     * race-safe via the unique linked_user_id index). A riderId pointing
     * at a row linked to a different user stays 403.
     */
    private DeliveryPartner requireDeliveryPartner(Long userId){
        var account=authClient.requireUser(userId);
        if(account==null)
            throw ApiException.notFound("Delivery partner profile",userId);
        if(account.role()!=null&&!"DELIVERY".equals(account.role()))
            throw ApiException.forbidden("Delivery access required");
        var linked=partners.findFirstByLinkedUserIdOrderByIdAsc(userId);
        if(linked.isPresent()){
            DeliveryPartner p=linked.get();
            if(isBlank(account.riderId()))
                authClient.linkRider(userId,p.id,false);
            return p;
        }
        Long riderRowId=null;
        if(!isBlank(account.riderId())){
            try{ riderRowId=Long.parseLong(account.riderId().trim()); }
            catch(NumberFormatException ignored){ /* stale text id: auto-create below */ }
        }
        if(riderRowId!=null){
            var byRiderId=partners.findById(riderRowId);
            if(byRiderId.isPresent()){
                DeliveryPartner p=byRiderId.get();
                if(p.linkedUserId!=null&&!p.linkedUserId.equals(userId))
                    throw ApiException.forbidden(
                        "This delivery profile is linked to another account");
                if(p.linkedUserId==null){
                    p.linkedUserId=userId; p.updatedAt=Instant.now();
                    partners.save(p);
                }
                return p;
            }
        }
        // First load with no profile: auto-create + link both ways.
        DeliveryPartner p=newDeliveryProfile(userId,account.name(),
            account.mobile(),null,null);
        try{ partners.saveAndFlush(p); }
        catch(org.springframework.dao.DataIntegrityViolationException race){
            p=partners.findFirstByLinkedUserIdOrderByIdAsc(userId)
                .orElseThrow(()->new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                    "Delivery profile could not be created right now; please retry"));
        }
        authClient.linkRider(userId,p.id,!isBlank(account.riderId()));
        return p;
    }
    /** First self-service touch of a riderId-matched row records the link. */
    private void linkIfNeeded(DeliveryPartner p,Long userId){
        if(p.linkedUserId==null){ p.linkedUserId=userId; partners.save(p); }
    }
    @Transactional
    public DeliveryPartnerView deliveryProfile(Long userId){
        return partnerView(requireDeliveryPartner(userId),activeOrderCounts());
    }
    /** Own profile only; online/active/rating/trips/link are untouched. */
    @Transactional
    public DeliveryPartnerView updateDeliveryProfile(Long userId,DeliveryProfileRequest req){
        DeliveryPartner p=requireDeliveryPartner(userId);
        if(req==null) throw ApiException.validation("Profile details are required",Map.of());
        Map<String,String> errors=partnerFieldErrors(req.name(),req.phone(),req.area(),req.vehicle());
        if(!errors.isEmpty())
            throw ApiException.validation("Please fix the highlighted fields",errors);
        p.name=req.name().trim(); p.phone=req.phone().trim(); p.area=req.area().trim();
        p.vehicle=isBlank(req.vehicle())?null:req.vehicle().trim();
        p.updatedAt=Instant.now();
        linkIfNeeded(p,userId);
        return partnerView(partners.save(p),activeOrderCounts());
    }
    @Transactional
    public DeliveryPartnerView setDeliveryOnline(Long userId,OnlineRequest req){
        if(req==null||req.online()==null)
            throw ApiException.validation("online is required",Map.of("online","required"));
        DeliveryPartner p=requireDeliveryPartner(userId);
        if(req.online()&&!p.active)
            throw ApiException.conflict("Delivery partner is inactive and cannot go online");
        p.online=req.online(); p.updatedAt=Instant.now();
        linkIfNeeded(p,userId);
        return partnerView(partners.save(p),activeOrderCounts());
    }
    private boolean isMine(DeliveryPartner p,Order o){
        return o.assignedPartner!=null&&Objects.equals(o.assignedPartner.id,p.id);
    }
    private boolean isClaimablePool(Order o){
        return o.status.equals("WAITING_PARTNER_ASSIGNMENT")&&o.assignedPartner==null;
    }
    /** Orders assigned to me (any status) plus the unassigned
     *  WAITING_PARTNER_ASSIGNMENT pool I can claim, newest first. */
    @Transactional
    public List<OrderView> deliveryOrders(Long userId){
        DeliveryPartner p=requireDeliveryPartner(userId);
        Map<Long,Order> visible=new LinkedHashMap<>();
        for(Order o:orders.findByAssignedPartnerIdOrderByCreatedAtDesc(p.id))
            visible.put(o.id,o);
        for(Order o:orders.findByStatusIn(List.of("WAITING_PARTNER_ASSIGNMENT")))
            if(isClaimablePool(o)) visible.putIfAbsent(o.id,o);
        return visible.values().stream().sorted(OrderService::newestFirst)
            .map(o->view(o,false)).toList();
    }
    @Transactional
    public AdminOrderDetail deliveryOrderDetail(Long userId,String orderCode){
        DeliveryPartner p=requireDeliveryPartner(userId);
        Order o=requireOrder(orderCode);
        if(!isMine(p,o)&&!isClaimablePool(o))
            throw ApiException.forbidden("This order is not assigned to you");
        return buildOrderDetail(o);
    }
    /**
     * Claim a waiting pool order (row-locked, so concurrent claims
     * serialise and the loser sees the winner's assignment and gets a
     * 409) or accept an order already assigned to me. Claiming needs an
     * active, online partner; accepting an assigned order needs active
     * (going offline after assignment does not strand the order).
     * Re-accepting an order already in progress is idempotent.
     */
    @Transactional
    public OrderView deliveryAccept(Long userId,String orderCode){
        DeliveryPartner p=requireDeliveryPartner(userId);
        Order o=orders.findByOrderCodeForUpdate(orderCode)
            .orElseThrow(()->ApiException.notFound("Order",orderCode));
        if(isMine(p,o)){
            if(!p.active) throw ApiException.conflict("Delivery partner is inactive");
            if(o.status.equals("DELIVERED")||o.status.equals("CANCELLED"))
                throw ApiException.conflict("Order is already "+o.status.toLowerCase(Locale.ROOT));
            linkIfNeeded(p,userId);
            if(o.status.equals("WAITING_PARTNER_ASSIGNMENT"))
                return transitionOrder(o,"PARTNER_ASSIGNED",
                    "Delivery partner accepted: "+p.name);
            return view(o,true); // already accepted / in progress
        }
        if(o.assignedPartner!=null)
            throw ApiException.conflict("Order has already been claimed by another partner");
        if(!o.status.equals("WAITING_PARTNER_ASSIGNMENT"))
            throw ApiException.conflict(
                "Order is not waiting for a delivery partner (status "+o.status+")");
        if(!p.active) throw ApiException.conflict("Delivery partner is inactive");
        if(!p.online) throw ApiException.conflict(
            "Go online before claiming an order");
        linkIfNeeded(p,userId);
        o.assignedPartner=p; o.assignedAt=Instant.now();
        return transitionOrder(o,"PARTNER_ASSIGNED",
            "Delivery partner claimed order: "+p.name);
    }
    /** Delivery-leg moves only, on orders assigned to me. DELIVERED is
     *  not reachable here: it needs the OTP check in deliveryDeliver. */
    @Transactional
    public OrderView deliveryTransition(Long userId,String orderCode,StatusRequest req){
        String to=requireToStatus(req);
        if(!Set.of("PICKED_UP","ON_THE_WAY","NEARBY").contains(to))
            throw ApiException.forbidden(
                "Delivery partners cannot move orders to "+to);
        DeliveryPartner p=requireDeliveryPartner(userId);
        Order o=requireOrder(orderCode);
        if(!isMine(p,o))
            throw ApiException.forbidden("This order is not assigned to you");
        return transitionOrder(o,to,"Delivery partner status update");
    }
    /**
     * Complete delivery with the customer's OTP. Legal only from
     * NEARBY, only on my assigned order. The OTP is verified
     * server-side against tracking-service's stored code (see
     * TrackingClient); a wrong code is 422 and changes nothing, an
     * unverifiable code is 503. COD collection, the trip count, the
     * profile hook and the notification come from the shared
     * DELIVERED transition.
     */
    @Transactional
    public OrderView deliveryDeliver(Long userId,String orderCode,DeliverRequest req){
        String otp=req==null||req.otp()==null?"":req.otp().trim();
        if(!otp.matches("[0-9]{4}"))
            throw ApiException.validation("Enter the 4-digit delivery OTP",
                Map.of("otp","4 digits"));
        DeliveryPartner p=requireDeliveryPartner(userId);
        Order o=requireOrder(orderCode);
        if(!isMine(p,o))
            throw ApiException.forbidden("This order is not assigned to you");
        if(!o.status.equals("NEARBY"))
            throw ApiException.conflict(
                "Order can only be delivered from NEARBY (status "+o.status+")");
        String expected=trackingClient.deliveryOtp(o.orderCode,o.userId);
        boolean matches=java.security.MessageDigest.isEqual(
            expected.getBytes(java.nio.charset.StandardCharsets.UTF_8),
            otp.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        if(!matches)
            throw new ApiException(ErrorCode.UNPROCESSABLE,
                "Incorrect delivery OTP. Ask the customer for the code shown in tracking.");
        return transitionOrder(o,"DELIVERED","Delivered (OTP verified)",true);
    }
    private static String requireToStatus(StatusRequest req){
        String to=req==null||isBlank(req.toStatus())?null
            :req.toStatus().trim().toUpperCase(Locale.ROOT);
        if(to==null) throw ApiException.validation("toStatus is required",
            Map.of("toStatus","required"));
        if(!FLOW.contains(to)&&!to.equals("CANCELLED"))
            throw ApiException.validation("Unknown status: "+to,
                Map.of("toStatus",to));
        return to;
    }
    private Order requireOrder(String code){
        return orders.findByOrderCode(code)
            .orElseThrow(()->ApiException.notFound("Order",code));
    }
    private static boolean isBlank(String s){ return s==null||s.isBlank(); }
    private static boolean matches(String search,String... fields){
        if(isBlank(search)) return true;
        String needle=search.trim().toLowerCase(Locale.ROOT);
        for(String f:fields)
            if(f!=null&&f.toLowerCase(Locale.ROOT).contains(needle)) return true;
        return false;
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
            case "WAITING_PARTNER_ASSIGNMENT"->new String[]{"Waiting for partner assignment","Your food is ready at "+o.restaurantName+" and is waiting for a delivery partner to be assigned."};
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
        Instant statusSince=ev.stream().filter(e->o.status.equals(e.toStatus()))
            .map(EventView::createdAt).reduce((a,b)->b)
            .orElse(o.updatedAt!=null?o.updatedAt:o.createdAt);
        var eta=EtaCalculator.estimate(o.status,o.etaMinutes,o.createdAt,
            o.scheduledAt,statusSince,Instant.now());
        return new OrderView(o.id,o.orderCode,o.userId,o.status,o.restaurantName,o.restaurantId,items,o.addressLine(),
            o.addressLabel,o.receiverName,o.receiverPhone,o.instructions,o.contactless,o.scheduledAt,
            o.couponCode,o.itemSubtotal,o.couponDiscount,o.deliveryFee,o.gst,o.platformFee,o.tip,o.total,
            o.paymentMethod,o.paymentStatus,o.paymentRef,eta.etaMinutes(),eta.originalEtaMinutes(),
            eta.originalEtaAt(),eta.etaAt(),eta.etaUpdatedAt(),eta.delayed(),eta.delayMinutes(),
            o.createdAt,ev,
            pay==null?null:pay.provider(),pay==null?null:pay.razorpayKeyId(),
            pay==null?null:pay.razorpayOrderId(),pay==null?o.total*100:pay.amountPaise(),
            pay!=null&&pay.testMode(),
            o.assignedPartner==null?null:new DeliveryPartnerSummary(o.assignedPartner.id,
                o.assignedPartner.name,o.assignedPartner.phone,o.assignedPartner.area,
                o.assignedPartner.vehicle,o.assignedPartner.online,o.assignedPartner.rating,
                o.assignedPartner.trips),
            o.assignedAt);
    }
}
