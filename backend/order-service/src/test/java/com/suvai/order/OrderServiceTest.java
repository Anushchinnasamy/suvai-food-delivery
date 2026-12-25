package com.suvai.order;
import com.suvai.common.error.ApiException;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class OrderServiceTest {
    private OrderService svc(OrderRepository orders,CouponRepository coupons,CartClient cart,
                             PaymentClient pay,WalletClient wallet){
        OrderStatusEventRepository ev=mock(OrderStatusEventRepository.class);
        when(ev.findByOrderIdOrderByCreatedAtAsc(any())).thenReturn(List.of());
        return new OrderService(orders,coupons,ev,cart,pay,wallet,mock(NotificationClient.class),mock(ProfileClient.class),false,25);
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
        assertEquals(409,ex.httpStatus());
        var cancelled=svc.cancel(7L,"SUV123");
        assertEquals("CANCELLED",cancelled.status()); assertEquals("REFUNDED",cancelled.paymentStatus());
        verify(pay).refundByOrder("SUV123");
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
}
