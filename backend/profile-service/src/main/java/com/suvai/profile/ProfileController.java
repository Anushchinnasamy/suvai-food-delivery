package com.suvai.profile;
import com.suvai.common.api.ApiResponse;
import com.suvai.common.correlation.CorrelationIds;
import com.suvai.common.error.ApiException;
import org.springframework.web.bind.annotation.*;
import java.util.*;
/**
 * Gateway routes: /api/v1/profile/**, /api/v1/wallet/**, /api/v1/referrals/**
 * (favourites/addresses/settings/help/payment-methods nest under /profile).
 */
@RestController
public class ProfileController {
    private final ProfileService service;
    public ProfileController(ProfileService s){this.service=s;}
    private static Long user(String h){ if(h==null||h.isBlank()) throw ApiException.unauthorized("Login required");
        try{return Long.parseLong(h);}catch(NumberFormatException e){throw ApiException.unauthorized("Invalid user");} }
    private static String cid(String c){return CorrelationIds.sanitizeOrGenerate(c);}
    private static final String U=CorrelationIds.USER_ID_HEADER, C=CorrelationIds.HEADER;

    @GetMapping("/api/v1/profile")
    public ApiResponse<ProfileService.ProfileView> profile(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.profile(user(u)),cid(c)); }
    @PutMapping("/api/v1/profile")
    public ApiResponse<ProfileService.ProfileView> updateProfile(
        @RequestHeader(value=U,required=false) String u,@RequestBody Map<String,String> body,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.updateProfile(user(u),body==null?null:body.get("name"),body==null?null:body.get("email")),cid(c)); }
    // addresses
    @GetMapping("/api/v1/profile/addresses")
    public ApiResponse<List<ProfileService.AddressView>> addresses(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.listAddresses(user(u)),cid(c)); }
    @PostMapping("/api/v1/profile/addresses")
    public ApiResponse<ProfileService.AddressView> createAddress(
        @RequestHeader(value=U,required=false) String u,@RequestBody ProfileService.AddressRequest req,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.createAddress(user(u),req),cid(c)); }
    @PutMapping("/api/v1/profile/addresses/{id}")
    public ApiResponse<ProfileService.AddressView> updateAddress(
        @RequestHeader(value=U,required=false) String u,@PathVariable Long id,
        @RequestBody ProfileService.AddressRequest req,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.updateAddress(user(u),id,req),cid(c)); }
    @PutMapping("/api/v1/profile/addresses/{id}/default")
    public ApiResponse<ProfileService.AddressView> defaultAddress(
        @RequestHeader(value=U,required=false) String u,@PathVariable Long id,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.setDefaultAddress(user(u),id),cid(c)); }
    @DeleteMapping("/api/v1/profile/addresses/{id}")
    public ApiResponse<Map<String,Boolean>> deleteAddress(
        @RequestHeader(value=U,required=false) String u,@PathVariable Long id,
        @RequestHeader(value=C,required=false) String c){
        service.deleteAddress(user(u),id); return ApiResponse.ok(Map.of("deleted",true),cid(c)); }
    // favourites
    @GetMapping("/api/v1/profile/favourites")
    public ApiResponse<List<ProfileService.FavouriteView>> favourites(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.listFavourites(user(u)),cid(c)); }
    @PostMapping("/api/v1/profile/favourites/{restaurantId}")
    public ApiResponse<Map<String,Object>> addFavourite(
        @RequestHeader(value=U,required=false) String u,@PathVariable Long restaurantId,
        @RequestBody(required=false) Map<String,String> body,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.addFavourite(user(u),restaurantId,body==null?null:body.get("name")),cid(c)); }
    @DeleteMapping("/api/v1/profile/favourites/{restaurantId}")
    public ApiResponse<Map<String,Object>> removeFavourite(
        @RequestHeader(value=U,required=false) String u,@PathVariable Long restaurantId,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.removeFavourite(user(u),restaurantId),cid(c)); }
    @PostMapping("/api/v1/profile/favourites/{restaurantId}/toggle")
    public ApiResponse<Map<String,Object>> toggleFavourite(
        @RequestHeader(value=U,required=false) String u,@PathVariable Long restaurantId,
        @RequestBody(required=false) Map<String,String> body,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.toggleFavourite(user(u),restaurantId,body==null?null:body.get("name")),cid(c)); }
    // wallet
    @GetMapping("/api/v1/wallet")
    public ApiResponse<ProfileService.WalletView> wallet(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.wallet(user(u)),cid(c)); }
    @GetMapping("/api/v1/wallet/transactions")
    public ApiResponse<List<ProfileService.WalletTxView>> walletTx(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.transactions(user(u)),cid(c)); }
    @PostMapping("/api/v1/wallet/topup")
    public ApiResponse<ProfileService.WalletView> topup(
        @RequestHeader(value=U,required=false) String u,@RequestBody ProfileService.MoneyRequest req,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.topup(user(u),req),cid(c)); }
    @PostMapping("/api/v1/wallet/internal/debit")
    public ApiResponse<ProfileService.WalletTxView> debit(
        @RequestHeader(value=U,required=false) String u,@RequestBody ProfileService.MoneyRequest req,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.debit(user(u),req),cid(c)); }
    @PostMapping("/api/v1/wallet/internal/credit")
    public ApiResponse<ProfileService.WalletTxView> credit(
        @RequestHeader(value=U,required=false) String u,@RequestBody ProfileService.MoneyRequest req,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.credit(user(u),req),cid(c)); }
    // coupons / referrals / loyalty
    @GetMapping("/api/v1/profile/coupons")
    public ApiResponse<List<ProfileService.CouponView>> coupons(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        user(u); return ApiResponse.ok(service.coupons(),cid(c)); }
    @GetMapping("/api/v1/referrals")
    public ApiResponse<ProfileService.ReferralView> referrals(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.referrals(user(u)),cid(c)); }
    @GetMapping("/api/v1/profile/loyalty")
    public ApiResponse<ProfileService.LoyaltyView> loyalty(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.loyalty(user(u)),cid(c)); }
    /** Internal: order-service calls this once an order reaches DELIVERED. */
    @PostMapping("/api/v1/profile/internal/order-delivered")
    public ApiResponse<Map<String,Object>> orderDelivered(
        @RequestBody Map<String,Object> body,@RequestHeader(value=C,required=false) String c){
        Long userId=((Number)body.get("userId")).longValue();
        int total=body.get("orderTotal") instanceof Number n?n.intValue():0;
        return ApiResponse.ok(service.onOrderDelivered(userId,
            String.valueOf(body.getOrDefault("orderCode","")),total),cid(c)); }
    // settings
    @GetMapping("/api/v1/profile/settings")
    public ApiResponse<ProfileService.SettingsView> settings(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.settings(user(u)),cid(c)); }
    @PutMapping("/api/v1/profile/settings")
    public ApiResponse<ProfileService.SettingsView> updateSettings(
        @RequestHeader(value=U,required=false) String u,@RequestBody ProfileService.SettingsRequest req,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.updateSettings(user(u),req),cid(c)); }
    // help
    @GetMapping("/api/v1/profile/help/faqs")
    public ApiResponse<List<Map<String,String>>> faqs(
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.faqs(),cid(c)); }
    @GetMapping("/api/v1/profile/help/requests")
    public ApiResponse<List<ProfileService.HelpView>> helpRequests(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.listHelp(user(u)),cid(c)); }
    @PostMapping("/api/v1/profile/help/requests")
    public ApiResponse<ProfileService.HelpView> createHelp(
        @RequestHeader(value=U,required=false) String u,@RequestBody ProfileService.HelpRequestBody req,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.createHelp(user(u),req),cid(c)); }
    // saved payment methods
    @GetMapping("/api/v1/profile/payment-methods")
    public ApiResponse<List<ProfileService.PaymentMethodView>> paymentMethods(
        @RequestHeader(value=U,required=false) String u,@RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.listPaymentMethods(user(u)),cid(c)); }
    @PostMapping("/api/v1/profile/payment-methods")
    public ApiResponse<ProfileService.PaymentMethodView> addPaymentMethod(
        @RequestHeader(value=U,required=false) String u,@RequestBody ProfileService.PaymentMethodRequest req,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.addPaymentMethod(user(u),req),cid(c)); }
    @PutMapping("/api/v1/profile/payment-methods/{id}/default")
    public ApiResponse<ProfileService.PaymentMethodView> setDefaultPaymentMethod(
        @RequestHeader(value=U,required=false) String u,@PathVariable Long id,
        @RequestHeader(value=C,required=false) String c){
        return ApiResponse.ok(service.setDefaultPaymentMethod(user(u),id),cid(c)); }
    @DeleteMapping("/api/v1/profile/payment-methods/{id}")
    public ApiResponse<Map<String,Boolean>> deletePaymentMethod(
        @RequestHeader(value=U,required=false) String u,@PathVariable Long id,
        @RequestHeader(value=C,required=false) String c){
        service.deletePaymentMethod(user(u),id); return ApiResponse.ok(Map.of("deleted",true),cid(c)); }
}
