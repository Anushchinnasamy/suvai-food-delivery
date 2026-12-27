package com.suvai.payment;
import com.suvai.common.error.ApiException;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Razorpay test-mode integration: mocked API client, no real keys/network. */
class RazorpayPaymentTest {
    static final String KEY_ID="rzp_test_1234567890";
    static final String KEY_SECRET="test_key_secret";
    static final String WEBHOOK_SECRET="test_webhook_secret";

    static class Fixture {
        List<Payment> store=new ArrayList<>();
        List<WebhookEvent> events=new ArrayList<>();
        RazorpayClient razorpay=mock(RazorpayClient.class);
        OrderConfirmClient confirm=mock(OrderConfirmClient.class);
        PaymentService svc;
        Fixture(RazorpayProperties props){
            PaymentRepository repo=mock(PaymentRepository.class);
            when(repo.findByIdempotencyKey(anyString())).thenAnswer(i->store.stream()
                .filter(p->p.idempotencyKey.equals(i.getArgument(0))).findFirst());
            when(repo.save(any())).thenAnswer(i->{Payment p=i.getArgument(0);
                if(p.id==null){p.id=(long)store.size()+1;store.add(p);} return p;});
            when(repo.findById(anyLong())).thenAnswer(i->store.stream()
                .filter(p->p.id.equals(i.getArgument(0))).findFirst());
            when(repo.findByRazorpayOrderId(anyString())).thenAnswer(i->store.stream()
                .filter(p->i.getArgument(0).equals(p.razorpayOrderId)).findFirst());
            when(repo.findByRazorpayPaymentId(anyString())).thenAnswer(i->store.stream()
                .filter(p->i.getArgument(0).equals(p.razorpayPaymentId)).findFirst());
            WebhookEventRepository ev=mock(WebhookEventRepository.class);
            when(ev.findByEventId(anyString())).thenAnswer(i->events.stream()
                .filter(e->e.eventId.equals(i.getArgument(0))).findFirst());
            when(ev.save(any())).thenAnswer(i->{WebhookEvent e=i.getArgument(0);events.add(e);return e;});
            svc=new PaymentService(repo,ev,props,razorpay,confirm);
        }
    }
    static RazorpayProperties withKeys(String provider){
        return new RazorpayProperties(provider,KEY_ID,KEY_SECRET,WEBHOOK_SECRET,"https://api.razorpay.com/v1");
    }

    @Test void providerSelectionFallback(){
        // No keys -> simulated even if razorpay requested; project runs keyless.
        assertEquals("simulated",new RazorpayProperties("","","","","u").effectiveProvider());
        assertEquals("simulated",new RazorpayProperties("razorpay","","","","u").effectiveProvider());
        // Keys present -> razorpay by default; explicit simulated wins.
        assertEquals("razorpay",withKeys("").effectiveProvider());
        assertEquals("simulated",withKeys("simulated").effectiveProvider());
        assertTrue(withKeys("").testMode());
    }

    @Test void createPendingThenVerifySignature(){
        Fixture f=new Fixture(withKeys(""));
        when(f.razorpay.createOrder(eq(31900),eq("SUV100"),anyMap())).thenReturn("order_rzp1");
        var pending=f.svc.pay(7L,"k1",new PaymentService.PayRequest("SUV100",319,"UPI",null,null,null));
        assertEquals("PENDING",pending.status());
        assertEquals("razorpay",pending.provider());
        assertEquals("order_rzp1",pending.razorpayOrderId());
        assertEquals(KEY_ID,pending.razorpayKeyId());
        assertEquals(31900,pending.amountPaise());
        assertTrue(pending.testMode());
        // Idempotent replay returns the same pending payment (checkout reopen).
        var replay=f.svc.pay(7L,"k1",new PaymentService.PayRequest("SUV100",319,"UPI",null,null,null));
        assertEquals(pending.id(),replay.id()); assertEquals(1,f.store.size());

        String sig=RazorpaySignatures.hmacSha256Hex(KEY_SECRET,"order_rzp1|pay_rzp1");
        // Wrong signature rejected, payment stays pending.
        assertThrows(ApiException.class,()->f.svc.verifyRazorpay(7L,
            new PaymentService.VerifyRequest("order_rzp1","pay_rzp1","deadbeef")));
        assertEquals("PENDING",f.store.get(0).status);
        // Another user cannot verify someone else's payment.
        assertThrows(ApiException.class,()->f.svc.verifyRazorpay(8L,
            new PaymentService.VerifyRequest("order_rzp1","pay_rzp1",sig)));
        // Valid signature confirms payment + order.
        var ok=f.svc.verifyRazorpay(7L,new PaymentService.VerifyRequest("order_rzp1","pay_rzp1",sig));
        assertEquals("SUCCESS",ok.status()); assertEquals("pay_rzp1",ok.razorpayPaymentId());
        verify(f.confirm).paymentConfirmed("SUV100","pay_rzp1");
        // Verify replay is idempotent.
        var again=f.svc.verifyRazorpay(7L,new PaymentService.VerifyRequest("order_rzp1","pay_rzp1",sig));
        assertEquals("SUCCESS",again.status());
    }

    @Test void codAndWalletSkipRazorpay(){
        Fixture f=new Fixture(withKeys(""));
        var cod=f.svc.pay(7L,"c1",new PaymentService.PayRequest("SUV101",200,"COD",null,null,null));
        assertEquals("COD_PENDING",cod.status()); assertEquals("simulated",cod.provider());
        verifyNoInteractions(f.razorpay);
    }

    @Test void webhookCapturedIdempotentAndSignatureChecked(){
        Fixture f=new Fixture(withKeys(""));
        when(f.razorpay.createOrder(anyInt(),eq("SUV102"),anyMap())).thenReturn("order_rzp2");
        f.svc.pay(7L,"k2",new PaymentService.PayRequest("SUV102",250,"CARD",null,null,null));
        String body="{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":"
            +"{\"id\":\"pay_rzp2\",\"order_id\":\"order_rzp2\",\"status\":\"captured\"}}}}";
        String sig=RazorpaySignatures.hmacSha256Hex(WEBHOOK_SECRET,body);
        // Bad signature rejected.
        assertThrows(ApiException.class,()->f.svc.handleWebhook(body,"bad-sig","evt_1"));
        assertEquals("PENDING",f.store.get(0).status);
        var ok=f.svc.handleWebhook(body,sig,"evt_1");
        assertEquals("ok",ok.get("status"));
        assertEquals("SUCCESS",f.store.get(0).status);
        assertEquals("pay_rzp2",f.store.get(0).razorpayPaymentId);
        verify(f.confirm,times(1)).paymentConfirmed("SUV102","pay_rzp2");
        // Replay with same event id: acknowledged, not reapplied.
        var dup=f.svc.handleWebhook(body,sig,"evt_1");
        assertEquals("duplicate",dup.get("status"));
        verify(f.confirm,times(1)).paymentConfirmed("SUV102","pay_rzp2");
    }

    @Test void webhookFailedMarksDeclined(){
        Fixture f=new Fixture(withKeys(""));
        when(f.razorpay.createOrder(anyInt(),eq("SUV103"),anyMap())).thenReturn("order_rzp3");
        f.svc.pay(7L,"k3",new PaymentService.PayRequest("SUV103",250,"UPI",null,null,null));
        String body="{\"event\":\"payment.failed\",\"payload\":{\"payment\":{\"entity\":"
            +"{\"id\":\"pay_rzp3\",\"order_id\":\"order_rzp3\",\"error_description\":\"Insufficient funds\"}}}}";
        String sig=RazorpaySignatures.hmacSha256Hex(WEBHOOK_SECRET,body);
        f.svc.handleWebhook(body,sig,"evt_2");
        assertEquals("DECLINED",f.store.get(0).status);
        assertEquals("Insufficient funds",f.store.get(0).failureReason);
        verify(f.confirm).paymentFailed(eq("SUV103"),anyString());
    }

    @Test void refundGoesThroughRazorpayApi(){
        Fixture f=new Fixture(withKeys(""));
        when(f.razorpay.createOrder(anyInt(),eq("SUV104"),anyMap())).thenReturn("order_rzp4");
        var pending=f.svc.pay(7L,"k4",new PaymentService.PayRequest("SUV104",400,"UPI",null,null,null));
        String sig=RazorpaySignatures.hmacSha256Hex(KEY_SECRET,"order_rzp4|pay_rzp4");
        f.svc.verifyRazorpay(7L,new PaymentService.VerifyRequest("order_rzp4","pay_rzp4",sig));
        when(f.razorpay.refund("pay_rzp4",40000)).thenReturn("rfnd_1");
        var refunded=f.svc.refund(7L,false,pending.id(),null);
        assertEquals("REFUNDED",refunded.status()); assertEquals(400,refunded.refundedAmount());
        assertEquals("rfnd_1",f.store.get(0).razorpayRefundId);
        verify(f.razorpay).refund("pay_rzp4",40000);
        // Refund replay does not call Razorpay again.
        f.svc.refund(7L,false,pending.id(),null);
        verify(f.razorpay,times(1)).refund(anyString(),anyInt());
    }
}
