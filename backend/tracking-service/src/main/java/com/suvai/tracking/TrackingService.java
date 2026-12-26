package com.suvai.tracking;
import com.suvai.common.error.ApiException;
import com.suvai.common.eta.EtaCalculator;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.security.SecureRandom;
import java.time.*;
import java.util.*;
/**
 * Live tracking. Design choice (simplest reliable locally): the tracking
 * record is created lazily on first read and re-synced from order-service's
 * internal order endpoint on every read/SSE tick, mirroring status and the
 * order_status_events timeline. No Kafka/Redis/WebSocket needed locally;
 * SSE (server -> client only) is enough for status/ETA updates and works
 * through the gateway with a plain Authorization header via fetch streaming.
 * An admin-assigned partner from order-service is mirrored on every sync
 * (shown even before PARTNER_ASSIGNED); with no assigned partner the
 * partner fields clear before PARTNER_ASSIGNED and a deterministic
 * simulated partner is the fallback from PARTNER_ASSIGNED onwards.
 */
@Service
public class TrackingService {
    public static final List<String> FLOW=List.of("PLACED","ACCEPTED","PREPARING","WAITING_PARTNER_ASSIGNMENT","PARTNER_ASSIGNED",
        "PICKED_UP","ON_THE_WAY","NEARBY","DELIVERED");
    public static final List<String> LABELS=List.of("Order placed","Restaurant accepted",
        "Food being prepared","Waiting for partner assignment","Delivery partner assigned","Picked up from restaurant",
        "On the way","Nearby","Delivered");
    private static final double[] DIST_FRACTION={1.0,1.0,0.95,0.9,0.85,0.7,0.45,0.15,0.0};
    private record Partner(String name,double rating,int trips,String vehicle,String phone) {}
    private static final List<Partner> PARTNERS=List.of(
        new Partner("Karthik Raja",4.9,2841,"Honda Activa · TN 14 AB 4521","+91 98400 11223"),
        new Partner("Priya Nair",4.8,1976,"TVS Jupiter · TN 14 CD 7789","+91 98400 44556"),
        new Partner("Mohammed Rizwan",4.9,3520,"Bajaj Pulsar · TN 14 EF 2210","+91 98400 77889"),
        new Partner("Deepak Kumar",4.7,1204,"Honda Dio · TN 14 GH 9034","+91 98400 99001"),
        new Partner("Sneha Reddy",4.8,2310,"TVS Ntorq · TN 14 JK 5567","+91 98400 33445"));
    private static final SecureRandom RANDOM=new SecureRandom();

    public record StepView(String status,String label,String state,Instant at) {} // done|current|pending
    public record PartnerView(String name,double rating,int trips,String vehicle,String phone) {}
    public record TrackingView(String orderCode,String status,String headline,String restaurantName,
        Long restaurantId,String address,String receiverName,List<OrderClient.Item> items,int total,
        String paymentMethod,String paymentStatus,int etaMinutes,int originalEtaMinutes,
        Instant originalEtaAt,Instant etaAt,Instant etaUpdatedAt,boolean delayed,int delayMinutes,
        double distanceKm,double totalDistanceKm,
        double progress,String deliveryOtp,PartnerView partner,List<StepView> timeline,
        boolean cancellable,Integer foodRating,Integer partnerRating,String ratingComment,int tipAdded,
        Instant orderCreatedAt) {}
    public record RatingRequest(Integer foodRating,Integer partnerRating,String comment,Integer tip) {}

    private final TrackingRecordRepository records; private final TrackingEventRepository events;
    private final OrderClient orders;
    public TrackingService(TrackingRecordRepository records,TrackingEventRepository events,OrderClient orders){
        this.records=records;this.events=events;this.orders=orders;
    }
    @Transactional
    public TrackingView track(Long userId,String orderCode){ return sync(userId,orderCode); }
    @Transactional
    public TrackingView init(Long userId,String orderCode){ return sync(userId,orderCode); }
    @Transactional
    public TrackingView cancel(Long userId,String orderCode){
        sync(userId,orderCode); // ownership check first
        orders.cancel(userId,orderCode);
        return sync(userId,orderCode);
    }
    @Transactional
    public TrackingView rate(Long userId,String orderCode,RatingRequest req){
        TrackingView current=sync(userId,orderCode);
        if(!"DELIVERED".equals(current.status()))
            throw ApiException.conflict("You can rate after the order is delivered");
        if(req==null||req.foodRating()==null||req.foodRating()<1||req.foodRating()>5
            ||(req.partnerRating()!=null&&(req.partnerRating()<1||req.partnerRating()>5)))
            throw ApiException.validation("Ratings must be between 1 and 5 stars",
                Map.of("foodRating","1-5"));
        int tip=req.tip()==null?0:req.tip();
        if(tip<0||tip>500) throw ApiException.validation("Tip must be between Rs.0 and Rs.500",
            Map.of("tip",String.valueOf(tip)));
        TrackingRecord r=records.findByOrderCode(orderCode).orElseThrow();
        r.foodRating=req.foodRating(); r.partnerRatingGiven=req.partnerRating();
        r.ratingComment=req.comment(); if(tip>0)r.tipAdded+=tip; // recorded/simulated via payment note
        r.updatedAt=Instant.now(); records.save(r);
        return sync(userId,orderCode);
    }
    @Transactional
    public TrackingView addTip(Long userId,String orderCode,int tip){
        TrackingView current=sync(userId,orderCode);
        if(tip<=0||tip>500) throw ApiException.validation("Tip must be between Rs.1 and Rs.500",
            Map.of("tip",String.valueOf(tip)));
        if(!"DELIVERED".equals(current.status())&&!"NEARBY".equals(current.status())
            &&!"ON_THE_WAY".equals(current.status()))
            throw ApiException.conflict("Tips open once your partner is on the way");
        TrackingRecord r=records.findByOrderCode(orderCode).orElseThrow();
        r.tipAdded+=tip; r.updatedAt=Instant.now(); records.save(r);
        return sync(userId,orderCode);
    }
    /** Fetch order, upsert + mirror the tracking record, build the view. */
    TrackingView sync(Long userId,String orderCode){
        OrderClient.Order o=orders.order(orderCode);
        if(o.userId()!=null&&!o.userId().equals(userId))
            throw ApiException.forbidden("This order belongs to another user");
        TrackingRecord r=records.findByOrderCode(orderCode).orElseGet(()->{
            TrackingRecord n=new TrackingRecord(); n.orderCode=orderCode; n.userId=userId;
            n.deliveryOtp=generateOtp(); n.totalDistanceKm=distanceFor(orderCode);
            n.status=o.status(); return records.save(n); });
        r.userId=userId; r.restaurantId=o.restaurantId(); r.restaurantName=o.restaurantName();
        r.status=o.status(); r.orderCreatedAt=o.createdAt(); r.updatedAt=Instant.now();
        int step=FLOW.indexOf(o.status());
        if(o.deliveryPartner()!=null){
            // Real assigned partner wins on every sync (assign/reassign and
            // partner edits show up immediately, even before PARTNER_ASSIGNED).
            var p=o.deliveryPartner();
            r.partnerName=p.name(); r.partnerRating=p.rating(); r.partnerTrips=p.trips();
            r.partnerVehicle=p.vehicle(); r.partnerPhone=p.phone();
        }else if(step>=0&&step<FLOW.indexOf("PARTNER_ASSIGNED")){
            // Unassigned (or just unassigned) before pickup: no partner yet.
            r.partnerName=null; r.partnerRating=null; r.partnerTrips=null;
            r.partnerVehicle=null; r.partnerPhone=null;
        }else if(step>=FLOW.indexOf("PARTNER_ASSIGNED")&&r.partnerName==null){
            Partner p=partnerFor(orderCode);
            r.partnerName=p.name(); r.partnerRating=p.rating(); r.partnerTrips=p.trips();
            r.partnerVehicle=p.vehicle(); r.partnerPhone=p.phone();
        }
        // CANCELLED with no assigned partner keeps the last shown partner.
        records.save(r);
        syncEvents(orderCode,o.events());
        return view(r,o,events.findByOrderCodeOrderByCreatedAtAsc(orderCode),Instant.now());
    }
    private void syncEvents(String code,List<OrderClient.Event> orderEvents){
        if(orderEvents==null||orderEvents.isEmpty()) return;
        var existing=events.findByOrderCodeOrderByCreatedAtAsc(code);
        boolean same=existing.size()==orderEvents.size()
            &&existing.get(existing.size()-1).status.equals(orderEvents.get(orderEvents.size()-1).toStatus());
        if(same) return;
        events.deleteByOrderCode(code);
        for(var e:orderEvents) events.save(new TrackingEvent(code,e.toStatus(),e.note(),
            e.createdAt()==null?Instant.now():e.createdAt()));
    }
    TrackingView view(TrackingRecord r,OrderClient.Order o,List<TrackingEvent> ev,Instant now){
        Map<String,Instant> atByStatus=new HashMap<>();
        for(TrackingEvent e:ev) atByStatus.putIfAbsent(e.status,e.createdAt);
        int idx=FLOW.indexOf(r.status);
        List<StepView> timeline=new ArrayList<>();
        for(int i=0;i<FLOW.size();i++){
            String state=r.status.equals("CANCELLED")?(i==0?"done":"pending")
                :i<idx?"done":i==idx?(r.status.equals("DELIVERED")?"done":"current"):"pending";
            timeline.add(new StepView(FLOW.get(i),LABELS.get(i),state,atByStatus.get(FLOW.get(i))));
        }
        PartnerView partner=r.partnerName==null?null:new PartnerView(r.partnerName,
            r.partnerRating==null?0:r.partnerRating,r.partnerTrips==null?0:r.partnerTrips,
            r.partnerVehicle,r.partnerPhone);
        var eta=EtaCalculator.estimate(r.status,
            o!=null&&o.originalEtaMinutes()!=null?o.originalEtaMinutes()
                :o!=null?o.etaMinutes():35,
            r.orderCreatedAt,o==null?null:o.scheduledAt(),
            atByStatus.get(r.status),now);
        return new TrackingView(r.orderCode,r.status,headline(r.status),r.restaurantName,r.restaurantId,
            o==null?null:o.address(),o==null?null:o.receiverName(),
            o==null||o.items()==null?List.of():o.items(),o==null?0:o.total(),
            o==null?null:o.paymentMethod(),o==null?null:o.paymentStatus(),
            eta.etaMinutes(),eta.originalEtaMinutes(),eta.originalEtaAt(),eta.etaAt(),
            eta.etaUpdatedAt(),eta.delayed(),eta.delayMinutes(),
            distanceRemaining(r.status,r.totalDistanceKm),r.totalDistanceKm,progress(r.status),
            r.deliveryOtp,partner,timeline,
            r.status.equals("PLACED")||r.status.equals("ACCEPTED"),
            r.foodRating,r.partnerRatingGiven,r.ratingComment,r.tipAdded,r.orderCreatedAt);
    }
    static String headline(String status){
        return switch(status){
            case "PLACED"->"Order placed — waiting for the restaurant";
            case "ACCEPTED"->"Restaurant accepted your order";
            case "PREPARING"->"Your food is being prepared";
            case "WAITING_PARTNER_ASSIGNMENT"->"Waiting for partner assignment";
            case "PARTNER_ASSIGNED"->"Delivery partner assigned";
            case "PICKED_UP"->"Picked up from the restaurant";
            case "ON_THE_WAY"->"Your food is on the way";
            case "NEARBY"->"Your partner is nearby";
            case "DELIVERED"->"Delivered — enjoy your meal!";
            case "CANCELLED"->"Order cancelled";
            default->status;
        };
    }
    /** Dynamic ETA: counts down, then holds at the step floor so the
     *  revised arrival time keeps moving when a step overruns. */
    static int etaMinutes(String status,Instant statusSince,Instant now){
        Instant created=statusSince!=null?statusSince:now;
        return EtaCalculator.estimate(status,35,created,null,statusSince,now).etaMinutes();
    }
    static double distanceRemaining(String status,double totalKm){
        int idx=FLOW.indexOf(status);
        if(idx<0) return 0;
        return Math.round(totalKm*DIST_FRACTION[idx]*10)/10.0;
    }
    static double progress(String status){
        int idx=FLOW.indexOf(status);
        if(idx<0) return 0;
        return Math.round((1-DIST_FRACTION[idx])*100)/100.0;
    }
    static double distanceFor(String orderCode){
        return Math.round((2.4+Math.abs(orderCode.hashCode()%31)/10.0)*10)/10.0; // 2.4–5.4 km
    }
    static Partner partnerFor(String orderCode){
        return PARTNERS.get(Math.abs(orderCode.hashCode())%PARTNERS.size());
    }
    static String generateOtp(){ return String.format("%04d",RANDOM.nextInt(10000)); }
    static boolean validOtp(String otp){ return otp!=null&&otp.matches("[0-9]{4}"); }
}
