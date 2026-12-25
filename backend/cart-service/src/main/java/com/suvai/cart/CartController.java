package com.suvai.cart;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import org.springframework.web.bind.annotation.*;
import java.util.Map;
@RestController @RequestMapping("/api/v1/cart")
public class CartController {
    private final CartService service;
    public CartController(CartService s){this.service=s;}
    private static Long user(String h){ if(h==null||h.isBlank()) throw ApiException.unauthorized("Login required");
        try{return Long.parseLong(h);}catch(NumberFormatException e){throw ApiException.unauthorized("Invalid user");} }
    private static String cid(String c){return CorrelationIds.sanitizeOrGenerate(c);}
    @GetMapping public ApiResponse<CartService.CartView> get(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.getCart(user(u)),cid(c)); }
    @PostMapping("/items") public ApiResponse<CartService.CartView> add(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestBody CartService.AddItemRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.addItem(user(u),req),cid(c)); }
    /** Replace-cart variant of add (one-restaurant rule). */
    @PostMapping("/replace") public ApiResponse<CartService.CartView> replace(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestBody CartService.AddItemRequest req,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.addItem(user(u),new CartService.AddItemRequest(
            req.dishId(),req.quantity(),req.addons(),req.spiceLevel(),req.instructions(),true)),cid(c)); }
    @PutMapping("/items/{itemId}") public ApiResponse<CartService.CartView> update(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @PathVariable Long itemId,@RequestBody Map<String,Integer> body,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.updateQuantity(user(u),itemId,body.getOrDefault("quantity",1)),cid(c)); }
    @DeleteMapping("/items/{itemId}") public ApiResponse<CartService.CartView> remove(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,@PathVariable Long itemId,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.removeItem(user(u),itemId),cid(c)); }
    @DeleteMapping public ApiResponse<CartService.CartView> clear(
        @RequestHeader(value=CorrelationIds.USER_ID_HEADER,required=false) String u,
        @RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.clear(user(u)),cid(c)); }
    // Internal service-to-service (order-service); not routed differently by gateway, header carries user.
    @GetMapping("/internal/{userId}") public ApiResponse<CartService.CartView> internalGet(
        @PathVariable Long userId,@RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.getCart(userId),cid(c)); }
    @DeleteMapping("/internal/{userId}") public ApiResponse<CartService.CartView> internalClear(
        @PathVariable Long userId,@RequestHeader(value=CorrelationIds.HEADER,required=false) String c){
        return ApiResponse.ok(service.clear(userId),cid(c)); }
}
