package com.suvai.tracking;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import java.util.*;
import java.util.concurrent.*;
@RestController @RequestMapping("/api/v1/tracking")
public class TrackingController {
    private final TrackingService service;
    private final ScheduledExecutorService scheduler=Executors.newScheduledThreadPool(2,r->{
        Thread t=new Thread(r,"tracking-sse"); t.setDaemon(true); return t; });
    public TrackingController(TrackingService s){this.service=s;}
    private static Long user(String h){ if(h==null||h.isBlank()) throw ApiException.unauthorized("Login required");
        try{return Long.parseLong(h);}catch(NumberFormatException e){throw ApiException.unauthorized("Invalid user");} }
    private static String cid(String c){return CorrelationIds.sanitizeOrGenerate(c);}
    private static final String U=CorrelationIds.USER_ID_HEADER, C=CorrelationIds.HEADER;

    @GetMapping("/orders/{code}")
    public ApiResponse<TrackingService.TrackingView> track(
        @RequestHeader(value=U,required=false) String u,@PathVariable String code,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.track(user(u),code),cid(c)); }
    /** Optional explicit init on placement; lazy sync on read covers it too. */
    @PostMapping("/internal/orders/{code}/init")
    public ApiResponse<TrackingService.TrackingView> init(
        @PathVariable String code,@RequestBody Map<String,Object> body,
        @RequestHeader(value=C,required=false) String c){
        Long userId=((Number)body.get("userId")).longValue();
        return ApiResponse.ok(service.init(userId,code),cid(c)); }
    /**
     * SSE live updates (chosen over WebSocket: one-way status/ETA stream,
     * plain HTTP through the gateway, auto-reconnect friendly). Emits the
     * tracking view immediately, then every 5s until DELIVERED/CANCELLED
     * or ~3 minutes; the client reconnects/polls after that.
     */
    @GetMapping(value="/orders/{code}/stream",produces=MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(@RequestHeader(value=U,required=false) String u,@PathVariable String code){
        Long userId=user(u);
        TrackingService.TrackingView first=service.track(userId,code); // auth + ownership up front
        SseEmitter emitter=new SseEmitter(190_000L);
        ScheduledFuture<?>[] task=new ScheduledFuture<?>[1];
        int[] ticks={0};
        Runnable tick=()->{
            try{
                TrackingService.TrackingView v=ticks[0]==0?first:service.track(userId,code);
                ticks[0]++;
                emitter.send(SseEmitter.event().name("tracking").data(v));
                if(v.status().equals("DELIVERED")||v.status().equals("CANCELLED")||ticks[0]>=36){
                    emitter.complete();
                    if(task[0]!=null)task[0].cancel(false);
                }
            }catch(Exception e){
                emitter.completeWithError(e);
                if(task[0]!=null)task[0].cancel(false);
            }
        };
        task[0]=scheduler.scheduleAtFixedRate(tick,0,5,TimeUnit.SECONDS);
        emitter.onCompletion(()->{ if(task[0]!=null)task[0].cancel(false); });
        emitter.onTimeout(()->{ if(task[0]!=null)task[0].cancel(false); });
        return emitter;
    }
    @PostMapping("/orders/{code}/cancel")
    public ApiResponse<TrackingService.TrackingView> cancel(
        @RequestHeader(value=U,required=false) String u,@PathVariable String code,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.cancel(user(u),code),cid(c)); }
    @PostMapping("/orders/{code}/rating")
    public ApiResponse<TrackingService.TrackingView> rate(
        @RequestHeader(value=U,required=false) String u,@PathVariable String code,
        @RequestBody TrackingService.RatingRequest req,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.rate(user(u),code,req),cid(c)); }
    @PostMapping("/orders/{code}/tip")
    public ApiResponse<TrackingService.TrackingView> tip(
        @RequestHeader(value=U,required=false) String u,@PathVariable String code,
        @RequestBody Map<String,Integer> body,
        @RequestHeader(value=C,required=false) String c){
        int tip=body==null||body.get("tip")==null?0:body.get("tip");
        return ApiResponse.ok(service.addTip(user(u),code,tip),cid(c)); }
}
