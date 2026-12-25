package com.suvai.tracking;
import com.suvai.common.error.ApiException;
import org.junit.jupiter.api.Test;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class TrackingServiceTest {
    private final Map<String,TrackingRecord> recordStore=new HashMap<>();
    private final List<TrackingEvent> eventStore=new ArrayList<>();
    private TrackingService svc(OrderClient.Order order){
        TrackingRecordRepository records=mock(TrackingRecordRepository.class);
        when(records.findByOrderCode(anyString())).thenAnswer(i->Optional.ofNullable(recordStore.get(i.getArgument(0))));
        when(records.save(any())).thenAnswer(i->{TrackingRecord r=i.getArgument(0);
            if(r.id==null)r.id=1L; recordStore.put(r.orderCode,r); return r;});
        TrackingEventRepository events=mock(TrackingEventRepository.class);
        when(events.findByOrderCodeOrderByCreatedAtAsc(anyString())).thenAnswer(i->eventStore.stream()
            .filter(e->e.orderCode.equals(i.getArgument(0))).toList());
        when(events.save(any())).thenAnswer(i->{TrackingEvent e=i.getArgument(0);
            e.id=(long)(eventStore.size()+1); eventStore.add(e); return e;});
        doAnswer(i->{eventStore.removeIf(e->e.orderCode.equals(i.getArgument(0)));return null;})
            .when(events).deleteByOrderCode(anyString());
        OrderClient orders=mock(OrderClient.class);
        when(orders.order(anyString())).thenReturn(order);
        return new TrackingService(records,events,orders);
    }
    private OrderClient.Order order(String status){
        Instant t0=Instant.now().minusSeconds(600);
        List<OrderClient.Event> ev=new ArrayList<>();
        int idx=TrackingService.FLOW.indexOf(status);
        for(int i=0;i<=Math.max(0,idx);i++)
            ev.add(new OrderClient.Event(i==0?null:TrackingService.FLOW.get(i-1),
                TrackingService.FLOW.get(i),"step",t0.plusSeconds(i*120L)));
        return new OrderClient.Order(1L,"SUV123",7L,status,"Biryani House",3L,
            List.of(new OrderClient.Item(101L,"Chicken Biryani",false,299,1,299)),
            "Flat 4B, OMR","Anush",349,"UPI","PAID",0,35,t0,ev);
    }
    @Test void timelineEtaAndPartnerDerivation(){
        var svc=svc(order("ON_THE_WAY"));
        var v=svc.track(7L,"SUV123");
        assertEquals(8,v.timeline().size());
        assertEquals("done",v.timeline().get(0).state());
        assertEquals("current",v.timeline().get(5).state()); // ON_THE_WAY
        assertEquals("pending",v.timeline().get(7).state());
        assertNotNull(v.timeline().get(0).at()); // timestamps mirrored
        assertNotNull(v.partner()); // assigned at/after PARTNER_ASSIGNED
        assertTrue(v.partner().rating()>=4.7&&v.partner().trips()>0);
        assertTrue(v.etaMinutes()>0&&v.etaMinutes()<=10);
        assertTrue(v.distanceKm()<v.totalDistanceKm()&&v.distanceKm()>0);
        assertTrue(v.progress()>0&&v.progress()<1);
        assertFalse(v.cancellable());
        // ETA/distance pure derivation
        Instant now=Instant.now();
        assertEquals(35,TrackingService.etaMinutes("PLACED",now,now));
        assertEquals(0,TrackingService.etaMinutes("DELIVERED",now,now));
        assertTrue(TrackingService.etaMinutes("PREPARING",now.minusSeconds(600),now)<25);
        assertEquals(0.0,TrackingService.distanceRemaining("DELIVERED",4.0));
        assertEquals(1.0,TrackingService.progress("DELIVERED"));
    }
    @Test void otpGeneratedAndStable(){
        var svc=svc(order("PREPARING"));
        var first=svc.track(7L,"SUV123");
        assertTrue(TrackingService.validOtp(first.deliveryOtp()));
        assertEquals(first.deliveryOtp(),svc.track(7L,"SUV123").deliveryOtp()); // same record
        assertNull(first.partner()); // not assigned before PARTNER_ASSIGNED
        assertFalse(first.cancellable()); // PREPARING cannot cancel
        assertThrows(ApiException.class,()->svc.track(99L,"SUV123")); // other user
    }
    @Test void ratingValidation(){
        var svc=svc(order("DELIVERED"));
        assertThrows(ApiException.class,()->svc.rate(7L,"SUV123",
            new TrackingService.RatingRequest(0,5,null,0)));
        assertThrows(ApiException.class,()->svc.rate(7L,"SUV123",
            new TrackingService.RatingRequest(5,6,null,0)));
        assertThrows(ApiException.class,()->svc.rate(7L,"SUV123",
            new TrackingService.RatingRequest(5,5,null,999)));
        var v=svc.rate(7L,"SUV123",new TrackingService.RatingRequest(5,4,"Great",30));
        assertEquals(5,v.foodRating()); assertEquals(4,v.partnerRating()); assertEquals(30,v.tipAdded());
        assertEquals(0,v.etaMinutes());
        var svc2=svc(order("PREPARING"));
        assertThrows(ApiException.class,()->svc2.rate(7L,"SUV123",
            new TrackingService.RatingRequest(5,5,null,0))); // not delivered yet
    }
}
