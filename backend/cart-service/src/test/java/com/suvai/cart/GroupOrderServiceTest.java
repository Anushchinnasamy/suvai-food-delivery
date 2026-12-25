package com.suvai.cart;
import com.suvai.common.error.ApiException;
import org.junit.jupiter.api.Test;
import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class GroupOrderServiceTest {
    /** In-memory GroupOrderRepository + catalog stub, mirroring CartServiceTest's mock style. */
    private GroupOrderService svc(){
        Map<String,GroupOrder> store=new HashMap<>();
        AtomicLong ids=new AtomicLong(1);
        GroupOrderRepository repo=mock(GroupOrderRepository.class);
        when(repo.existsByCodeIgnoreCase(anyString()))
            .thenAnswer(i->store.containsKey(((String)i.getArgument(0)).toUpperCase(Locale.ROOT)));
        when(repo.findByCodeIgnoreCase(anyString()))
            .thenAnswer(i->Optional.ofNullable(store.get(((String)i.getArgument(0)).toUpperCase(Locale.ROOT))));
        when(repo.save(any())).thenAnswer(i->{
            GroupOrder g=i.getArgument(0);
            if(g.id==null) g.id=ids.getAndIncrement();
            g.members.forEach(m->{ if(m.id==null) m.id=ids.getAndIncrement(); });
            g.items.forEach(it->{ if(it.id==null) it.id=ids.getAndIncrement(); });
            store.put(g.code,g);
            return g;
        });
        Map<Long,CatalogClient.DishInfo> dishes=Map.of(
            10L,new CatalogClient.DishInfo(10L,1L,"Saravana Bhavan","Dosa",100,true,true),
            11L,new CatalogClient.DishInfo(11L,1L,"Saravana Bhavan","Filter Coffee",50,true,true),
            12L,new CatalogClient.DishInfo(12L,1L,"Saravana Bhavan","Idli",49,true,true),
            20L,new CatalogClient.DishInfo(20L,2L,"Other Place","Biryani",250,false,true),
            30L,new CatalogClient.DishInfo(30L,1L,"Saravana Bhavan","Closed Dish",80,true,false));
        CatalogClient cat=mock(CatalogClient.class);
        when(cat.dish(anyLong())).thenAnswer(i->{
            var d=dishes.get((Long)i.getArgument(0));
            if(d==null) throw ApiException.notFound("Dish",i.getArgument(0));
            return d;
        });
        // Real CartService over an in-memory cart repo, so checkout transfer
        // into the host cart is exercised end to end.
        Map<Long,Cart> cartStore=new HashMap<>();
        CartRepository cartRepo=mock(CartRepository.class);
        when(cartRepo.findByUserId(anyLong()))
            .thenAnswer(i->Optional.ofNullable(cartStore.get((Long)i.getArgument(0))));
        when(cartRepo.saveAndFlush(any())).thenAnswer(i->{
            Cart c=i.getArgument(0);
            if(c.id==null) c.id=ids.getAndIncrement();
            c.items.forEach(it->{ if(it.id==null) it.id=ids.getAndIncrement(); });
            cartStore.put(c.userId,c);
            return c;
        });
        when(cartRepo.save(any())).thenAnswer(i->{
            Cart c=i.getArgument(0);
            if(c.id==null) c.id=ids.getAndIncrement();
            c.items.forEach(it->{ if(it.id==null) it.id=ids.getAndIncrement(); });
            cartStore.put(c.userId,c);
            return c;
        });
        return new GroupOrderService(repo,cat,new CartService(cartRepo,cat));
    }
    private GroupOrderService.GroupView groupOfTwo(GroupOrderService svc){
        var g=svc.create(7L,new GroupOrderService.CreateGroupRequest("Anush",null));
        return svc.join(8L,new GroupOrderService.JoinGroupRequest(g.code(),"Priya"));
    }

    @Test void createJoinIdempotentAndAccess(){
        var svc=svc();
        var g=svc.create(7L,new GroupOrderService.CreateGroupRequest(" Anush ",null));
        assertEquals(6,g.code().length());
        assertTrue(g.code().chars().allMatch(ch->GroupOrderService.CODE_ALPHABET.indexOf(ch)>=0));
        assertEquals("OPEN",g.status()); assertEquals("Anush",g.hostName());
        assertEquals(1,g.memberCount()); assertTrue(g.members().get(0).host());
        assertNull(g.restaurantId()); assertEquals(0,g.subtotal());
        assertEquals(0,g.deliveryFee()); assertEquals(0,g.grandTotal());
        assertEquals(new BigDecimal("0.00"),g.split().perPerson());
        // Join is case-insensitive on the code and idempotent for members.
        var joined=svc.join(8L,new GroupOrderService.JoinGroupRequest(g.code().toLowerCase(Locale.ROOT),"Priya"));
        assertEquals(2,joined.memberCount()); assertFalse(joined.members().get(1).host());
        var rejoined=svc.join(8L,new GroupOrderService.JoinGroupRequest(g.code(),"Priya S"));
        assertEquals(2,rejoined.memberCount());
        assertEquals("Priya",rejoined.members().get(1).displayName());
        // Non-members cannot view; unknown code 404s; blank name 400s.
        assertEquals(403,assertThrows(ApiException.class,()->svc.get(9L,g.code())).httpStatus());
        assertEquals(404,assertThrows(ApiException.class,
            ()->svc.join(9L,new GroupOrderService.JoinGroupRequest("NOPE12","X"))).httpStatus());
        assertEquals(400,assertThrows(ApiException.class,
            ()->svc.create(7L,new GroupOrderService.CreateGroupRequest("  ",null))).httpStatus());
    }

    @Test void itemsSetRestaurantSplitAndDeliveryFee(){
        var svc=svc();
        var g=groupOfTwo(svc);
        // First item sets the group restaurant; same member+dish merges.
        g=svc.addItem(7L,g.code(),new GroupOrderService.AddGroupItemRequest(10L,1));
        assertEquals(1L,g.restaurantId()); assertEquals("Saravana Bhavan",g.restaurantName());
        g=svc.addItem(7L,g.code(),new GroupOrderService.AddGroupItemRequest(10L,1));
        assertEquals(1,g.items().size()); assertEquals(2,g.items().get(0).quantity());
        g=svc.addItem(8L,g.code(),new GroupOrderService.AddGroupItemRequest(11L,1));
        // Grouped by member + flat list + totals.
        assertEquals(200,g.members().get(0).subtotal());
        assertEquals(50,g.members().get(1).subtotal());
        assertEquals(1,g.members().get(1).items().size());
        assertEquals(3,g.itemCount()); assertEquals(250,g.subtotal());
        // 250 < 299 -> delivery 29, grand 279, equal split 139.50 each.
        var split=svc.split(8L,g.code());
        assertEquals(29,split.deliveryFee()); assertEquals(279,split.grandTotal());
        assertEquals(new BigDecimal("139.50"),split.perPerson());
        assertEquals(split.perPerson(),split.equalSplit());
        assertEquals(200,split.members().get(0).subtotal());
        assertEquals(new BigDecimal("139.50"),split.members().get(1).equalShare());
        // Different restaurant conflicts; closed restaurant conflicts; bad qty 400s.
        String code=g.code();
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.addItem(8L,code,new GroupOrderService.AddGroupItemRequest(20L,1))).httpStatus());
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.addItem(8L,code,new GroupOrderService.AddGroupItemRequest(30L,1))).httpStatus());
        assertEquals(400,assertThrows(ApiException.class,
            ()->svc.addItem(8L,code,new GroupOrderService.AddGroupItemRequest(11L,0))).httpStatus());
        assertEquals(403,assertThrows(ApiException.class,
            ()->svc.addItem(9L,code,new GroupOrderService.AddGroupItemRequest(11L,1))).httpStatus());
        // Crossing 299 unlocks free delivery: 250 + 49 = 299.
        g=svc.addItem(8L,code,new GroupOrderService.AddGroupItemRequest(12L,1));
        assertEquals(299,g.subtotal()); assertEquals(0,g.deliveryFee()); assertEquals(299,g.grandTotal());
        assertEquals(new BigDecimal("149.50"),g.split().perPerson());
    }

    @Test void presetRestaurantIsEnforcedFromTheStart(){
        var svc=svc();
        var g=svc.create(7L,new GroupOrderService.CreateGroupRequest("Anush",2L));
        assertEquals(2L,g.restaurantId()); assertNull(g.restaurantName());
        String code=g.code();
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.addItem(7L,code,new GroupOrderService.AddGroupItemRequest(10L,1))).httpStatus());
        g=svc.addItem(7L,g.code(),new GroupOrderService.AddGroupItemRequest(20L,1));
        assertEquals("Other Place",g.restaurantName()); assertEquals(250,g.subtotal());
    }

    @Test void removeOwnOrHostOnly(){
        var svc=svc();
        var g=groupOfTwo(svc);
        g=svc.addItem(7L,g.code(),new GroupOrderService.AddGroupItemRequest(10L,1));
        g=svc.addItem(8L,g.code(),new GroupOrderService.AddGroupItemRequest(11L,1));
        Long hostItem=g.members().get(0).items().get(0).id();
        Long priyaItem=g.members().get(1).items().get(0).id();
        String code=g.code();
        // Priya cannot remove the host's item; she can remove her own.
        assertEquals(403,assertThrows(ApiException.class,
            ()->svc.removeItem(8L,code,hostItem)).httpStatus());
        assertEquals(404,assertThrows(ApiException.class,
            ()->svc.removeItem(8L,code,9999L)).httpStatus());
        g=svc.removeItem(8L,code,priyaItem);
        assertEquals(100,g.subtotal());
        // Host can remove anyone's item; restaurant stays set even when empty.
        g=svc.addItem(8L,code,new GroupOrderService.AddGroupItemRequest(11L,1));
        g=svc.removeItem(7L,code,g.members().get(1).items().get(0).id());
        assertEquals(100,g.subtotal());
        g=svc.removeItem(7L,code,hostItem);
        assertEquals(0,g.subtotal()); assertEquals(1L,g.restaurantId()); assertEquals(0,g.deliveryFee());
    }

    @Test void lockIsHostOnlyAndFreezesTheGroup(){
        var svc=svc();
        var g=groupOfTwo(svc);
        g=svc.addItem(7L,g.code(),new GroupOrderService.AddGroupItemRequest(10L,3));
        String code=g.code();
        Long itemId=g.items().get(0).id();
        assertEquals(403,assertThrows(ApiException.class,()->svc.lock(8L,code)).httpStatus());
        g=svc.lock(7L,code);
        assertEquals("LOCKED",g.status());
        assertEquals("LOCKED",svc.lock(7L,code).status()); // idempotent
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.addItem(8L,code,new GroupOrderService.AddGroupItemRequest(11L,1))).httpStatus());
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.removeItem(7L,code,itemId)).httpStatus());
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.join(9L,new GroupOrderService.JoinGroupRequest(code,"Late"))).httpStatus());
        // Split still readable after lock: 300 subtotal, free delivery, 150 each.
        var split=svc.split(8L,code);
        assertEquals(300,split.subtotal()); assertEquals(0,split.deliveryFee());
        assertEquals(new BigDecimal("150.00"),split.perPerson());
    }

    @Test void checkoutTransfersToHostCartUnlockAndMarkOrdered(){
        var svc=svc();
        var g=groupOfTwo(svc);
        String code=g.code();
        // Empty group cannot checkout; non-host cannot checkout/unlock.
        assertEquals(409,assertThrows(ApiException.class,()->svc.checkout(7L,code)).httpStatus());
        g=svc.addItem(7L,code,new GroupOrderService.AddGroupItemRequest(10L,2));
        g=svc.addItem(8L,code,new GroupOrderService.AddGroupItemRequest(10L,1));
        g=svc.addItem(8L,code,new GroupOrderService.AddGroupItemRequest(11L,1));
        assertEquals(403,assertThrows(ApiException.class,()->svc.checkout(8L,code)).httpStatus());
        assertEquals(403,assertThrows(ApiException.class,()->svc.unlock(8L,code)).httpStatus());
        // Host checkout from OPEN locks the group and aggregates per dish
        // into the host cart (3x Dosa + 1x Filter Coffee = 350).
        var co=svc.checkout(7L,code);
        assertEquals("LOCKED",co.group().status());
        assertEquals(1L,co.cart().restaurantId());
        assertEquals(4,co.cart().itemCount());
        assertEquals(350,co.cart().bill().itemSubtotal());
        assertEquals(2,co.cart().items().size());
        assertEquals(3,co.cart().items().stream().filter(i->i.dishId()==10L)
            .findFirst().orElseThrow().quantity());
        // Host can reopen before ordering, then lock + checkout again.
        assertEquals("OPEN",svc.unlock(7L,code).status());
        svc.lock(7L,code);
        assertEquals("LOCKED",svc.checkout(7L,code).group().status());
        // Mark ordered: members see ORDERED + code; idempotent; no reopen.
        assertEquals(403,assertThrows(ApiException.class,
            ()->svc.markOrdered(8L,code,new GroupOrderService.MarkOrderedRequest("SUV123"))).httpStatus());
        g=svc.markOrdered(7L,code,new GroupOrderService.MarkOrderedRequest("SUV123"));
        assertEquals("ORDERED",g.status()); assertEquals("SUV123",g.orderCode());
        assertNotNull(g.orderedAt());
        assertEquals("ORDERED",svc.get(8L,code).status());
        assertEquals("SUV123",svc.get(8L,code).orderCode());
        assertEquals("ORDERED",svc.markOrdered(7L,code,
            new GroupOrderService.MarkOrderedRequest("SUV123")).status());
        assertEquals(409,assertThrows(ApiException.class,
            ()->svc.markOrdered(7L,code,new GroupOrderService.MarkOrderedRequest("OTHER1"))).httpStatus());
        assertEquals(409,assertThrows(ApiException.class,()->svc.unlock(7L,code)).httpStatus());
        assertEquals(409,assertThrows(ApiException.class,()->svc.checkout(7L,code)).httpStatus());
        assertEquals(409,assertThrows(ApiException.class,()->svc.lock(7L,code)).httpStatus());
    }

    @Test void deliveryFeeRule(){
        assertEquals(0,GroupOrderService.deliveryFeeFor(0));
        assertEquals(29,GroupOrderService.deliveryFeeFor(1));
        assertEquals(29,GroupOrderService.deliveryFeeFor(298));
        assertEquals(0,GroupOrderService.deliveryFeeFor(299));
        assertEquals(0,GroupOrderService.deliveryFeeFor(1000));
    }
}
