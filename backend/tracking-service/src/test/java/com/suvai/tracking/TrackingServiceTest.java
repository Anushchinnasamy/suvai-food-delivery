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
        return svc(new java.util.concurrent.atomic.AtomicReference<>(order));
    }
    private TrackingService svc(
            java.util.concurrent.atomic.AtomicReference<OrderClient.Order> current){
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
        when(orders.order(anyString())).thenAnswer(i->current.get());
        return new TrackingService(records,events,orders);
    }
    private OrderClient.Order order(String status){
        return order(status,null);
    }
    private OrderClient.Order order(String status,OrderClient.DeliveryPartner partner){
        Instant t0=Instant.now().minusSeconds(600);
        List<OrderClient.Event> ev=new ArrayList<>();
        int idx=TrackingService.FLOW.indexOf(status);
        for(int i=0;i<=Math.max(0,idx);i++)
            ev.add(new OrderClient.Event(i==0?null:TrackingService.FLOW.get(i-1),
                TrackingService.FLOW.get(i),"step",t0.plusSeconds(i*120L)));
        return new OrderClient.Order(1L,"SUV123",7L,status,"Biryani House",3L,
            List.of(new OrderClient.Item(101L,"Chicken Biryani",false,299,1,299)),
            "Flat 4B, OMR","Anush",349,"UPI","PAID",0,35,35,null,t0,ev,partner);
    }
    private OrderClient.DeliveryPartner realPartner(String name){
        return new OrderClient.DeliveryPartner(5L,name,"9000011111","Adyar",
            "Honda Activa",true,4.6,321);
    }
    @Test void timelineEtaAndPartnerDerivation(){
        var svc=svc(order("ON_THE_WAY"));
        var v=svc.track(7L,"SUV123");
        assertEquals(9,v.timeline().size());
        assertEquals("done",v.timeline().get(0).state());
        assertEquals("current",v.timeline().get(6).state()); // ON_THE_WAY
        assertEquals("pending",v.timeline().get(8).state());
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
    @Test void waitingForPartnerAssignmentHeadline(){
        var v=svc(order("WAITING_PARTNER_ASSIGNMENT")).track(7L,"SUV123");
        assertEquals("Waiting for partner assignment",v.headline());
        assertEquals("Waiting for partner assignment",v.timeline().get(3).label());
        assertEquals("current",v.timeline().get(3).state());
        assertNull(v.partner());
    }
    @Test void delayedWaitingEtaMovesForward(){
        Instant created=Instant.now().minusSeconds(40*60);
        Instant waitingSince=created.plusSeconds(15*60);
        var ev=List.of(
            new OrderClient.Event(null,"PLACED","step",created),
            new OrderClient.Event("PREPARING","WAITING_PARTNER_ASSIGNMENT","step",waitingSince));
        var delayedOrder=new OrderClient.Order(1L,"SUV123",7L,
            "WAITING_PARTNER_ASSIGNMENT","Biryani House",3L,
            List.of(new OrderClient.Item(101L,"Chicken Biryani",false,299,1,299)),
            "Flat 4B, OMR","Anush",349,"UPI","PAID",0,20,35,null,created,ev,null);
        var v=svc(delayedOrder).track(7L,"SUV123");
        assertEquals(20,v.etaMinutes());
        assertTrue(v.delayed());
        assertTrue(v.delayMinutes()>=24&&v.delayMinutes()<=26);
        assertTrue(v.etaAt().isAfter(v.originalEtaAt()));
        assertNotNull(v.etaUpdatedAt());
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
    @Test void assignedPartnerShownEarlyAndSyncedEveryRead(){
        var current=new java.util.concurrent.atomic.AtomicReference<>(
            order("PREPARING",realPartner("Real Rider")));
        var svc=svc(current);
        var v=svc.track(7L,"SUV123");
        // assigned partner shows even before PARTNER_ASSIGNED
        assertNotNull(v.partner());
        assertEquals("Real Rider",v.partner().name());
        assertEquals("9000011111",v.partner().phone());
        assertEquals("Honda Activa",v.partner().vehicle());
        assertEquals(4.6,v.partner().rating()); assertEquals(321,v.partner().trips());
        // reassign is reflected on the next sync
        current.set(order("PARTNER_ASSIGNED",realPartner("Second Rider")));
        assertEquals("Second Rider",svc.track(7L,"SUV123").partner().name());
        // unassign before pickup clears the partner again
        current.set(order("PREPARING",null));
        assertNull(svc.track(7L,"SUV123").partner());
    }
    @Test void simulatedFallbackOnlyFromPartnerAssigned(){
        var current=new java.util.concurrent.atomic.AtomicReference<>(order("PREPARING"));
        var svc=svc(current);
        assertNull(svc.track(7L,"SUV123").partner());
        current.set(order("PARTNER_ASSIGNED")); // no admin assignment
        var simulated=svc.track(7L,"SUV123").partner();
        assertNotNull(simulated);
        assertTrue(simulated.rating()>=4.7&&simulated.trips()>0);
        // a later real assignment replaces the simulated partner
        current.set(order("PICKED_UP",realPartner("Real Rider")));
        assertEquals("Real Rider",svc.track(7L,"SUV123").partner().name());
    }
}
