package com.suvai.notification;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import org.springframework.web.bind.annotation.*;
import java.util.*;
@RestController @RequestMapping("/api/v1/notifications")
public class NotificationController {
    private final NotificationService service;
    public NotificationController(NotificationService s){this.service=s;}
    private static Long user(String h){ if(h==null||h.isBlank()) throw ApiException.unauthorized("Login required");
        try{return Long.parseLong(h);}catch(NumberFormatException e){throw ApiException.unauthorized("Invalid user");} }
    private static String cid(String c){return CorrelationIds.sanitizeOrGenerate(c);}
    /** Service-to-service create (order/tracking status changes). */
    @PostMapping("/internal")
    public ApiResponse<NotificationService.NotificationView> create(
        @RequestBody NotificationService.CreateRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.create(req),cid(c)); }
    @GetMapping
    public ApiResponse<List<NotificationService.NotificationView>> list(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.list(user(u)),cid(c)); }
    @GetMapping("/unread-count")
    public ApiResponse<Map<String,Long>> unreadCount(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(Map.of("unread",service.unreadCount(user(u))),cid(c)); }
    @PutMapping("/{id}/read")
    public ApiResponse<NotificationService.NotificationView> markRead(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,@PathVariable Long id,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.markRead(user(u),id),cid(c)); }
    @PutMapping("/read-all")
    public ApiResponse<Map<String,Integer>> markAllRead(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(Map.of("updated",service.markAllRead(user(u))),cid(c)); }
}
