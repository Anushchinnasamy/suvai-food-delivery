package com.suvai.order;
import com.suvai.common.error.ApiException;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class OrderServiceTest {
    private OrderStatusEventRepository events;
    private DeliveryPartnerRepository partners;
    private NotificationClient notifications;
    private ProfileClient profile;
    private AuthClient authClient;
    private CatalogClient catalogClient;
    private GroupClient groupClient;
    private TrackingClient trackingClient;
    private long nextPartnerId=100;
    private OrderService svc(OrderRepository orders,CouponRepository coupons,CartClient cart,
                             PaymentClient pay,WalletClient wallet){
        return svc(orders,coupons,cart,pay,wallet,false);
    }
    private OrderService svc(OrderRepository orders,CouponRepository coupons,CartClient cart,
                             PaymentClient pay,WalletClient wallet,boolean progression){
        events=mock(OrderStatusEventRepository.class);
        when(events.findByOrderIdOrderByCreatedAtAsc(any())).thenReturn(List.of());
        partners=mock(DeliveryPartnerRepository.class);
        when(partners.findAll()).thenReturn(List.of());
        lenient().when(partners.findFirstByLinkedUserIdOrderByIdAsc(any()))
            .thenReturn(Optional.empty());
        when(partners.save(any())).thenAnswer(i->{DeliveryPartner p=i.getArgument(0);
            if(p.id==null)p.id=nextPartnerId++; return p;});
        lenient().when(partners.saveAndFlush(any())).thenAnswer(i->{DeliveryPartner p=i.getArgument(0);
            if(p.id==null)p.id=nextPartnerId++; return p;});
        when(orders.findAll()).thenReturn(List.of());
        when(orders.findByStatusIn(anyList())).thenReturn(List.of());
        when(orders.findByStatusInForUpdate(anyList())).thenReturn(List.of());
        // orders.save is stubbed per test (placement tests need store semantics)
        notifications=mock(NotificationClient.class);
        profile=mock(ProfileClient.class);
        authClient=mock(AuthClient.class);
        catalogClient=mock(CatalogClient.class);
        groupClient=mock(GroupClient.class);
        trackingClient=mock(TrackingClient.class);
        return new OrderService(orders,coupons,events,partners,cart,pay,wallet,
            notifications,profile,authClient,catalogClient,groupClient,trackingClient,progression,60,60,180,120,60,60);
    }
    private OrderService adminSvc(OrderRepository orders){
        return svc(orders,mock(CouponRepository.class),mock(CartClient.class),
            mock(PaymentClient.class),mock(WalletClient.class));
    }
    private Order order(String code,String status){
        Order o=new Order(); o.id=1L; o.orderCode=code; o.userId=7L; o.restaurantId=3L;
        o.restaurantName="Biryani House"; o.status=status; o.paymentMethod="COD";
        o.paymentStatus="COD_PENDING"; o.idempotencyKey="k-"+code;
        o.receiverName="Anush"; o.receiverPhone="9876543210"; o.total=300;
        o.createdAt=Instant.now(); o.updatedAt=Instant.now();
        return o;
    }
    private DeliveryPartner partner(long id,String name,boolean online,boolean active){
        DeliveryPartner p=new DeliveryPartner(); p.id=id; p.name=name;
        p.phone="9840011223"; p.area="Adyar"; p.vehicle="Honda Activa";
        p.online=online; p.active=active; p.rating=4.8; p.trips=120;
        p.createdAt=Instant.now(); p.updatedAt=Instant.now();
        return p;
    }
    private CartClient.Cart sampleCart(){
        return new CartClient.Cart(1L,7L,3L,"Suvai Biryani House",
            List.of(new CartClient.Item(11L,101L,"Chicken Biryani",false,299,0,List.of(),"Medium",null,1,299)),
            1,new CartClient.Bill(299,0,15,5,319));
    }
    private OrderService.PlaceOrderRequest req(String method,String coupon){
        return new OrderService.PlaceOrderRequest("Home","Flat 4B","OMR, Thoraipakkam",null,"Chennai","600097",
            "Anush","9876543210","Leave at door",true,null,coupon,30,method,"anush@okhdfc",null,null);
    }
    @Test void couponValidation(){
        CouponRepository coupons=mock(CouponRepository.class);
        when(coupons.findByCodeIgnoreCase("SUVAI50"))
            .thenReturn(Optional.of(new Coupon("SUVAI50","50% up to 100","PERCENT",50,199,100)));
        when(coupons.findByCodeIgnoreCase("FIRST100"))
            .thenReturn(Optional.of(new Coupon("FIRST100","Flat 100","FLAT",100,399,100)));
        var svc=svc(mock(OrderRepository.class),coupons,mock(CartClient.class),mock(PaymentClient.class),mock(WalletClient.class));
        assertEquals(100,svc.validateCoupon("SUVAI50",299,0).discount()); // capped
        ApiException ex=assertThrows(ApiException.class,()->svc.validateCoupon("FIRST100",299,0));
        assertEquals(422,ex.httpStatus()); assertTrue(ex.getMessage().contains("more"));
        assertThrows(ApiException.class,()->svc.validateCoupon("NOPE",500,0));
    }
    @Test void idempotentPlacementReplay(){
        OrderRepository orders=mock(OrderRepository.class);
        List<Order> store=new ArrayList<>();
        when(orders.findByIdempotencyKey(anyString())).thenAnswer(i->store.stream()
            .filter(o->o.idempotencyKey.equals(i.getArgument(0))).findFirst());
        when(orders.save(any())).thenAnswer(i->{Order o=i.getArgument(0); o.id=1L; store.add(o); return o;});
        CouponRepository coupons=mock(CouponRepository.class);
        when(coupons.findByCodeIgnoreCase("SUVAI50"))
            .thenReturn(Optional.of(new Coupon("SUVAI50","50%","PERCENT",50,199,100)));
        CartClient cart=mock(CartClient.class); when(cart.cart(7L)).thenReturn(sampleCart());
        PaymentClient pay=mock(PaymentClient.class);
        when(pay.pay(anyLong(),anyString(),anyMap()))
            .thenReturn(new PaymentClient.Payment(9L,"x",249,"UPI","SUCCESS","pay_1",null,"simulated",null,null,24900,false));
        var svc=svc(orders,coupons,cart,pay,mock(WalletClient.class));
        var first=svc.placeOrder(7L,"key-1",req("UPI","SUVAI50"));
        assertEquals("PLACED",first.status()); assertEquals(100,first.couponDiscount());
        assertEquals(299-100+0+15+5+30,first.total()); assertEquals("PAID",first.paymentStatus());
        var replay=svc.placeOrder(7L,"key-1",req("UPI","SUVAI50"));
        assertEquals(first.orderCode(),replay.orderCode()); assertEquals(1,store.size());
        verify(pay,times(1)).pay(anyLong(),anyString(),anyMap());
        verify(cart,times(1)).clear(7L);
    }
    @Test void illegalTransitionAndCancelRefund(){
        Order o=new Order(); o.id=2L; o.orderCode="SUV123"; o.userId=7L; o.restaurantId=3L;
        o.restaurantName="Place"; o.status="PLACED"; o.paymentMethod="UPI"; o.paymentStatus="PAID";
        o.idempotencyKey="k"; o.receiverName="Anush";
        OrderRepository orders=mock(OrderRepository.class);
        when(orders.findByOrderCode("SUV123")).thenReturn(Optional.of(o));
        when(orders.save(any())).thenAnswer(i->i.getArgument(0));
        PaymentClient pay=mock(PaymentClient.class);
        var svc=svc(orders,mock(CouponRepository.class),mock(CartClient.class),pay,mock(WalletClient.class));
        ApiException ex=assertThrows(ApiException.class,()->svc.transition(7L,"SUV123","DELIVERED",null));
        assertEquals(409,ex.httpStatus()); // no skipping to DELIVERED
        o.status="NEARBY";
        assertEquals(403,assertThrows(ApiException.class,
            ()->svc.transition(7L,"SUV123","DELIVERED",null)).httpStatus());
        o.status="PLACED";
        var cancelled=svc.cancel(7L,"SUV123");
        assertEquals("CANCELLED",cancelled.status()); assertEquals("REFUNDED",cancelled.paymentStatus());
        verify(pay).refundByOrder(anyLong(),"SUV123");
        o.status="PREPARING";
        assertThrows(ApiException.class,()->svc.cancel(7L,"SUV123"));
    }
    @Test void codSkipsPayment(){
        OrderRepository orders=mock(OrderRepository.class);
        when(orders.findByIdempotencyKey(anyString())).thenReturn(Optional.empty());
        when(orders.save(any())).thenAnswer(i->{Order o=i.getArgument(0);o.id=3L;return o;});
        CartClient cart=mock(CartClient.class); when(cart.cart(7L)).thenReturn(sampleCart());
        PaymentClient pay=mock(PaymentClient.class);
        var svc=svc(orders,mock(CouponRepository.class),cart,pay,mock(WalletClient.class));
        var v=svc.placeOrder(7L,"cod-1",req("COD",null));
        assertEquals("COD_PENDING",v.paymentStatus());
        verifyNoInteractions(pay);
    }
    @Test void deliveryPartnerCrudValidationAndDeactivate(){
        var svc=adminSvc(mock(OrderRepository.class));
        List<DeliveryPartner> store=new ArrayList<>();
        when(partners.findAll()).thenAnswer(i->new ArrayList<>(store));
        when(partners.findById(anyLong())).thenAnswer(i->store.stream()
            .filter(p->p.id.equals(i.getArgument(0))).findFirst());
        when(partners.save(any())).thenAnswer(i->{DeliveryPartner p=i.getArgument(0);
            if(p.id==null)p.id=nextPartnerId++;
            if(!store.contains(p))store.add(p); return p;});
        var created=svc.createDeliveryPartner(new OrderService.DeliveryPartnerRequest(
            " Karthik ","9840011223","Adyar","Honda Activa",true,null,55L,4.9,10));
        assertEquals("Karthik",created.name()); assertTrue(created.active());
        assertTrue(created.online()); assertEquals(55L,created.linkedUserId());
        assertEquals(0,created.activeOrderCount());
        // activeOrderCount counts in-flight orders assigned to the partner
        Order active=order("SUV1","ON_THE_WAY"); active.assignedPartner=store.get(0);
        OrderRepository orders2=mock(OrderRepository.class);
        var svc2=adminSvc(orders2); // fresh mocks; rewire the partner store
        when(partners.findAll()).thenAnswer(i->new ArrayList<>(store));
        when(orders2.findByStatusIn(anyList())).thenReturn(List.of(active));
        assertEquals(1,svc2.listDeliveryPartners("karthik").get(0).activeOrderCount());
        assertEquals(1,svc2.listDeliveryPartners("adyar").size());
        assertTrue(svc2.listDeliveryPartners("velachery").isEmpty());
        // validation: name/phone/area required, rating 0-5, trips >= 0
        assertEquals(400,assertThrows(ApiException.class,()->svc.createDeliveryPartner(
            new OrderService.DeliveryPartnerRequest(" ","9840011223","Adyar",null,
                null,null,null,null,null))).httpStatus());
        assertThrows(ApiException.class,()->svc.createDeliveryPartner(
            new OrderService.DeliveryPartnerRequest("Karthik","","Adyar",null,
                null,null,null,null,null)));
        assertThrows(ApiException.class,()->svc.createDeliveryPartner(
            new OrderService.DeliveryPartnerRequest("Karthik","9840011223"," ",null,
                null,null,null,null,null)));
        assertThrows(ApiException.class,()->svc.createDeliveryPartner(
            new OrderService.DeliveryPartnerRequest("Karthik","9840011223","Adyar",null,
                null,null,null,5.5,null)));
        assertThrows(ApiException.class,()->svc.createDeliveryPartner(
            new OrderService.DeliveryPartnerRequest("Karthik","9840011223","Adyar",null,
                null,null,null,null,-1)));
        // update: null online/active/rating/trips keep stored values
        var updated=svc.updateDeliveryPartner(created.id(),
            new OrderService.DeliveryPartnerRequest("Karthik Raja","9840011223",
                "Thoraipakkam",null,null,null,null,null,null));
        assertEquals("Thoraipakkam",updated.area()); assertNull(updated.vehicle());
        assertTrue(updated.online()); assertEquals(4.9,updated.rating());
        assertEquals(10,updated.trips()); assertNull(updated.linkedUserId());
        // delete deactivates and takes the partner offline, row kept
        var deleted=svc.deactivateDeliveryPartner(created.id());
        assertFalse(deleted.active()); assertFalse(deleted.online());
        assertEquals(1,store.size());
        assertEquals(404,assertThrows(ApiException.class,()->svc.updateDeliveryPartner(999L,
            new OrderService.DeliveryPartnerRequest("X","9840011223","Adyar",null,
                null,null,null,null,null))).httpStatus());
    }
    @Test void adminOrdersSearchStatusAndStats(){
        OrderRepository orders=mock(OrderRepository.class);
        var svc=adminSvc(orders);
        DeliveryPartner rider=partner(1L,"Karthik",true,true);
        Order deliveredToday=order("SUV300","DELIVERED"); deliveredToday.total=500;
        deliveredToday.assignedPartner=rider; deliveredToday.assignedAt=Instant.now();
        deliveredToday.city="Chennai";
        OrderItem vegItem=new OrderItem(); vegItem.veg=true; vegItem.quantity=2;
        deliveredToday.items.add(vegItem);
        Order preparing=order("SUV100","PREPARING"); preparing.total=200;
        preparing.restaurantId=4L; preparing.restaurantName="Dosa Plaza";
        preparing.receiverName="Priya"; preparing.receiverPhone="9000000001";
        preparing.city="Chennai";
        OrderItem nonVegItem=new OrderItem(); nonVegItem.veg=false; nonVegItem.quantity=3;
        preparing.items.add(nonVegItem);
        preparing.createdAt=deliveredToday.createdAt; // same IST day, any run time
        Order onTheWay=order("SUV200","ON_THE_WAY"); onTheWay.assignedPartner=rider;
        onTheWay.city="Chennai";
        onTheWay.createdAt=Instant.now().minus(1,ChronoUnit.DAYS);
        Order deliveredOld=order("SUV400","DELIVERED"); deliveredOld.total=700;
        deliveredOld.createdAt=Instant.now().minus(2,ChronoUnit.DAYS);
        deliveredOld.updatedAt=deliveredOld.createdAt; // city null -> Unknown
        Order cancelled=order("SUV050","CANCELLED"); cancelled.total=999;
        cancelled.restaurantId=5L; cancelled.restaurantName="Cancelled Place";
        cancelled.city="Madurai";
        OrderItem cancelledItem=new OrderItem(); cancelledItem.veg=true;
        cancelledItem.quantity=10; cancelled.items.add(cancelledItem);
        cancelled.createdAt=Instant.now().minus(3,ChronoUnit.DAYS);
        when(orders.findAll()).thenReturn(List.of(cancelled,onTheWay,deliveredOld,
            deliveredToday,preparing));
        when(partners.findAll()).thenReturn(List.of(rider,
            partner(2L,"Priya",false,true),partner(3L,"Deepak",true,false)));
        var all=svc.adminOrders(null,null);
        assertEquals(List.of("SUV300","SUV100","SUV200","SUV400","SUV050"),
            all.stream().map(OrderService.OrderView::orderCode).toList()); // newest first
        assertNotNull(all.get(0).deliveryPartner());
        assertEquals("Karthik",all.get(0).deliveryPartner().name());
        assertNotNull(all.get(0).assignedAt());
        assertNull(all.get(1).deliveryPartner()); assertNull(all.get(1).assignedAt());
        assertEquals(1,svc.adminOrders("priya",null).size());
        assertEquals(1,svc.adminOrders("9000000001",null).size());
        assertEquals(1,svc.adminOrders("dosa",null).size());
        assertEquals(2,svc.adminOrders(null,"delivered").size());
        assertEquals(1,svc.adminOrders("suv100","PREPARING").size());
        assertTrue(svc.adminOrders("suv100","DELIVERED").isEmpty());
        var stats=svc.adminStats();
        assertEquals(5,stats.orders()); assertEquals(2,stats.ordersToday());
        assertEquals(2,stats.activeOrders()); assertEquals(2,stats.deliveredOrders());
        assertEquals(1,stats.cancelledOrders());
        assertEquals(1200,stats.revenue()); // delivered only
        assertEquals(500,stats.deliveredRevenueToday());
        assertEquals(1,stats.unassignedActiveOrders());
        assertEquals(2,stats.deliveryPartners()); // active only
        assertEquals(1,stats.onlineDeliveryPartners());
        // trend: last 14 IST days including today, zero-filled
        assertEquals(14,stats.trend().size());
        assertEquals(LocalDate.now(ZoneId.of("Asia/Kolkata")).toString(),
            stats.trend().get(13).date());
        assertEquals(0,stats.trend().get(0).orders());
        assertEquals(0,stats.trend().get(0).revenue());
        assertEquals(2,stats.trend().get(13).orders());
        assertEquals(700,stats.trend().get(13).revenue()); // 500 + 200 placed
        assertEquals(1,stats.trend().get(12).orders());
        assertEquals(300,stats.trend().get(12).revenue());
        assertEquals(700,stats.trend().get(11).revenue());
        assertEquals(1,stats.trend().get(10).orders()); // cancelled counts as an order
        assertEquals(0,stats.trend().get(10).revenue()); // but not as revenue
        // ordersByStatus: every known status, zero-filled
        assertEquals(10,stats.ordersByStatus().size());
        Map<String,Long> byStatus=new HashMap<>();
        stats.ordersByStatus().forEach(s->byStatus.put(s.status(),s.count()));
        assertEquals(2L,byStatus.get("DELIVERED"));
        assertEquals(1L,byStatus.get("PREPARING"));
        assertEquals(1L,byStatus.get("ON_THE_WAY"));
        assertEquals(1L,byStatus.get("CANCELLED"));
        assertEquals(0L,byStatus.get("PLACED"));
        // topRestaurants: placed orders only, cancelled restaurant excluded
        assertEquals(2,stats.topRestaurants().size());
        assertEquals(3L,stats.topRestaurants().get(0).restaurantId());
        assertEquals("Biryani House",stats.topRestaurants().get(0).restaurantName());
        assertEquals(3,stats.topRestaurants().get(0).orders());
        assertEquals(1500,stats.topRestaurants().get(0).revenue());
        assertEquals("Dosa Plaza",stats.topRestaurants().get(1).restaurantName());
        // ordersByCity: orders have city, not area; blank city is Unknown
        assertEquals(List.of("Chennai","Unknown"),
            stats.ordersByCity().stream().map(OrderService.CityOrders::city).toList());
        assertEquals(3,stats.ordersByCity().get(0).orders());
        assertEquals(1,stats.ordersByCity().get(1).orders());
        // partnerWorkload: active partners only, busiest first
        assertEquals(2,stats.partnerWorkload().size());
        assertEquals("Karthik",stats.partnerWorkload().get(0).name());
        assertEquals(1,stats.partnerWorkload().get(0).activeOrders());
        assertEquals(1,stats.partnerWorkload().get(0).deliveredOrders());
        assertTrue(stats.partnerWorkload().get(0).online());
        assertEquals("Priya",stats.partnerWorkload().get(1).name());
        assertEquals(0,stats.partnerWorkload().get(1).activeOrders());
        assertFalse(stats.partnerWorkload().get(1).online());
        // vegSplit: item quantities of placed orders (cancelled items excluded)
        assertEquals("Veg",stats.vegSplit().get(0).label());
        assertEquals(2,stats.vegSplit().get(0).items());
        assertEquals("Non-veg",stats.vegSplit().get(1).label());
        assertEquals(3,stats.vegSplit().get(1).items());
    }
    @Test void adminAssignAndReassign(){
        OrderRepository orders=mock(OrderRepository.class);
        var svc=adminSvc(orders);
        Order preparing=order("SUVP","PREPARING"), placed=order("SUVL","PLACED"),
            delivered=order("SUVD","DELIVERED");
        Map<String,Order> byCode=Map.of("SUVP",preparing,"SUVL",placed,"SUVD",delivered);
        when(orders.findByOrderCode(anyString()))
            .thenAnswer(i->Optional.ofNullable(byCode.get(i.getArgument(0))));
        when(partners.findById(1L)).thenReturn(Optional.of(partner(1L,"Karthik",true,true)));
        when(partners.findById(2L)).thenReturn(Optional.of(partner(2L,"Priya",false,true)));
        when(partners.findById(3L)).thenReturn(Optional.of(partner(3L,"Deepak",true,false)));
        when(partners.findById(4L)).thenReturn(Optional.of(partner(4L,"Sneha",true,true)));
        // PREPARING -> PARTNER_ASSIGNED with event + notification
        var v=svc.assignDeliveryPartner("SUVP",new OrderService.AssignPartnerRequest(1L));
        assertEquals("PARTNER_ASSIGNED",v.status());
        assertEquals("Karthik",v.deliveryPartner().name());
        assertEquals(1L,v.deliveryPartner().id()); assertNotNull(v.assignedAt());
        var captor=ArgumentCaptor.forClass(OrderStatusEvent.class);
        verify(events,atLeastOnce()).save(captor.capture());
        assertTrue(captor.getAllValues().stream().anyMatch(e->
            "PREPARING".equals(e.fromStatus)&&"PARTNER_ASSIGNED".equals(e.toStatus)));
        verify(notifications).notify(eq(7L),eq("ORDER"),eq("Partner assigned"),
            anyString(),eq("SUVP"));
        // reassign keeps the status, swaps the partner
        var reassigned=svc.assignDeliveryPartner("SUVP",
            new OrderService.AssignPartnerRequest(4L));
        assertEquals("PARTNER_ASSIGNED",reassigned.status());
        assertEquals("Sneha",reassigned.deliveryPartner().name());
        // earlier status keeps its status but shows the partner
        var early=svc.assignDeliveryPartner("SUVL",new OrderService.AssignPartnerRequest(1L));
        assertEquals("PLACED",early.status());
        assertEquals("Karthik",early.deliveryPartner().name());
        // guards: offline, inactive, finished order, unknown partner, missing id
        assertEquals(409,assertThrows(ApiException.class,()->svc.assignDeliveryPartner(
            "SUVL",new OrderService.AssignPartnerRequest(2L))).httpStatus());
        assertThrows(ApiException.class,()->svc.assignDeliveryPartner(
            "SUVL",new OrderService.AssignPartnerRequest(3L)));
        assertThrows(ApiException.class,()->svc.assignDeliveryPartner(
            "SUVD",new OrderService.AssignPartnerRequest(1L)));
        assertEquals(404,assertThrows(ApiException.class,()->svc.assignDeliveryPartner(
            "SUVL",new OrderService.AssignPartnerRequest(99L))).httpStatus());
        assertEquals(400,assertThrows(ApiException.class,()->svc.assignDeliveryPartner(
            "SUVL",new OrderService.AssignPartnerRequest(null))).httpStatus());
    }
    @Test void adminUnassign(){
        OrderRepository orders=mock(OrderRepository.class);
        var svc=adminSvc(orders);
        DeliveryPartner rider=partner(1L,"Karthik",true,true);
        Order assigned=order("SUVA","PARTNER_ASSIGNED");
        assigned.assignedPartner=rider; assigned.assignedAt=Instant.now();
        Order placed=order("SUVL","PLACED"); placed.assignedPartner=rider;
        placed.assignedAt=Instant.now();
        Order pickedUp=order("SUVU","PICKED_UP"); pickedUp.assignedPartner=rider;
        Order unassigned=order("SUVN","PLACED");
        Map<String,Order> byCode=Map.of("SUVA",assigned,"SUVL",placed,
            "SUVU",pickedUp,"SUVN",unassigned);
        when(orders.findByOrderCode(anyString()))
            .thenAnswer(i->Optional.ofNullable(byCode.get(i.getArgument(0))));
        var reverted=svc.unassignDeliveryPartner("SUVA");
        assertEquals("WAITING_PARTNER_ASSIGNMENT",reverted.status());
        assertNull(reverted.deliveryPartner()); assertNull(reverted.assignedAt());
        var captor=ArgumentCaptor.forClass(OrderStatusEvent.class);
        verify(events,atLeastOnce()).save(captor.capture());
        assertTrue(captor.getAllValues().stream().anyMatch(e->
            "PARTNER_ASSIGNED".equals(e.fromStatus)&&"WAITING_PARTNER_ASSIGNMENT".equals(e.toStatus)));
        var early=svc.unassignDeliveryPartner("SUVL");
        assertEquals("PLACED",early.status()); assertNull(early.deliveryPartner());
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.unassignDeliveryPartner("SUVU")).httpStatus()); // too late
        assertNotNull(pickedUp.assignedPartner);
        assertThrows(ApiException.class,()->svc.unassignDeliveryPartner("SUVN"));
    }
    @Test void adminStatusSharesCustomerSideEffects(){
        OrderRepository orders=mock(OrderRepository.class);
        PaymentClient pay=mock(PaymentClient.class);
        var svc=svc(orders,mock(CouponRepository.class),mock(CartClient.class),pay,
            mock(WalletClient.class));
        Order placed=order("SUV1","PLACED"); placed.paymentMethod="UPI";
        placed.paymentStatus="PAID";
        Order paid=order("SUV2","PLACED"); paid.paymentMethod="UPI";
        paid.paymentStatus="PAID";
        Order nearby=order("SUV3","NEARBY"); // COD_PENDING from the factory
        Order preparing=order("SUV4","PREPARING");
        Map<String,Order> byCode=Map.of("SUV1",placed,"SUV2",paid,
            "SUV3",nearby,"SUV4",preparing);
        when(orders.findByOrderCode(anyString()))
            .thenAnswer(i->Optional.ofNullable(byCode.get(i.getArgument(0))));
        assertEquals("ACCEPTED",svc.adminTransition("SUV1",
            new OrderService.AdminStatusRequest("accepted")).status());
        assertEquals(409,assertThrows(ApiException.class,()->svc.adminTransition("SUV1",
            new OrderService.AdminStatusRequest("DELIVERED"))).httpStatus()); // no skipping
        assertThrows(ApiException.class,()->svc.adminTransition("SUV1",
            new OrderService.AdminStatusRequest("BOGUS")));
        assertEquals(400,assertThrows(ApiException.class,()->svc.adminTransition("SUV1",
            new OrderService.AdminStatusRequest(null))).httpStatus());
        // admin cancel refunds exactly like a customer cancel
        var cancelled=svc.adminTransition("SUV2",
            new OrderService.AdminStatusRequest("CANCELLED"));
        assertEquals("CANCELLED",cancelled.status());
        assertEquals("REFUNDED",cancelled.paymentStatus());
        verify(pay).refundByOrder(anyLong(),"SUV2");
        // cancel is only legal before PREPARING, same as for customers
        assertThrows(ApiException.class,()->svc.adminTransition("SUV4",
            new OrderService.AdminStatusRequest("CANCELLED")));
        // admin cannot mark delivered or collect COD: partner OTP only
        assertEquals(403,assertThrows(ApiException.class,()->svc.adminTransition("SUV3",
            new OrderService.AdminStatusRequest("DELIVERED"))).httpStatus());
        assertEquals("NEARBY",nearby.status);
        assertEquals("COD_PENDING",nearby.paymentStatus);
        verify(profile,never()).orderDelivered(7L,"SUV3",300);
    }
    @Test void progressionWaitsForAssignmentThenStopsAtNearby(){
        OrderRepository orders=mock(OrderRepository.class);
        var svc=svc(orders,mock(CouponRepository.class),mock(CartClient.class),
            mock(PaymentClient.class),mock(WalletClient.class),true);
        DeliveryPartner rider=partner(1L,"Karthik",true,true);
        Order preparingUnassigned=order("SUV1","PREPARING");
        Order preparingAssigned=order("SUV2","PREPARING");
        preparingAssigned.assignedPartner=rider;
        Order waiting=order("SUV5","WAITING_PARTNER_ASSIGNMENT");
        Order partnerAssigned=order("SUV3","PARTNER_ASSIGNED");
        partnerAssigned.assignedPartner=rider; partnerAssigned.assignedAt=Instant.now();
        Order placed=order("SUV4","PLACED");
        Order cancelled=order("SUV6","CANCELLED");
        // Long overdue: pre-assignment orders stop at waiting, assigned
        // orders catch up to NEARBY in one poll and stop there — only
        // the partner's OTP confirmation can mark DELIVERED.
        for(Order o:List.of(preparingUnassigned,preparingAssigned,waiting,partnerAssigned,placed,cancelled))
            o.updatedAt=Instant.now().minusSeconds(3600);
        when(orders.findByStatusInForUpdate(anyList())).thenReturn(
            List.of(preparingUnassigned,preparingAssigned,waiting,partnerAssigned,placed));
        svc.advanceActiveOrders();
        assertEquals("WAITING_PARTNER_ASSIGNMENT",preparingUnassigned.status);
        assertEquals("NEARBY",preparingAssigned.status); // assigned early: skips waiting
        assertEquals("WAITING_PARTNER_ASSIGNMENT",waiting.status); // stopped until admin assigns
        assertEquals("NEARBY",partnerAssigned.status);
        assertEquals("COD_PENDING",partnerAssigned.paymentStatus); // COD only on partner delivery
        assertEquals("WAITING_PARTNER_ASSIGNMENT",placed.status); // PLACED->...->waiting, then stops
        assertEquals("CANCELLED",cancelled.status);
        verify(profile,never()).orderDelivered(anyLong(),anyString(),anyInt());
        // Another poll still leaves NEARBY untouched.
        svc.advanceActiveOrders();
        assertEquals("NEARBY",partnerAssigned.status);
        // Not yet due: a just-assigned order stays PARTNER_ASSIGNED.
        Order fresh=order("SUV7","PARTNER_ASSIGNED");
        fresh.assignedPartner=rider; fresh.updatedAt=Instant.now();
        when(orders.findByStatusInForUpdate(anyList())).thenReturn(List.of(fresh));
        svc.advanceActiveOrders();
        assertEquals("PARTNER_ASSIGNED",fresh.status);
        // Assigning the waiting order restarts background progression to NEARBY.
        when(orders.findByOrderCode("SUV5")).thenReturn(Optional.of(waiting));
        when(partners.findById(1L)).thenReturn(Optional.of(rider));
        var assigned=svc.assignDeliveryPartner("SUV5",new OrderService.AssignPartnerRequest(1L));
        assertEquals("PARTNER_ASSIGNED",assigned.status());
        waiting.updatedAt=Instant.now().minusSeconds(3600);
        when(orders.findByStatusInForUpdate(anyList())).thenReturn(List.of(waiting));
        svc.advanceActiveOrders();
        assertEquals("NEARBY",waiting.status);
        assertEquals("COD_PENDING",waiting.paymentStatus);
    }
    @Test void adminOrderDetailEnrichesCustomerRestaurantAndGroup(){
        OrderRepository orders=mock(OrderRepository.class);
        var svc=adminSvc(orders);
        Order o=order("SUV9","PREPARING");
        o.flat="Flat 4B"; o.street="OMR"; o.landmark="Near station"; o.city="Chennai";
        o.pinCode="600097"; o.addressLabel="Home"; o.instructions="Less spicy";
        o.couponCode="SUVAI50"; o.itemSubtotal=299; o.couponDiscount=50;
        o.deliveryFee=0; o.gst=15; o.platformFee=5; o.tip=30; o.total=299;
        OrderItem item=new OrderItem(); item.dishId=101L; item.dishName="Chicken Biryani";
        item.unitPrice=299; item.quantity=1; item.lineTotal=299; item.addons="";
        o.items.add(item);
        DeliveryPartner rider=partner(1L,"Karthik",true,true);
        o.assignedPartner=rider; o.assignedAt=Instant.now();
        when(orders.findByOrderCode("SUV9")).thenReturn(Optional.of(o));
        when(authClient.user(7L)).thenReturn(
            new AuthClient.User(7L,"Anush C","anush@example.com","9876543210","CUSTOMER",null,null));
        when(catalogClient.restaurant(3L)).thenReturn(new CatalogClient.Restaurant(
            3L,"Biryani House","Thoraipakkam","Biryani",new java.math.BigDecimal("4.6"),
            1200,"25-35 mins",600,false,true));
        when(groupClient.byOrderCode("SUV9")).thenReturn(new GroupClient.Group(
            "ABC234",7L,"Anush","ORDERED",Instant.now(),2,1,299,0,299,
            new GroupClient.Split(List.of(new GroupClient.MemberSplit(
                7L,"Anush",true,1,299,new java.math.BigDecimal("149.50")))),
            "SUV9",Instant.now()));
        var detail=svc.adminOrderDetail("SUV9");
        assertEquals("SUV9",detail.order().orderCode());
        assertEquals("anush@example.com",detail.customer().email());
        assertEquals("Near station",detail.address().landmark());
        assertEquals("Thoraipakkam",detail.restaurant().area());
        assertEquals("ABC234",detail.group().code());
        assertEquals(1,detail.group().members().size());
        assertEquals(299,detail.codCollectAmount()); // COD still pending
        assertEquals("Karthik",detail.order().deliveryPartner().name());
        // Solo order + enrichment services down: detail still returns.
        when(groupClient.byOrderCode("SUV9")).thenReturn(null);
        when(authClient.user(7L)).thenReturn(null);
        when(catalogClient.restaurant(3L)).thenReturn(null);
        var solo=svc.adminOrderDetail("SUV9");
        assertNull(solo.group()); assertNull(solo.customer().email());
        assertEquals("Biryani House",solo.restaurant().name());
        assertNull(solo.restaurant().area());
    }
    @Test void adminEndpointsRequireAdminRole(){
        OrderService service=mock(OrderService.class);
        when(service.adminStats()).thenReturn(new OrderService.AdminStats(
            0,0,0,0,0,0,0,0,0,0,List.of(),List.of(),List.of(),List.of(),List.of(),List.of()));
        var controller=new OrderController(service);
        assertEquals(403,assertThrows(ApiException.class,
            ()->controller.adminStats("CUSTOMER",null)).httpStatus());
        assertEquals(401,assertThrows(ApiException.class,
            ()->controller.adminStats(null,null)).httpStatus());
        assertNotNull(controller.adminStats("ADMIN",null).data());
        assertThrows(ApiException.class,
            ()->controller.adminDeliveryPartners("DELIVERY",null,null));
        verify(service,never()).listDeliveryPartners(any());
        assertEquals(403,assertThrows(ApiException.class,
            ()->controller.adminOrderDetail("CUSTOMER","SUV9",null)).httpStatus());
        verify(service,never()).adminOrderDetail(any());
    }
    // ---- partner dashboards ----
    private void restaurantAccount(long userId,Long restaurantId){
        when(authClient.requireUser(userId)).thenReturn(new AuthClient.User(
            userId,"Kitchen","kitchen@example.com","9000000000","RESTAURANT",restaurantId,null));
    }
    private void deliveryAccount(long userId,String riderId){
        when(authClient.requireUser(userId)).thenReturn(new AuthClient.User(
            userId,"Rider","rider@example.com","9000000001","DELIVERY",null,riderId));
    }
    @Test void restaurantOrdersAndDetailOwnership(){
        OrderRepository orders=mock(OrderRepository.class);
        var svc=adminSvc(orders);
        restaurantAccount(50L,3L);
        Order placed=order("SUV1","PLACED");
        Order preparing=order("SUV2","PREPARING"); preparing.id=2L;
        preparing.receiverName="Priya";
        Order pending=order("SUV3","PAYMENT_PENDING"); pending.id=3L;
        DeliveryPartner rider=partner(5L,"Karthik",true,true);
        preparing.status="PARTNER_ASSIGNED"; preparing.assignedPartner=rider;
        preparing.assignedAt=Instant.now();
        when(orders.findByRestaurantIdOrderByCreatedAtDesc(3L))
            .thenReturn(List.of(placed,preparing,pending));
        var list=svc.restaurantOrders(50L,null,null);
        assertEquals(List.of("SUV1","SUV2"),
            list.stream().map(OrderService.OrderView::orderCode).toList()); // pending hidden
        assertEquals(1,svc.restaurantOrders(50L,"priya",null).size());
        assertEquals(1,svc.restaurantOrders(50L,null,"partner_assigned").size());
        // list enriches the assigned partner; unassigned stays null (waiting)
        var assignedView=list.stream().filter(v->v.orderCode().equals("SUV2"))
            .findFirst().orElseThrow();
        assertNotNull(assignedView.deliveryPartner());
        assertEquals("Karthik",assignedView.deliveryPartner().name());
        assertEquals("9840011223",assignedView.deliveryPartner().phone());
        assertEquals("Honda Activa",assignedView.deliveryPartner().vehicle());
        assertEquals("Adyar",assignedView.deliveryPartner().area());
        assertTrue(assignedView.deliveryPartner().online());
        assertNotNull(assignedView.assignedAt());
        assertNull(list.stream().filter(v->v.orderCode().equals("SUV1"))
            .findFirst().orElseThrow().deliveryPartner());
        verify(orders,atLeastOnce()).findByRestaurantIdOrderByCreatedAtDesc(3L);
        Order other=order("SUVX","PLACED"); other.restaurantId=9L;
        when(orders.findByOrderCode("SUV1")).thenReturn(Optional.of(placed));
        when(orders.findByOrderCode("SUV2")).thenReturn(Optional.of(preparing));
        // detail carries the same partner card data
        var detailPartner=svc.restaurantOrderDetail(50L,"SUV2").order();
        assertEquals("Karthik",detailPartner.deliveryPartner().name());
        assertEquals(preparing.assignedAt,detailPartner.assignedAt());
        when(orders.findByOrderCode("SUVX")).thenReturn(Optional.of(other));
        assertEquals("SUV1",svc.restaurantOrderDetail(50L,"SUV1").order().orderCode());
        assertEquals(403,assertThrows(ApiException.class,
            ()->svc.restaurantOrderDetail(50L,"SUVX")).httpStatus());
        // unlinked account, unknown account and wrong stored role: all 403
        restaurantAccount(51L,null);
        assertEquals(403,assertThrows(ApiException.class,
            ()->svc.restaurantOrders(51L,null,null)).httpStatus());
        when(authClient.requireUser(52L)).thenReturn(null);
        assertThrows(ApiException.class,()->svc.restaurantOrders(52L,null,null));
        when(authClient.requireUser(53L)).thenReturn(new AuthClient.User(
            53L,"Cust","c@example.com","9000000002","CUSTOMER",3L,null));
        assertThrows(ApiException.class,()->svc.restaurantOrders(53L,null,null));
    }
    @Test void restaurantStatusLegalRejectAndScope(){
        OrderRepository orders=mock(OrderRepository.class);
        PaymentClient pay=mock(PaymentClient.class);
        var svc=svc(orders,mock(CouponRepository.class),mock(CartClient.class),pay,
            mock(WalletClient.class));
        restaurantAccount(50L,3L);
        DeliveryPartner rider=partner(5L,"Karthik",true,true);
        Order placed=order("SUV1","PLACED");
        Order preparing=order("SUV2","PREPARING");
        Order readyAssigned=order("SUV3","PREPARING"); readyAssigned.assignedPartner=rider;
        Order waitingAssigned=order("SUV4","WAITING_PARTNER_ASSIGNMENT");
        waitingAssigned.assignedPartner=rider;
        Order reject=order("SUVR","PLACED"); reject.paymentMethod="UPI";
        reject.paymentStatus="PAID";
        Order other=order("SUVX","PLACED"); other.restaurantId=9L;
        Map<String,Order> byCode=Map.of("SUV1",placed,"SUV2",preparing,"SUV3",readyAssigned,
            "SUV4",waitingAssigned,"SUVR",reject,"SUVX",other);
        when(orders.findByOrderCode(anyString()))
            .thenAnswer(i->Optional.ofNullable(byCode.get(i.getArgument(0))));
        assertEquals("ACCEPTED",svc.restaurantTransition(50L,"SUV1",
            new OrderService.StatusRequest("accepted")).status());
        assertEquals("PREPARING",svc.restaurantTransition(50L,"SUV1",
            new OrderService.StatusRequest("PREPARING")).status());
        assertEquals(409,assertThrows(ApiException.class,()->svc.restaurantTransition(
            50L,"SUV1",new OrderService.StatusRequest("ACCEPTED"))).httpStatus()); // backwards
        assertEquals(403,assertThrows(ApiException.class,()->svc.restaurantTransition(
            50L,"SUV1",new OrderService.StatusRequest("PICKED_UP"))).httpStatus()); // delivery leg
        assertEquals(400,assertThrows(ApiException.class,()->svc.restaurantTransition(
            50L,"SUV1",new OrderService.StatusRequest("BOGUS"))).httpStatus());
        assertEquals(400,assertThrows(ApiException.class,()->svc.restaurantTransition(
            50L,"SUV1",null)).httpStatus());
        // ready: waiting when unassigned, PARTNER_ASSIGNED when assigned
        assertEquals("WAITING_PARTNER_ASSIGNMENT",svc.restaurantTransition(50L,"SUV2",
            new OrderService.StatusRequest("WAITING_PARTNER_ASSIGNMENT")).status());
        assertEquals(409,assertThrows(ApiException.class,()->svc.restaurantTransition(
            50L,"SUV3",new OrderService.StatusRequest("WAITING_PARTNER_ASSIGNMENT"))).httpStatus());
        assertEquals("PARTNER_ASSIGNED",svc.restaurantTransition(50L,"SUV3",
            new OrderService.StatusRequest("PARTNER_ASSIGNED")).status());
        assertEquals("PARTNER_ASSIGNED",svc.restaurantTransition(50L,"SUV4",
            new OrderService.StatusRequest("PARTNER_ASSIGNED")).status());
        // another restaurant's order is forbidden even for a legal move
        assertEquals(403,assertThrows(ApiException.class,()->svc.restaurantTransition(
            50L,"SUVX",new OrderService.StatusRequest("ACCEPTED"))).httpStatus());
        assertEquals("PLACED",other.status);
        // reject = cancel semantics with refund; too late once PREPARING
        var rejected=svc.restaurantTransition(50L,"SUVR",
            new OrderService.StatusRequest("CANCELLED"));
        assertEquals("CANCELLED",rejected.status());
        assertEquals("REFUNDED",rejected.paymentStatus());
        verify(pay).refundByOrder(anyLong(),"SUVR");
        assertThrows(ApiException.class,()->svc.restaurantTransition(50L,"SUV1",
            new OrderService.StatusRequest("CANCELLED")));
    }
    @Test void deliveryProfileResolutionAndSelfService(){
        OrderRepository orders=mock(OrderRepository.class);
        var svc=adminSvc(orders);
        DeliveryPartner rider=partner(5L,"Karthik",false,true);
        rider.linkedUserId=60L;
        deliveryAccount(60L,null);
        when(partners.findFirstByLinkedUserIdOrderByIdAsc(60L))
            .thenReturn(Optional.of(rider));
        assertEquals("Karthik",svc.deliveryProfile(60L).name());
        var updated=svc.updateDeliveryProfile(60L,new OrderService.DeliveryProfileRequest(
            " Karthik Raja ","9840011223","Thoraipakkam","TVS Jupiter"));
        assertEquals("Karthik Raja",updated.name());
        assertEquals("Thoraipakkam",updated.area());
        assertFalse(updated.online()); assertTrue(updated.active());
        assertEquals(4.8,updated.rating()); assertEquals(120,updated.trips());
        assertEquals(60L,updated.linkedUserId());
        assertEquals(400,assertThrows(ApiException.class,()->svc.updateDeliveryProfile(
            60L,new OrderService.DeliveryProfileRequest(" ","9840011223","Adyar",null))).httpStatus());
        assertTrue(svc.setDeliveryOnline(60L,new OrderService.OnlineRequest(true)).online());
        assertTrue(rider.online);
        assertEquals(400,assertThrows(ApiException.class,
            ()->svc.setDeliveryOnline(60L,new OrderService.OnlineRequest(null))).httpStatus());
        rider.active=false;
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.setDeliveryOnline(60L,new OrderService.OnlineRequest(true))).httpStatus());
        rider.active=true;
        // riderId (numeric text) resolves the row and records the link
        DeliveryPartner byRiderId=partner(6L,"Priya",true,true);
        deliveryAccount(61L,"6");
        when(partners.findById(6L)).thenReturn(Optional.of(byRiderId));
        assertEquals("Priya",svc.deliveryProfile(61L).name());
        svc.updateDeliveryProfile(61L,new OrderService.DeliveryProfileRequest(
            "Priya Nair","9840044556","Adyar","TVS Jupiter"));
        assertEquals(61L,byRiderId.linkedUserId);
        // no matching profile auto-creates + links on first load
        // (legacy non-numeric and stale numeric riderIds alike)
        deliveryAccount(62L,"RIDER-9");
        var autoCreated=svc.deliveryProfile(62L);
        assertEquals("Rider",autoCreated.name());
        assertEquals("9000000001",autoCreated.phone());
        assertEquals("Chennai",autoCreated.area());
        assertEquals("Bike",autoCreated.vehicle());
        assertEquals(62L,autoCreated.linkedUserId());
        verify(authClient).linkRider(62L,autoCreated.id(),true);
        deliveryAccount(63L,"99");
        when(partners.findById(99L)).thenReturn(Optional.empty());
        var staleReplaced=svc.deliveryProfile(63L);
        assertEquals(63L,staleReplaced.linkedUserId());
        verify(authClient).linkRider(63L,staleReplaced.id(),true);
        // riderId pointing at a row linked to someone else is 403
        DeliveryPartner someoneElses=partner(7L,"Deepak",true,true);
        someoneElses.linkedUserId=999L;
        deliveryAccount(64L,"7");
        when(partners.findById(7L)).thenReturn(Optional.of(someoneElses));
        assertEquals(403,assertThrows(ApiException.class,
            ()->svc.deliveryProfile(64L)).httpStatus());
        // wrong stored role is 403 even before profile lookup
        when(authClient.requireUser(65L)).thenReturn(new AuthClient.User(
            65L,"Cust","c@example.com","9000000002","CUSTOMER",null,null));
        assertEquals(403,assertThrows(ApiException.class,
            ()->svc.deliveryProfile(65L)).httpStatus());
    }
    @Test void deliveryOrdersPoolDetailAndClaim(){
        OrderRepository orders=mock(OrderRepository.class);
        var svc=adminSvc(orders);
        DeliveryPartner rider=partner(5L,"Karthik",true,true);
        rider.linkedUserId=60L;
        DeliveryPartner otherRider=partner(6L,"Priya",true,true);
        otherRider.linkedUserId=61L;
        deliveryAccount(60L,null); deliveryAccount(61L,null);
        when(partners.findFirstByLinkedUserIdOrderByIdAsc(60L))
            .thenReturn(Optional.of(rider));
        when(partners.findFirstByLinkedUserIdOrderByIdAsc(61L))
            .thenReturn(Optional.of(otherRider));
        Order mine=order("SUVM","PARTNER_ASSIGNED"); mine.id=11L;
        mine.assignedPartner=rider; mine.assignedAt=Instant.now();
        Order mineDelivered=order("SUVD","DELIVERED"); mineDelivered.id=12L;
        mineDelivered.assignedPartner=rider;
        Order pool=order("SUVP","WAITING_PARTNER_ASSIGNMENT"); pool.id=13L;
        Order poolTaken=order("SUVT","WAITING_PARTNER_ASSIGNMENT"); poolTaken.id=14L;
        poolTaken.assignedPartner=otherRider;
        Order preparing=order("SUVK","PREPARING"); preparing.id=15L;
        when(orders.findByAssignedPartnerIdOrderByCreatedAtDesc(5L))
            .thenReturn(List.of(mine,mineDelivered));
        when(orders.findByStatusIn(List.of("WAITING_PARTNER_ASSIGNMENT")))
            .thenReturn(List.of(pool,poolTaken));
        var visible=svc.deliveryOrders(60L).stream()
            .map(OrderService.OrderView::orderCode).toList();
        assertTrue(visible.containsAll(List.of("SUVM","SUVD","SUVP")));
        assertFalse(visible.contains("SUVT")); // claimed by someone else
        Map<String,Order> byCode=new HashMap<>(Map.of("SUVM",mine,"SUVP",pool,
            "SUVT",poolTaken,"SUVK",preparing));
        when(orders.findByOrderCode(anyString()))
            .thenAnswer(i->Optional.ofNullable(byCode.get(i.getArgument(0))));
        when(orders.findByOrderCodeForUpdate(anyString()))
            .thenAnswer(i->Optional.ofNullable(byCode.get(i.getArgument(0))));
        assertEquals("SUVP",svc.deliveryOrderDetail(60L,"SUVP").order().orderCode());
        assertEquals(403,assertThrows(ApiException.class,
            ()->svc.deliveryOrderDetail(60L,"SUVT")).httpStatus());
        assertEquals(403,assertThrows(ApiException.class,
            ()->svc.deliveryOrderDetail(60L,"SUVK")).httpStatus());
        // claim the pool order; the second rider then loses with 409
        var claimed=svc.deliveryAccept(60L,"SUVP");
        assertEquals("PARTNER_ASSIGNED",claimed.status());
        assertEquals(5L,claimed.deliveryPartner().id());
        assertNotNull(claimed.assignedAt());
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.deliveryAccept(61L,"SUVP")).httpStatus());
        // offline / inactive riders cannot claim; order stays in the pool
        Order pool2=order("SUVQ","WAITING_PARTNER_ASSIGNMENT"); pool2.id=16L;
        byCode.put("SUVQ",pool2);
        rider.online=false;
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.deliveryAccept(60L,"SUVQ")).httpStatus());
        rider.online=true; rider.active=false;
        assertThrows(ApiException.class,()->svc.deliveryAccept(60L,"SUVQ"));
        rider.active=true;
        assertNull(pool2.assignedPartner);
        assertEquals("WAITING_PARTNER_ASSIGNMENT",pool2.status);
        // not waiting yet: cannot claim a PREPARING order
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.deliveryAccept(60L,"SUVK")).httpStatus());
        // accepting an assigned order: WAITING moves on, in-progress is idempotent
        Order waitingMine=order("SUVW","WAITING_PARTNER_ASSIGNMENT"); waitingMine.id=17L;
        waitingMine.assignedPartner=rider;
        byCode.put("SUVW",waitingMine);
        assertEquals("PARTNER_ASSIGNED",svc.deliveryAccept(60L,"SUVW").status());
        assertEquals("PARTNER_ASSIGNED",svc.deliveryAccept(60L,"SUVM").status());
        // another rider accepting my assigned order loses with 409
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.deliveryAccept(61L,"SUVM")).httpStatus());
    }
    @Test void deliveryStatusAndOtpDeliver(){
        OrderRepository orders=mock(OrderRepository.class);
        var svc=adminSvc(orders);
        DeliveryPartner rider=partner(5L,"Karthik",true,true);
        rider.linkedUserId=60L;
        DeliveryPartner otherRider=partner(6L,"Priya",true,true);
        deliveryAccount(60L,null);
        when(partners.findFirstByLinkedUserIdOrderByIdAsc(60L))
            .thenReturn(Optional.of(rider));
        Order nearby=order("SUVN","NEARBY"); nearby.assignedPartner=rider;
        Order onTheWay=order("SUVW","ON_THE_WAY"); onTheWay.id=2L;
        onTheWay.assignedPartner=rider;
        Order trackingDown=order("SUVT","NEARBY"); trackingDown.id=3L;
        trackingDown.assignedPartner=rider;
        Order others=order("SUVX","NEARBY"); others.id=4L;
        others.assignedPartner=otherRider;
        Order assigned=order("SUVA","PARTNER_ASSIGNED"); assigned.id=5L;
        assigned.assignedPartner=rider;
        Map<String,Order> byCode=Map.of("SUVN",nearby,"SUVW",onTheWay,"SUVT",trackingDown,
            "SUVX",others,"SUVA",assigned);
        when(orders.findByOrderCode(anyString()))
            .thenAnswer(i->Optional.ofNullable(byCode.get(i.getArgument(0))));
        when(trackingClient.deliveryOtp("SUVN",7L)).thenReturn("4321");
        when(trackingClient.deliveryOtp("SUVT",7L)).thenThrow(new ApiException(
            com.suvai.common.error.ErrorCode.SERVICE_UNAVAILABLE,"tracking down"));
        // delivery leg only; DELIVERED needs the OTP endpoint
        assertEquals(403,assertThrows(ApiException.class,()->svc.deliveryTransition(
            60L,"SUVN",new OrderService.StatusRequest("DELIVERED"))).httpStatus());
        assertEquals(403,assertThrows(ApiException.class,()->svc.deliveryTransition(
            60L,"SUVA",new OrderService.StatusRequest("ACCEPTED"))).httpStatus());
        assertEquals(400,assertThrows(ApiException.class,()->svc.deliveryTransition(
            60L,"SUVA",new OrderService.StatusRequest("BOGUS"))).httpStatus());
        assertEquals(403,assertThrows(ApiException.class,()->svc.deliveryTransition(
            60L,"SUVX",new OrderService.StatusRequest("PICKED_UP"))).httpStatus());
        assertEquals("PICKED_UP",svc.deliveryTransition(60L,"SUVA",
            new OrderService.StatusRequest("PICKED_UP")).status());
        assertEquals(409,assertThrows(ApiException.class,()->svc.deliveryTransition(
            60L,"SUVA",new OrderService.StatusRequest("NEARBY"))).httpStatus()); // no skipping
        assertEquals("ON_THE_WAY",svc.deliveryTransition(60L,"SUVA",
            new OrderService.StatusRequest("ON_THE_WAY")).status());
        assertEquals("NEARBY",svc.deliveryTransition(60L,"SUVA",
            new OrderService.StatusRequest("NEARBY")).status());
        // OTP guards: malformed 400, wrong 422, not mine 403, too early 409
        assertEquals(400,assertThrows(ApiException.class,()->svc.deliveryDeliver(
            60L,"SUVN",new OrderService.DeliverRequest("12"))).httpStatus());
        assertEquals(400,assertThrows(ApiException.class,
            ()->svc.deliveryDeliver(60L,"SUVN",null)).httpStatus());
        assertEquals(422,assertThrows(ApiException.class,()->svc.deliveryDeliver(
            60L,"SUVN",new OrderService.DeliverRequest("0000"))).httpStatus());
        assertEquals("NEARBY",nearby.status);
        assertEquals("COD_PENDING",nearby.paymentStatus);
        assertEquals(403,assertThrows(ApiException.class,()->svc.deliveryDeliver(
            60L,"SUVX",new OrderService.DeliverRequest("4321"))).httpStatus());
        assertEquals(409,assertThrows(ApiException.class,()->svc.deliveryDeliver(
            60L,"SUVW",new OrderService.DeliverRequest("4321"))).httpStatus());
        verify(trackingClient,never()).deliveryOtp(eq("SUVW"),anyLong());
        // tracking unavailable: 503, never delivered unverified
        assertEquals(503,assertThrows(ApiException.class,()->svc.deliveryDeliver(
            60L,"SUVT",new OrderService.DeliverRequest("4321"))).httpStatus());
        assertEquals("NEARBY",trackingDown.status);
        // correct OTP from NEARBY: delivered, COD collected, trip counted
        var delivered=svc.deliveryDeliver(60L,"SUVN",
            new OrderService.DeliverRequest("4321"));
        assertEquals("DELIVERED",delivered.status());
        assertEquals("COD_COLLECTED",delivered.paymentStatus());
        assertEquals(121,rider.trips);
        verify(profile).orderDelivered(7L,"SUVN",300);
    }
    @Test void partnerEndpointsRequirePartnerRole(){
        OrderService service=mock(OrderService.class);
        var controller=new OrderController(service);
        assertEquals(401,assertThrows(ApiException.class,
            ()->controller.restaurantOrders(null,"RESTAURANT",null,null,null)).httpStatus());
        assertEquals(401,assertThrows(ApiException.class,
            ()->controller.restaurantOrders("50",null,null,null,null)).httpStatus());
        assertEquals(403,assertThrows(ApiException.class,
            ()->controller.restaurantOrders("50","CUSTOMER",null,null,null)).httpStatus());
        assertEquals(403,assertThrows(ApiException.class,
            ()->controller.restaurantOrders("50","DELIVERY",null,null,null)).httpStatus());
        assertEquals(403,assertThrows(ApiException.class,
            ()->controller.deliveryProfile("60","RESTAURANT",null)).httpStatus());
        assertEquals(403,assertThrows(ApiException.class,()->controller.deliveryDeliver(
            "60","ADMIN","SUV1",new OrderService.DeliverRequest("4321"),null)).httpStatus());
        verify(service,never()).restaurantOrders(anyLong(),any(),any());
        verify(service,never()).deliveryProfile(anyLong());
        verify(service,never()).deliveryDeliver(anyLong(),any(),any());
        when(service.restaurantOrders(50L,null,null)).thenReturn(List.of());
        assertNotNull(controller.restaurantOrders("50","RESTAURANT",null,null,null).data());
        when(service.deliveryProfile(60L)).thenReturn(new OrderService.DeliveryPartnerView(
            5L,"Karthik","9840011223","Adyar",null,true,true,60L,4.8,120,0,
            Instant.now(),Instant.now()));
        assertEquals("Karthik",
            controller.deliveryProfile("60","DELIVERY",null).data().name());
    }

    @Test void ensureDeliveryProfileAutoCreateIdempotentAndSelectedLink(){
        OrderRepository orders=mock(OrderRepository.class);
        var svc=adminSvc(orders);
        var created=svc.ensureDeliveryProfile(new OrderService.EnsureDeliveryProfileRequest(
            70L,"New Rider",null,null,null,null));
        assertTrue(created.created());
        assertEquals("New Rider",created.name());
        assertEquals("Not provided",created.phone());
        assertEquals("Chennai",created.area());
        assertEquals("Bike",created.vehicle());
        // Idempotent: existing linked profile returns as-is.
        DeliveryPartner existing=partner(8L,"Existing",false,true);
        existing.linkedUserId=71L;
        when(partners.findFirstByLinkedUserIdOrderByIdAsc(71L))
            .thenReturn(Optional.of(existing));
        var again=svc.ensureDeliveryProfile(new OrderService.EnsureDeliveryProfileRequest(
            71L,"Other Name","9000000009","Adyar",null,null));
        assertFalse(again.created()); assertEquals(8L,again.id());
        // Selected profile links; someone else's profile conflicts.
        DeliveryPartner selected=partner(9L,"Selected",true,true);
        when(partners.findById(9L)).thenReturn(Optional.of(selected));
        var linked=svc.ensureDeliveryProfile(new OrderService.EnsureDeliveryProfileRequest(
            72L,"Sel Rider",null,null,null,"9"));
        assertFalse(linked.created()); assertEquals(72L,selected.linkedUserId);
        DeliveryPartner taken=partner(10L,"Taken",true,true); taken.linkedUserId=999L;
        when(partners.findById(10L)).thenReturn(Optional.of(taken));
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.ensureDeliveryProfile(new OrderService.EnsureDeliveryProfileRequest(
                73L,"Late Rider",null,null,null,"10"))).httpStatus());
        // Internal endpoint requires the service key.
        var controller=new OrderController(svc);
        var req=new OrderService.EnsureDeliveryProfileRequest(74L,"Key Rider",null,null,null,null);
        assertEquals(401,assertThrows(ApiException.class,
            ()->controller.ensureDeliveryProfile(null,req,null)).httpStatus());
        assertEquals(401,assertThrows(ApiException.class,
            ()->controller.ensureDeliveryProfile("wrong",req,null)).httpStatus());
        assertNotNull(controller.ensureDeliveryProfile("test-internal-key",req,null).data());
    }
}
