package com.suvai.payment;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class PaymentServiceTest {
    private PaymentService svc(List<Payment> store){
        PaymentRepository repo=mock(PaymentRepository.class);
        when(repo.findByIdempotencyKey(anyString())).thenAnswer(i->store.stream()
            .filter(p->p.idempotencyKey.equals(i.getArgument(0))).findFirst());
        when(repo.save(any())).thenAnswer(i->{Payment p=i.getArgument(0);
            if(p.id==null){p.id=(long)store.size()+1;store.add(p);} return p;});
        when(repo.findById(anyLong())).thenAnswer(i->store.stream()
            .filter(p->p.id.equals(i.getArgument(0))).findFirst());
        var props=new RazorpayProperties("simulated","","","","https://api.razorpay.com/v1");
        return new PaymentService(repo,mock(WebhookEventRepository.class),props,
            mock(RazorpayClient.class),mock(OrderConfirmClient.class));
    }
    @Test void declineTriggers(){
        var svc=svc(new ArrayList<>());
        var upi=svc.pay(1L,"k1",new PaymentService.PayRequest("ORD1",300,"UPI","fail@okbank",null,null));
        assertEquals("DECLINED",upi.status()); assertNotNull(upi.failureReason());
        var card=svc.pay(1L,"k2",new PaymentService.PayRequest("ORD1",300,"CARD",null,"4111 1111 1111 0002",null));
        assertEquals("DECLINED",card.status());
        var ok=svc.pay(1L,"k3",new PaymentService.PayRequest("ORD1",300,"UPI","anush@okhdfc",null,null));
        assertEquals("SUCCESS",ok.status());
        var cod=svc.pay(1L,"k4",new PaymentService.PayRequest("ORD2",300,"COD",null,null,null));
        assertEquals("COD_PENDING",cod.status());
    }
    @Test void idempotentPayAndRefund(){
        List<Payment> store=new ArrayList<>(); var svc=svc(store);
        var req=new PaymentService.PayRequest("ORD9",500,"UPI","a@okbank",null,null);
        var first=svc.pay(1L,"same-key",req);
        var replay=svc.pay(1L,"same-key",req);
        assertEquals(first.id(),replay.id()); assertEquals(1,store.size());
        var refunded=svc.refund(first.id(),null);
        assertEquals("REFUNDED",refunded.status()); assertEquals(500,refunded.refundedAmount());
        var again=svc.refund(first.id(),null); // idempotent
        assertEquals("REFUNDED",again.status()); assertEquals(500,again.refundedAmount());
    }
}
