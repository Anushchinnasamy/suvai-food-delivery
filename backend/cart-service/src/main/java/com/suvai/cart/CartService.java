package com.suvai.cart;
import com.suvai.common.error.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.util.*;
@Service
public class CartService {
    public static final int DELIVERY_FEE=29, FREE_DELIVERY_THRESHOLD=299, PLATFORM_FEE=5;
    /** Fixed server-priced add-ons (name -> price in rupees). */
    public static final Map<String,Integer> ADDON_PRICES=Map.of(
        "Extra cheese",40,"Extra paneer",60,"Raita",30,"Gulab jamun (2 pc)",49,
        "Extra chutney",20,"Mayo dip",25,"Extra egg",30,"Butter naan upgrade",35);
    public record Bill(int itemSubtotal,int deliveryFee,int gst,int platformFee,int total,
                       int freeDeliveryThreshold,int amountToFreeDelivery,boolean freeDeliveryUnlocked) {}
    public record ItemView(Long id,Long dishId,String name,boolean veg,int unitPrice,int addonTotal,
                           List<String> addons,String spiceLevel,String instructions,int quantity,int lineTotal) {}
    public record CartView(Long id,Long userId,Long restaurantId,String restaurantName,
                           List<ItemView> items,int itemCount,Bill bill) {}
    public record AddItemRequest(Long dishId,Integer quantity,List<String> addons,
                                 String spiceLevel,String instructions,Boolean replace) {}

    private final CartRepository carts; private final CatalogClient catalog;
    public CartService(CartRepository carts, CatalogClient catalog){this.carts=carts;this.catalog=catalog;}

    public static Bill billFor(int subtotal){
        if(subtotal<=0) return new Bill(0,0,0,0,0,FREE_DELIVERY_THRESHOLD,FREE_DELIVERY_THRESHOLD,false);
        int delivery = subtotal>=FREE_DELIVERY_THRESHOLD?0:DELIVERY_FEE;
        int gst = (int)Math.round(subtotal*0.05);
        return new Bill(subtotal,delivery,gst,PLATFORM_FEE,subtotal+delivery+gst+PLATFORM_FEE,
            FREE_DELIVERY_THRESHOLD,Math.max(0,FREE_DELIVERY_THRESHOLD-subtotal),delivery==0);
    }
    @Transactional(readOnly=true)
    public CartView getCart(Long userId){
        return carts.findByUserId(userId).map(this::view)
            .orElseGet(()->new CartView(null,userId,null,null,List.of(),0,billFor(0)));
    }
    @Transactional
    public CartView addItem(Long userId, AddItemRequest req){
        if(req.dishId()==null) throw ApiException.validation("dishId is required",Map.of("dishId","required"));
        int qty = req.quantity()==null?1:req.quantity();
        if(qty<1||qty>20) throw ApiException.validation("Quantity must be 1-20",Map.of("quantity","1-20"));
        var dish=catalog.dish(req.dishId());
        if(!dish.restaurantOpen()) throw ApiException.conflict(dish.restaurantName()+" is currently closed");
        List<String> addons=req.addons()==null?List.of():req.addons();
        int addonTotal=0;
        for(String a:addons){ Integer p=ADDON_PRICES.get(a);
            if(p==null) throw ApiException.validation("Unknown add-on: "+a,Map.of("addons",a)); addonTotal+=p; }
        Cart cart=carts.findByUserId(userId).orElseGet(()->carts.save(new Cart(userId)));
        if(cart.restaurantId!=null && !cart.restaurantId.equals(dish.restaurantId()) && !cart.items.isEmpty()){
            if(!Boolean.TRUE.equals(req.replace()))
                throw ApiException.conflict("Your cart has items from "+cart.restaurantName
                    +". Replace the cart to add items from "+dish.restaurantName()+"?");
            cart.items.clear();
        }
        cart.restaurantId=dish.restaurantId(); cart.restaurantName=dish.restaurantName();
        String addonKey=String.join(",",addons);
        CartItem existing=null;
        for(CartItem i:cart.items) if(i.dishId.equals(dish.id()) && i.addons.equals(addonKey)
            && Objects.equals(i.spiceLevel,req.spiceLevel())) existing=i;
        if(existing!=null){ existing.quantity=Math.min(20,existing.quantity+qty); existing.unitPrice=dish.price(); }
        else { CartItem i=new CartItem(); i.cart=cart; i.dishId=dish.id(); i.dishName=dish.name();
            i.veg=dish.veg(); i.unitPrice=dish.price(); i.addonTotal=addonTotal; i.addons=addonKey;
            i.spiceLevel=req.spiceLevel(); i.instructions=req.instructions(); i.quantity=qty; cart.items.add(i); }
        cart.updatedAt=Instant.now();
        return view(carts.save(cart));
    }
    /** One line transferred from a locked group order into the host cart. */
    public record GroupCartLine(Long dishId,String name,boolean veg,int unitPrice,int quantity) {}
    /**
     * Replace the host's solo cart with the group's aggregated items so the
     * normal checkout (address/payment/celebration/tracking) can place it.
     * Quantities are pre-aggregated per dish and may exceed the solo
     * add-to-cart cap of 20 (several members ordering the same dish).
     */
    @Transactional
    public CartView replaceWithGroupItems(Long userId,Long restaurantId,String restaurantName,
                                          List<GroupCartLine> lines){
        Cart cart=carts.findByUserId(userId).orElseGet(()->carts.save(new Cart(userId)));
        // Flush the orphan deletions before inserting the group lines so
        // Hibernate never interleaves delete/insert of cart_items in one
        // flush (a source of constraint/ordering failures on replace).
        cart.items.clear();
        cart.restaurantId=restaurantId; cart.restaurantName=restaurantName;
        cart.updatedAt=Instant.now();
        carts.saveAndFlush(cart);
        for(GroupCartLine line:lines){
            CartItem i=new CartItem(); i.cart=cart; i.dishId=line.dishId(); i.dishName=line.name();
            i.veg=line.veg(); i.unitPrice=line.unitPrice(); i.addonTotal=0; i.addons="";
            i.quantity=Math.max(1,line.quantity()); cart.items.add(i);
        }
        cart.updatedAt=Instant.now();
        return view(carts.saveAndFlush(cart));
    }
    @Transactional
    public CartView updateQuantity(Long userId, Long itemId, int quantity){
        Cart cart=requireCart(userId);
        CartItem item=findItem(cart,itemId);
        if(quantity<=0) cart.items.remove(item); else item.quantity=Math.min(20,quantity);
        if(cart.items.isEmpty()){cart.restaurantId=null;cart.restaurantName=null;}
        cart.updatedAt=Instant.now();
        return view(carts.save(cart));
    }
    @Transactional
    public CartView removeItem(Long userId, Long itemId){ return updateQuantity(userId,itemId,0); }
    @Transactional
    public CartView clear(Long userId){
        carts.findByUserId(userId).ifPresent(c->{c.items.clear();c.restaurantId=null;c.restaurantName=null;
            c.updatedAt=Instant.now();carts.save(c);});
        return getCart(userId);
    }
    private Cart requireCart(Long userId){ return carts.findByUserId(userId)
        .orElseThrow(()->ApiException.notFound("Cart for user",userId)); }
    private CartItem findItem(Cart cart,Long itemId){ return cart.items.stream()
        .filter(i->itemId.equals(i.id)).findFirst().orElseThrow(()->ApiException.notFound("Cart item",itemId)); }
    CartView view(Cart c){
        List<ItemView> items=c.items.stream().map(i->new ItemView(i.id,i.dishId,i.dishName,i.veg,i.unitPrice,
            i.addonTotal,i.addons.isBlank()?List.of():List.of(i.addons.split(",")),i.spiceLevel,i.instructions,
            i.quantity,i.lineTotal())).toList();
        int subtotal=items.stream().mapToInt(ItemView::lineTotal).sum();
        int count=items.stream().mapToInt(ItemView::quantity).sum();
        return new CartView(c.id,c.userId,c.restaurantId,c.restaurantName,items,count,billFor(subtotal));
    }
}
