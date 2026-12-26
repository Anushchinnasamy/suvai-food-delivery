package com.suvai.cart;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import org.springframework.web.bind.annotation.*;
/** Group orders under the cart API. Auth: gateway-injected X-User-Id, same as CartController. */
@RestController @RequestMapping("/api/v1/cart/groups")
public class GroupOrderController {
    private final GroupOrderService service;
    public GroupOrderController(GroupOrderService s){this.service=s;}
    private static Long user(String h){ if(h==null||h.isBlank()) throw ApiException.unauthorized("Login required");
        try{return Long.parseLong(h);}catch(NumberFormatException e){throw ApiException.unauthorized("Invalid user");} }
    private static String cid(String c){return CorrelationIds.sanitizeOrGenerate(c);}

    @PostMapping public ApiResponse<GroupOrderService.GroupView> create(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestBody GroupOrderService.CreateGroupRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.create(user(u),req),cid(c)); }
    @PostMapping("/join") public ApiResponse<GroupOrderService.GroupView> join(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestBody GroupOrderService.JoinGroupRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.join(user(u),req),cid(c)); }
    /** Service-to-service read for order-service admin order detail. */
    @GetMapping("/internal/by-order/{orderCode}")
    public ApiResponse<GroupOrderService.GroupView> internalByOrder(
        @PathVariable String orderCode,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.internalByOrderCode(orderCode),cid(c)); }
    @GetMapping("/{code}") public ApiResponse<GroupOrderService.GroupView> get(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.get(user(u),code),cid(c)); }
    @PostMapping("/{code}/items") public ApiResponse<GroupOrderService.GroupView> addItem(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @PathVariable String code,@RequestBody GroupOrderService.AddGroupItemRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.addItem(user(u),code,req),cid(c)); }
    @DeleteMapping("/{code}/items/{itemId}") public ApiResponse<GroupOrderService.GroupView> removeItem(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @PathVariable String code,@PathVariable Long itemId,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.removeItem(user(u),code,itemId),cid(c)); }
    @PostMapping("/{code}/lock") public ApiResponse<GroupOrderService.GroupView> lock(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.lock(user(u),code),cid(c)); }
    @PostMapping("/{code}/unlock") public ApiResponse<GroupOrderService.GroupView> unlock(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.unlock(user(u),code),cid(c)); }
    /** Host: lock + transfer group items into host cart, then normal checkout. */
    @PostMapping("/{code}/checkout") public ApiResponse<GroupOrderService.GroupCheckoutView> checkout(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.checkout(user(u),code),cid(c)); }
    /** Host: after checkout places the order, mark the group ORDERED with its code. */
    @PostMapping("/{code}/ordered") public ApiResponse<GroupOrderService.GroupView> ordered(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @PathVariable String code,@RequestBody GroupOrderService.MarkOrderedRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.markOrdered(user(u),code,req),cid(c)); }
    @GetMapping("/{code}/split") public ApiResponse<GroupOrderService.SplitView> split(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @PathVariable String code,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.split(user(u),code),cid(c)); }
}
