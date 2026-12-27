package com.suvai.profile;
import com.suvai.common.error.ApiException;
import com.suvai.common.error.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
/**
 * Profile: addresses, favourites, wallet (append-only ledger, balance guard,
 * idempotency keys), coupons view, referrals (Rs.100 after the referred
 * user's first delivered order), settings, help, saved payment methods
 * (masked only) and loyalty points. Identity/referral codes come from
 * auth-service internal APIs, cached on the profile account.
 */
@Service
public class ProfileService {
    public static final int REFERRAL_REWARD=100;
    public record ProfileView(Long userId,String name,String email,String mobile,String referralCode,
                              int walletBalance,int loyaltyPoints) {}
    public record AddressView(Long id,String label,String flat,String street,String landmark,String city,
                              String pinCode,String receiverName,String receiverPhone,boolean isDefault) {}
    public record AddressRequest(String label,String flat,String street,String landmark,String city,
                                 String pinCode,String receiverName,String receiverPhone,Boolean isDefault) {}
    public record FavouriteView(Long restaurantId,String name,String area,String cuisines,BigDecimal rating,
                                String deliveryTime,Integer costForTwo,String offerText,Boolean pureVeg,
                                Boolean openNow,BigDecimal distanceKm,String imageUrl) {}
    public record WalletView(int balance,List<WalletTxView> transactions) {}
    public record WalletTxView(Long id,String type,int amount,int balanceAfter,String reason,
                               String orderId,Instant createdAt) {}
    public record MoneyRequest(Integer amount,String orderId,String reason,String idempotencyKey) {}
    public record CouponView(String code,String description,String discountType,int discountValue,
                             int minOrder,int maxDiscount,String status) {}
    public record ReferralView(String referralCode,int rewardPerReferral,int totalEarned,
                               List<Map<String,Object>> rewards) {}
    public record SettingsView(boolean notificationsEnabled,boolean vegOnly,String language) {}
    public record SettingsRequest(Boolean notificationsEnabled,Boolean vegOnly,String language) {}
    public record HelpView(Long id,String category,String message,String orderId,String status,Instant createdAt) {}
    public record HelpRequestBody(String category,String message,String orderId) {}
    public record PaymentMethodView(Long id,String type,String label,String detailMasked,boolean isDefault) {}
    public record PaymentMethodRequest(String type,String label,String detail,Boolean isDefault) {}
    public record LoyaltyView(int points,List<Map<String,Object>> transactions) {}

    private final ProfileAccountRepository accounts; private final AddressRepository addresses;
    private final FavouriteRepository favourites; private final WalletTransactionRepository walletTx;
    private final ReferralRewardRepository rewards; private final LoyaltyTransactionRepository loyaltyTx;
    private final UserSettingsRepository settings; private final HelpRequestRepository help;
    private final SavedPaymentMethodRepository paymentMethods;
    private final AuthClient auth; private final CatalogClient catalog;
    public ProfileService(ProfileAccountRepository accounts,AddressRepository addresses,
        FavouriteRepository favourites,WalletTransactionRepository walletTx,
        ReferralRewardRepository rewards,LoyaltyTransactionRepository loyaltyTx,
        UserSettingsRepository settings,HelpRequestRepository help,
        SavedPaymentMethodRepository paymentMethods,AuthClient auth,CatalogClient catalog){
        this.accounts=accounts;this.addresses=addresses;this.favourites=favourites;this.walletTx=walletTx;
        this.rewards=rewards;this.loyaltyTx=loyaltyTx;this.settings=settings;this.help=help;
        this.paymentMethods=paymentMethods;this.auth=auth;this.catalog=catalog;
    }
    @Transactional
    public ProfileAccount ensureAccount(Long userId){
        ProfileAccount a=accounts.findById(userId).orElseGet(()->accounts.save(new ProfileAccount(userId)));
        if(a.referralCode==null||a.referredByCode==null){
            var u=auth.user(userId);
            if(u!=null){ if(a.referralCode==null)a.referralCode=u.referralCode();
                if(a.referredByCode==null)a.referredByCode=u.referredBy();
                if(a.displayName==null)a.displayName=u.name(); accounts.save(a); }
            else if(a.referralCode==null){ a.referralCode="SUVAI"+userId; accounts.save(a); }
        }
        return a;
    }
    // ---- profile ----
    @Transactional
    public ProfileView profile(Long userId){
        ProfileAccount a=ensureAccount(userId); var u=auth.user(userId);
        return new ProfileView(userId,
            a.displayName!=null?a.displayName:(u!=null?u.name():"Suvai user"),
            u!=null?u.email():null,u!=null?u.mobile():null,a.referralCode,
            a.walletBalance,a.loyaltyPoints);
    }
    @Transactional
    public ProfileView updateProfile(Long userId,String name,String email){
        if(name==null||name.isBlank()) throw ApiException.validation("Name is required",Map.of("name","required"));
        String trimmedName=name.trim();
        String normalizedEmail=(email==null||email.isBlank())?null:email.trim().toLowerCase(Locale.ROOT);
        if(normalizedEmail!=null&&!normalizedEmail.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$"))
            throw ApiException.validation("Enter a valid email address",Map.of("email","invalid"));
        ProfileAccount a=ensureAccount(userId);
        // Identity (name/email) lives in auth-service — update it there first
        // so a duplicate/invalid email fails before anything is saved here.
        var updated=auth.updateUser(userId,trimmedName,normalizedEmail);
        if(normalizedEmail!=null&&updated==null)
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE,
                "Could not update email right now. Please try again");
        a.displayName=trimmedName; accounts.save(a);
        return profile(userId);
    }
    // ---- addresses ----
    @Transactional
    public List<AddressView> listAddresses(Long userId){
        return addresses.findByUserIdOrderByIsDefaultDescIdAsc(userId).stream().map(this::addressView).toList(); }
    @Transactional
    public AddressView createAddress(Long userId,AddressRequest req){
        validateAddress(req);
        var existing=addresses.findByUserIdOrderByIsDefaultDescIdAsc(userId);
        // Dedupe: same label+flat+street+city+pin (normalized) is the same
        // address — update/return it instead of inserting a duplicate row,
        // so repeated Save clicks (or re-adding a saved address) are safe.
        Address match=null;
        for(Address dup:existing){
            if(sameAddress(dup,req)){
                if(match==null) match=dup;
                else addresses.delete(dup); // collapse duplicates saved earlier
            }
        }
        if(match!=null){
            boolean wasDefault=match.isDefault;
            apply(match,req);
            if(Boolean.TRUE.equals(req.isDefault())||wasDefault){ clearDefaults(userId,match.id); match.isDefault=true; }
            return addressView(addresses.save(match));
        }
        Address a=new Address(); apply(a,req); a.userId=userId;
        a.isDefault=existing.isEmpty()||Boolean.TRUE.equals(req.isDefault());
        if(a.isDefault) clearDefaults(userId,null);
        return addressView(addresses.save(a));
    }
    private boolean sameAddress(Address a,AddressRequest r){
        return norm(a.label).equals(norm(r.label()==null||r.label().isBlank()?"Home":r.label()))
            && norm(a.flat).equals(norm(r.flat()))
            && norm(a.street).equals(norm(r.street()))
            && norm(a.city).equals(norm(r.city()==null||r.city().isBlank()?"Chennai":r.city()))
            && norm(a.pinCode).equals(norm(r.pinCode()));
    }
    private static String norm(String s){
        return s==null?"":s.trim().replaceAll("\\s+"," ").toLowerCase(Locale.ROOT);
    }
    @Transactional
    public AddressView updateAddress(Long userId,Long id,AddressRequest req){
        validateAddress(req); Address a=requireAddress(userId,id); apply(a,req);
        if(Boolean.TRUE.equals(req.isDefault())){ clearDefaults(userId,id); a.isDefault=true; }
        return addressView(addresses.save(a));
    }
    @Transactional
    public AddressView setDefaultAddress(Long userId,Long id){
        Address a=requireAddress(userId,id); clearDefaults(userId,id); a.isDefault=true;
        return addressView(addresses.save(a));
    }
    @Transactional
    public void deleteAddress(Long userId,Long id){
        Address a=requireAddress(userId,id); boolean wasDefault=a.isDefault;
        addresses.delete(a);
        if(wasDefault){ var rest=addresses.findByUserIdOrderByIsDefaultDescIdAsc(userId);
            if(!rest.isEmpty()){ rest.get(0).isDefault=true; addresses.save(rest.get(0)); } }
    }
    private void clearDefaults(Long userId,Long exceptId){
        for(Address x:addresses.findByUserIdOrderByIsDefaultDescIdAsc(userId))
            if(x.isDefault&&!x.id.equals(exceptId)){ x.isDefault=false; addresses.save(x); } }
    private Address requireAddress(Long userId,Long id){
        Address a=addresses.findById(id).orElseThrow(()->ApiException.notFound("Address",id));
        if(!a.userId.equals(userId)) throw ApiException.forbidden("This address belongs to another user");
        return a; }
    private void validateAddress(AddressRequest r){
        Map<String,String> errors=new LinkedHashMap<>();
        if(r==null||r.flat()==null||r.flat().isBlank()) errors.put("flat","Flat / house number is required");
        if(r==null||r.street()==null||r.street().isBlank()) errors.put("street","Street / area is required");
        if(r!=null&&r.pinCode()!=null&&!r.pinCode().isBlank()&&!r.pinCode().trim().matches("\\d{6}"))
            errors.put("pinCode","Valid 6-digit PIN code is required");
        if(r!=null&&r.receiverPhone()!=null&&!r.receiverPhone().isBlank()){
            String d=r.receiverPhone().replaceAll("[^0-9]","");
            if(d.length()>10) d=d.substring(d.length()-10);
            if(!d.matches("[6-9]\\d{9}")) errors.put("receiverPhone","Valid 10-digit phone is required");
        }
        if(!errors.isEmpty())
            throw ApiException.validation("Delivery address is incomplete — please fill all required address fields",errors); }
    private void apply(Address a,AddressRequest r){
        a.label=r.label()==null||r.label().isBlank()?"Home":r.label().trim(); a.flat=r.flat().trim(); a.street=r.street().trim();
        a.landmark=r.landmark(); a.city=r.city()==null||r.city().isBlank()?"Chennai":r.city().trim();
        a.pinCode=r.pinCode()==null?null:r.pinCode().trim(); a.receiverName=r.receiverName(); a.receiverPhone=r.receiverPhone(); }
    AddressView addressView(Address a){ return new AddressView(a.id,a.label,a.flat,a.street,a.landmark,
        a.city,a.pinCode,a.receiverName,a.receiverPhone,a.isDefault); }
    // ---- favourites ----
    @Transactional
    public List<FavouriteView> listFavourites(Long userId){
        return favourites.findByUserIdOrderByCreatedAtDesc(userId).stream().map(f->{
            var r=catalog.restaurant(f.restaurantId);
            if(r==null) return new FavouriteView(f.restaurantId,f.restaurantName,null,null,null,null,null,null,null,null,null,null);
            return new FavouriteView(r.id(),r.name(),r.area(),r.cuisines(),r.rating(),r.deliveryTime(),
                r.costForTwo(),r.offerText(),r.pureVeg(),r.openNow(),r.distanceKm(),r.imageUrl());
        }).toList(); }
    @Transactional
    public Map<String,Object> addFavourite(Long userId,Long restaurantId,String name){
        if(favourites.findByUserIdAndRestaurantId(userId,restaurantId).isEmpty())
            favourites.save(new Favourite(userId,restaurantId,name));
        return Map.of("restaurantId",restaurantId,"favourite",true); }
    @Transactional
    public Map<String,Object> removeFavourite(Long userId,Long restaurantId){
        favourites.deleteByUserIdAndRestaurantId(userId,restaurantId);
        return Map.of("restaurantId",restaurantId,"favourite",false); }
    @Transactional
    public Map<String,Object> toggleFavourite(Long userId,Long restaurantId,String name){
        return favourites.findByUserIdAndRestaurantId(userId,restaurantId).isPresent()
            ? removeFavourite(userId,restaurantId) : addFavourite(userId,restaurantId,name); }
    // ---- wallet ----
    @Transactional
    public WalletView wallet(Long userId){
        ProfileAccount a=ensureAccount(userId);
        return new WalletView(a.walletBalance,transactions(userId)); }
    @Transactional(readOnly=true)
    public List<WalletTxView> transactions(Long userId){
        return walletTx.findByUserIdOrderByCreatedAtDescIdDesc(userId).stream().map(this::txView).toList(); }
    @Transactional
    public WalletView topup(Long userId,MoneyRequest req){
        int amount=requireAmount(req);
        if(amount<10||amount>10000)
            throw ApiException.validation("Add between Rs.10 and Rs.10,000",Map.of("amount",String.valueOf(amount)));
        applyWallet(userId,amount,"Wallet top-up (simulated)",null,
            "topup-"+userId+"-"+(req.idempotencyKey()!=null?req.idempotencyKey():UUID.randomUUID()));
        return wallet(userId); }
    /** Internal debit from order-service. Idempotent per order; balance-guarded. */
    @Transactional
    public WalletTxView debit(Long userId,MoneyRequest req){
        int amount=requireAmount(req);
        String key=req.idempotencyKey()!=null?req.idempotencyKey()
            :"order-debit-"+(req.orderId()==null?UUID.randomUUID():req.orderId());
        return txView(applyWallet(userId,-amount,
            req.reason()==null?"Order payment":req.reason(),req.orderId(),key)); }
    /** Internal credit (refund / referral / reward). Idempotent by key. */
    @Transactional
    public WalletTxView credit(Long userId,MoneyRequest req){
        int amount=requireAmount(req);
        String key=req.idempotencyKey()!=null?req.idempotencyKey()
            :"credit-"+(req.orderId()==null?UUID.randomUUID():req.orderId());
        return txView(applyWallet(userId,amount,
            req.reason()==null?"Wallet credit":req.reason(),req.orderId(),key)); }
    WalletTransaction applyWallet(Long userId,int signedAmount,String reason,String orderId,String idemKey){
        if(idemKey!=null){ var existing=walletTx.findByIdempotencyKey(idemKey);
            if(existing.isPresent()){
                if(!existing.get().userId.equals(userId))
                    throw ApiException.conflict("Idempotency-Key already used");
                return existing.get();
            } } // replay: no double movement
        ProfileAccount a=ensureAccount(userId);
        int next=a.walletBalance+signedAmount;
        if(next<0) throw new ApiException(ErrorCode.UNPROCESSABLE,
            "Insufficient Suvai wallet balance (Rs."+a.walletBalance+" available). Add money or choose another payment method.");
        a.walletBalance=next; accounts.save(a);
        WalletTransaction t=new WalletTransaction(); t.userId=userId;
        t.type=signedAmount>=0?"CREDIT":"DEBIT"; t.amount=signedAmount; t.balanceAfter=next;
        t.reason=reason; t.orderId=orderId; t.idempotencyKey=idemKey;
        return walletTx.save(t);
    }
    private int requireAmount(MoneyRequest req){
        if(req==null||req.amount()==null||req.amount()<=0)
            throw ApiException.validation("A positive amount is required",Map.of("amount","positive"));
        return req.amount(); }
    WalletTxView txView(WalletTransaction t){ return new WalletTxView(t.id,t.type,t.amount,
        t.balanceAfter,t.reason,t.orderId,t.createdAt); }
    // ---- coupons (static view consistent with order-service seeds) ----
    public List<CouponView> coupons(){
        return List.of(
            new CouponView("SUVAI50","50% OFF up to Rs.100 on orders above Rs.199","PERCENT",50,199,100,"AVAILABLE"),
            new CouponView("FIRST100","Flat Rs.100 OFF on orders above Rs.399","FLAT",100,399,100,"AVAILABLE"),
            new CouponView("FREEDEL","Free delivery on orders above Rs.149","FREE_DELIVERY",0,149,29,"AVAILABLE"),
            new CouponView("WELCOME20","20% OFF up to Rs.60, no minimum order","PERCENT",20,0,60,"AVAILABLE"));
    }
    // ---- referrals + loyalty (called by order-service on DELIVERED) ----
    @Transactional
    public ReferralView referrals(Long userId){
        ProfileAccount a=ensureAccount(userId);
        var list=rewards.findByReferrerUserIdOrderByCreatedAtDesc(userId);
        return new ReferralView(a.referralCode,REFERRAL_REWARD,
            list.stream().mapToInt(r->r.amount).sum(),
            list.stream().map(r->Map.<String,Object>of("referredUserId",r.referredUserId,
                "amount",r.amount,"orderId",r.orderId==null?"":r.orderId,
                "status","CREDITED","createdAt",r.createdAt.toString())).toList()); }
    /**
     * Order delivered hook: earn loyalty points (1 per Rs.10) once per order,
     * and credit the referrer Rs.100 once, after this user's first delivery.
     */
    @Transactional
    public Map<String,Object> onOrderDelivered(Long userId,String orderCode,int orderTotal){
        ProfileAccount a=ensureAccount(userId);
        int points=0;
        if(orderCode!=null&&!loyaltyTx.existsByOrderId(orderCode)){
            points=Math.max(1,orderTotal/10);
            LoyaltyTransaction lt=new LoyaltyTransaction(); lt.userId=userId; lt.points=points;
            lt.reason="Order delivered "+orderCode; lt.orderId=orderCode; loyaltyTx.save(lt);
            a.loyaltyPoints+=points; accounts.save(a);
        }
        boolean referralCredited=false;
        if(a.referredByCode!=null&&!a.referredByCode.isBlank()
                &&!rewards.existsByReferredUserId(userId)){
            Long referrerId=null;
            var byCode=accounts.findByReferralCode(a.referredByCode);
            if(byCode.isPresent()) referrerId=byCode.get().userId;
            else { var u=auth.byReferralCode(a.referredByCode); if(u!=null) referrerId=u.id(); }
            if(referrerId!=null&&!referrerId.equals(userId)){
                ensureAccount(referrerId);
                applyWallet(referrerId,REFERRAL_REWARD,"Referral reward: friend's first delivered order",
                    orderCode,"referral-"+userId);
                ReferralReward r=new ReferralReward(); r.referrerUserId=referrerId;
                r.referredUserId=userId; r.amount=REFERRAL_REWARD; r.orderId=orderCode; rewards.save(r);
                referralCredited=true;
            }
        }
        return Map.of("loyaltyPointsEarned",points,"loyaltyBalance",a.loyaltyPoints,
            "referralCredited",referralCredited);
    }
    @Transactional
    public LoyaltyView loyalty(Long userId){
        ProfileAccount a=ensureAccount(userId);
        return new LoyaltyView(a.loyaltyPoints,
            loyaltyTx.findByUserIdOrderByCreatedAtDesc(userId).stream()
                .map(t->Map.<String,Object>of("points",t.points,"reason",t.reason,
                    "orderId",t.orderId==null?"":t.orderId,"createdAt",t.createdAt.toString())).toList()); }
    // ---- settings ----
    @Transactional
    public SettingsView settings(Long userId){
        UserSettings s=settings.findById(userId).orElseGet(()->settings.save(new UserSettings(userId)));
        return new SettingsView(s.notificationsEnabled,s.vegOnly,s.language); }
    @Transactional
    public SettingsView updateSettings(Long userId,SettingsRequest req){
        UserSettings s=settings.findById(userId).orElseGet(()->settings.save(new UserSettings(userId)));
        if(req.notificationsEnabled()!=null)s.notificationsEnabled=req.notificationsEnabled();
        if(req.vegOnly()!=null)s.vegOnly=req.vegOnly();
        if(req.language()!=null&&!req.language().isBlank())s.language=req.language();
        settings.save(s); return settings(userId); }
    // ---- help ----
    public List<Map<String,String>> faqs(){
        return List.of(
            Map.of("question","How do I track my order?","answer","Open Orders, tap Track on your active order to see live status, ETA and your delivery partner."),
            Map.of("question","How do refunds work?","answer","Prepaid cancelled orders are refunded to the original payment method; wallet payments return to your Suvai wallet instantly."),
            Map.of("question","How does refer and earn work?","answer","Share your referral code. When your friend's first order is delivered, Rs.100 is credited to your wallet."),
            Map.of("question","How do loyalty points work?","answer","You earn 1 point for every Rs.10 on delivered orders."),
            Map.of("question","Can I cancel my order?","answer","Yes, while it is still before preparation. Open tracking and tap Cancel order."));
    }
    @Transactional
    public HelpView createHelp(Long userId,HelpRequestBody req){
        if(req==null||req.message()==null||req.message().isBlank())
            throw ApiException.validation("Please describe your issue",Map.of("message","required"));
        HelpRequest h=new HelpRequest(); h.userId=userId;
        h.category=req.category()==null||req.category().isBlank()?"General":req.category();
        h.message=req.message().trim(); h.orderId=req.orderId();
        return helpView(help.save(h)); }
    @Transactional(readOnly=true)
    public List<HelpView> listHelp(Long userId){
        return help.findByUserIdOrderByCreatedAtDesc(userId).stream().map(this::helpView).toList(); }
    HelpView helpView(HelpRequest h){ return new HelpView(h.id,h.category,h.message,h.orderId,h.status,h.createdAt); }
    // ---- saved payment methods (masked only) ----
    @Transactional(readOnly=true)
    public List<PaymentMethodView> listPaymentMethods(Long userId){
        return paymentMethods.findByUserIdOrderByIsDefaultDescCreatedAtDesc(userId).stream()
            .map(this::paymentMethodView).toList(); }
    @Transactional
    public PaymentMethodView addPaymentMethod(Long userId,PaymentMethodRequest req){
        if(req==null||req.detail()==null||req.detail().isBlank())
            throw ApiException.validation("Payment detail is required",Map.of("detail","required"));
        String type=req.type()==null?"UPI":req.type().toUpperCase(Locale.ROOT);
        if(!type.equals("UPI")&&!type.equals("CARD"))
            throw ApiException.validation("Only UPI or CARD can be saved",Map.of("type",type));
        String masked=mask(type,req.detail().trim());
        String label=req.label()==null||req.label().isBlank()?(type.equals("UPI")?"My UPI":"My card"):req.label().trim();
        var existing=paymentMethods.findByUserIdOrderByIsDefaultDescCreatedAtDesc(userId);
        // Dedupe on type+masked detail: re-saving the same UPI/card (from
        // Profile or checkout) updates/returns the existing row instead of
        // inserting a duplicate; earlier duplicates are collapsed.
        SavedPaymentMethod match=null;
        for(SavedPaymentMethod dup:existing){
            if(dup.type.equals(type)&&dup.detailMasked.equalsIgnoreCase(masked)){
                if(match==null) match=dup; else paymentMethods.delete(dup);
            }
        }
        if(match!=null){
            boolean wasDefault=match.isDefault; match.label=label;
            if(Boolean.TRUE.equals(req.isDefault())||wasDefault){
                clearPaymentDefaults(userId,match.id); match.isDefault=true; }
            return paymentMethodView(paymentMethods.save(match));
        }
        SavedPaymentMethod p=new SavedPaymentMethod(); p.userId=userId; p.type=type;
        p.label=label; p.detailMasked=masked;
        p.isDefault=existing.isEmpty()||Boolean.TRUE.equals(req.isDefault());
        if(p.isDefault) clearPaymentDefaults(userId,null);
        return paymentMethodView(paymentMethods.save(p)); }
    @Transactional
    public PaymentMethodView setDefaultPaymentMethod(Long userId,Long id){
        SavedPaymentMethod p=requirePaymentMethod(userId,id);
        clearPaymentDefaults(userId,id); p.isDefault=true;
        return paymentMethodView(paymentMethods.save(p)); }
    @Transactional
    public void deletePaymentMethod(Long userId,Long id){
        SavedPaymentMethod p=requirePaymentMethod(userId,id);
        boolean wasDefault=p.isDefault; paymentMethods.delete(p);
        if(wasDefault){ var rest=paymentMethods.findByUserIdOrderByIsDefaultDescCreatedAtDesc(userId);
            if(!rest.isEmpty()){ rest.get(0).isDefault=true; paymentMethods.save(rest.get(0)); } } }
    private SavedPaymentMethod requirePaymentMethod(Long userId,Long id){
        SavedPaymentMethod p=paymentMethods.findById(id)
            .orElseThrow(()->ApiException.notFound("Payment method",id));
        if(!p.userId.equals(userId)) throw ApiException.forbidden("This payment method belongs to another user");
        return p; }
    private void clearPaymentDefaults(Long userId,Long exceptId){
        for(SavedPaymentMethod x:paymentMethods.findByUserIdOrderByIsDefaultDescCreatedAtDesc(userId))
            if(x.isDefault&&!x.id.equals(exceptId)){ x.isDefault=false; paymentMethods.save(x); } }
    PaymentMethodView paymentMethodView(SavedPaymentMethod p){
        return new PaymentMethodView(p.id,p.type,p.label,p.detailMasked,p.isDefault); }
    static String mask(String type,String detail){
        if(type.equals("CARD")){ String d=detail.replaceAll("[^0-9]","");
            return d.length()>=4?"Card •••• "+d.substring(d.length()-4):"Card"; }
        return detail.replaceAll("(?<=.).(?=[^@]*@)","*"); }
}
