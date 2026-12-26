package com.suvai.cart;
import com.suvai.common.error.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
/**
 * Group orders: host shares a 6-char code, members join and add their own
 * items, host locks the group, and the bill can be viewed per member or
 * split equally.
 *
 * Money rules (rupees, server-priced via catalog-service like the solo cart):
 *  - deliveryFee = 29 when 0 &lt; subtotal &lt; 299, else 0 (free at/above 299,
 *    and 0 for an empty group) -- same constants as {@link CartService}.
 *  - grandTotal = subtotal + deliveryFee. Unlike the solo cart bill, the
 *    group split does not add GST/platform fee; add those at checkout if the
 *    group order is converted to a placed order.
 *  - perPerson / equalSplit = grandTotal / memberCount, 2dp HALF_UP. Because
 *    of rounding, memberCount * perPerson may differ from grandTotal by a
 *    few paise; grandTotal is authoritative.
 *  - Each member's own subtotal is also reported, so the UI can offer
 *    "pay for what you ordered" alongside the equal split.
 *
 * Checkout: the host transfers the group into their own server cart
 * ({@link #checkout}) and places it through the normal checkout flow;
 * {@link #markOrdered} then flips the group to ORDERED with the order
 * code so every member can see it. The host may unlock a LOCKED group
 * back to OPEN any time before it is ordered.
 *
 * Access: every operation needs the gateway-injected X-User-Id header (parsed
 * in the controller, same as CartController). Only members can view a group,
 * add items, or see the split; joining with the code is how you become one.
 * Items can only change while OPEN; only the host can lock. Once the group
 * restaurant is set (at creation or by the first item) it never changes,
 * even if all items are removed.
 */
@Service
public class GroupOrderService {
    // Unambiguous alphabet (no 0/O, 1/I/L) for codes read aloud / typed in.
    static final String CODE_ALPHABET="ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    static final int CODE_LENGTH=6, MAX_QUANTITY=20;

    public record CreateGroupRequest(String displayName,Long restaurantId) {}
    public record JoinGroupRequest(String code,String displayName) {}
    public record AddGroupItemRequest(Long dishId,Integer quantity) {}
    public record ItemView(Long id,Long userId,String displayName,Long dishId,String dishName,
                           Long restaurantId,String restaurantName,int unitPrice,int quantity,
                           int lineTotal,Instant addedAt) {}
    public record MemberView(Long id,Long userId,String displayName,boolean host,Instant joinedAt,
                             int itemCount,int subtotal,List<ItemView> items) {}
    public record MemberSplit(Long userId,String displayName,boolean host,int itemCount,
                              int subtotal,BigDecimal equalShare) {}
    public record SplitView(String code,String status,int memberCount,int itemCount,int subtotal,
                            int deliveryFee,int grandTotal,BigDecimal perPerson,BigDecimal equalSplit,
                            List<MemberSplit> members) {}
    public record GroupView(Long id,String code,Long hostUserId,String hostName,Long restaurantId,
                            String restaurantName,String status,Instant createdAt,int memberCount,
                            int itemCount,int subtotal,int deliveryFee,int grandTotal,
                            List<MemberView> members,List<ItemView> items,SplitView split,
                            String orderCode,Instant orderedAt) {}
    public record MarkOrderedRequest(String orderCode) {}
    /** Result of transferring a group into the host cart for checkout. */
    public record GroupCheckoutView(GroupView group,CartService.CartView cart) {}

    private final GroupOrderRepository groups; private final CatalogClient catalog;
    private final CartService carts;
    private final SecureRandom random=new SecureRandom();
    public GroupOrderService(GroupOrderRepository groups,CatalogClient catalog,CartService carts){
        this.groups=groups;this.catalog=catalog;this.carts=carts;
    }

    @Transactional
    public GroupView create(Long userId,CreateGroupRequest req){
        String name=displayName(req==null?null:req.displayName());
        GroupOrder g=new GroupOrder();
        g.code=newCode(); g.hostUserId=userId; g.hostName=name;
        g.restaurantId=req==null?null:req.restaurantId();
        g.status=GroupStatus.OPEN; g.createdAt=Instant.now();
        g.members.add(member(g,userId,name));
        return view(groups.save(g));
    }

    /** Idempotent for existing members: re-joining returns the current view. */
    @Transactional
    public GroupView join(Long userId,JoinGroupRequest req){
        String name=displayName(req==null?null:req.displayName());
        GroupOrder g=requireGroup(req==null?null:req.code());
        if(isMember(g,userId)) return view(g);
        requireOpen(g,"join");
        g.members.add(member(g,userId,name));
        return view(groups.save(g));
    }

    @Transactional(readOnly=true)
    public GroupView get(Long userId,String code){
        GroupOrder g=requireGroup(code); requireMember(g,userId);
        return view(g);
    }

    @Transactional
    public GroupView addItem(Long userId,String code,AddGroupItemRequest req){
        GroupOrder g=requireGroup(code); requireMember(g,userId); requireOpen(g,"add items to");
        if(req==null||req.dishId()==null)
            throw ApiException.validation("dishId is required",Map.of("dishId","required"));
        int qty=req.quantity()==null?1:req.quantity();
        if(qty<1||qty>MAX_QUANTITY)
            throw ApiException.validation("Quantity must be 1-"+MAX_QUANTITY,Map.of("quantity","1-"+MAX_QUANTITY));
        // Price/restaurant always from catalog-service, never the client.
        var dish=catalog.dish(req.dishId());
        if(!dish.restaurantOpen())
            throw ApiException.conflict(dish.restaurantName()+" is currently closed");
        if(g.restaurantId==null) g.restaurantId=dish.restaurantId(); // first item sets it
        else if(!g.restaurantId.equals(dish.restaurantId()))
            throw ApiException.conflict("This group is ordering from "
                +restaurantName(g)+" only; "+dish.name()+" is from "+dish.restaurantName());
        GroupItem existing=null;
        for(GroupItem i:g.items) if(i.userId.equals(userId)&&i.dishId.equals(dish.id())) existing=i;
        if(existing!=null){
            existing.quantity=Math.min(MAX_QUANTITY,existing.quantity+qty);
            existing.unitPrice=dish.price(); existing.dishName=dish.name();
            existing.restaurantName=dish.restaurantName();
        } else {
            GroupItem i=new GroupItem();
            i.group=g; i.userId=userId; i.dishId=dish.id(); i.dishName=dish.name();
            i.restaurantId=dish.restaurantId(); i.restaurantName=dish.restaurantName();
            i.unitPrice=dish.price(); i.quantity=qty; i.addedAt=Instant.now();
            g.items.add(i);
        }
        return view(groups.save(g));
    }

    /** A member can remove their own item; the host can remove anyone's. */
    @Transactional
    public GroupView removeItem(Long userId,String code,Long itemId){
        GroupOrder g=requireGroup(code); requireMember(g,userId); requireOpen(g,"remove items from");
        GroupItem item=g.items.stream().filter(i->itemId!=null&&itemId.equals(i.id)).findFirst()
            .orElseThrow(()->ApiException.notFound("Group item",itemId));
        if(!item.userId.equals(userId)&&!g.hostUserId.equals(userId))
            throw ApiException.forbidden("Only the member who added an item (or the host) can remove it");
        g.items.remove(item);
        return view(groups.save(g));
    }

    /** Host only. Locking an already-locked group is a no-op returning the view. */
    @Transactional
    public GroupView lock(Long userId,String code){
        GroupOrder g=requireGroup(code); requireMember(g,userId);
        if(!g.hostUserId.equals(userId))
            throw ApiException.forbidden("Only the host can lock the group order");
        if(g.status==GroupStatus.CANCELLED)
            throw ApiException.conflict("This group order was cancelled");
        if(g.status==GroupStatus.ORDERED)
            throw ApiException.conflict("This group order was already placed as "+g.orderCode);
        g.status=GroupStatus.LOCKED;
        return view(groups.save(g));
    }

    /** Host only. Reopen a LOCKED group (never once ORDERED). OPEN is a no-op. */
    @Transactional
    public GroupView unlock(Long userId,String code){
        GroupOrder g=requireGroup(code); requireMember(g,userId); requireHost(g,userId,"unlock");
        if(g.status==GroupStatus.ORDERED)
            throw ApiException.conflict("This group order was already placed as "+g.orderCode);
        if(g.status==GroupStatus.CANCELLED)
            throw ApiException.conflict("This group order was cancelled");
        g.status=GroupStatus.OPEN;
        return view(groups.save(g));
    }

    /**
     * Host only: lock (if still open) and transfer every group item,
     * aggregated per dish and re-priced from catalog, into the host's
     * server cart (replacing whatever solo cart they had). The host then
     * completes address/payment in the normal checkout screen.
     */
    @Transactional
    public GroupCheckoutView checkout(Long userId,String code){
        GroupOrder g=requireGroup(code); requireMember(g,userId); requireHost(g,userId,"place");
        if(g.status==GroupStatus.ORDERED)
            throw ApiException.conflict("This group order was already placed as "+g.orderCode);
        if(g.status==GroupStatus.CANCELLED)
            throw ApiException.conflict("This group order was cancelled");
        if(g.items.isEmpty())
            throw ApiException.conflict("Add at least one dish before placing the group order");
        // Aggregate per dish, validating/re-pricing against catalog first so
        // a closed restaurant fails before the host cart is touched.
        Map<Long,Integer> qtyByDish=new LinkedHashMap<>();
        for(GroupItem i:g.items) qtyByDish.merge(i.dishId,i.quantity,Integer::sum);
        List<CartService.GroupCartLine> lines=new ArrayList<>();
        String restaurantName=null;
        for(var e:qtyByDish.entrySet()){
            var dish=catalog.dish(e.getKey());
            if(!dish.restaurantOpen())
                throw ApiException.conflict(dish.restaurantName()+" is currently closed");
            if(g.restaurantId!=null&&!g.restaurantId.equals(dish.restaurantId()))
                throw ApiException.conflict("Group items must all be from "+restaurantName(g));
            restaurantName=dish.restaurantName();
            lines.add(new CartService.GroupCartLine(dish.id(),dish.name(),dish.veg(),
                dish.price(),e.getValue()));
        }
        if(g.restaurantId==null&&!lines.isEmpty()){
            // Group created without a preset restaurant and items were added
            // before the id was recorded: derive it from the first item.
            g.restaurantId=g.items.get(0).restaurantId;
        }
        g.status=GroupStatus.LOCKED;
        GroupView group=view(groups.save(g));
        CartService.CartView cart=carts.replaceWithGroupItems(userId,g.restaurantId,restaurantName,lines);
        return new GroupCheckoutView(group,cart);
    }

    /** Host only: record the placed order code; members then see ORDERED. Idempotent. */
    @Transactional
    public GroupView markOrdered(Long userId,String code,MarkOrderedRequest req){
        GroupOrder g=requireGroup(code); requireMember(g,userId); requireHost(g,userId,"complete");
        String orderCode=req==null||req.orderCode()==null?"":req.orderCode().trim();
        if(orderCode.isEmpty()||orderCode.length()>40)
            throw ApiException.validation("orderCode is required",Map.of("orderCode","required"));
        if(g.status==GroupStatus.ORDERED){
            if(orderCode.equals(g.orderCode)) return view(g);
            throw ApiException.conflict("This group order was already placed as "+g.orderCode);
        }
        if(g.status==GroupStatus.CANCELLED)
            throw ApiException.conflict("This group order was cancelled");
        g.status=GroupStatus.ORDERED; g.orderCode=orderCode; g.orderedAt=Instant.now();
        return view(groups.save(g));
    }

    /** Internal read for order-service admin detail: group behind a placed order, if any. */
    @Transactional(readOnly=true)
    public GroupView internalByOrderCode(String orderCode){
        return groups.findByOrderCode(orderCode).map(this::view)
            .orElseThrow(()->ApiException.notFound("Group order for order",orderCode));
    }
    @Transactional(readOnly=true)
    public SplitView split(Long userId,String code){
        GroupOrder g=requireGroup(code); requireMember(g,userId);
        return splitView(g);
    }

    // ---- helpers ----
    private String newCode(){
        for(int attempt=0;attempt<20;attempt++){
            StringBuilder sb=new StringBuilder(CODE_LENGTH);
            for(int i=0;i<CODE_LENGTH;i++) sb.append(CODE_ALPHABET.charAt(random.nextInt(CODE_ALPHABET.length())));
            String code=sb.toString();
            if(!groups.existsByCodeIgnoreCase(code)) return code;
        }
        throw ApiException.conflict("Could not generate a group code; please retry");
    }
    static String normalizeCode(String code){
        if(code==null||code.isBlank())
            throw ApiException.validation("code is required",Map.of("code","required"));
        return code.trim().toUpperCase(Locale.ROOT);
    }
    private GroupOrder requireGroup(String code){
        String normalized=normalizeCode(code);
        return groups.findByCodeIgnoreCase(normalized)
            .orElseThrow(()->ApiException.notFound("Group order",normalized));
    }
    private static String displayName(String raw){
        String name=raw==null?"":raw.trim();
        if(name.isEmpty()||name.length()>80)
            throw ApiException.validation("displayName must be 1-80 characters",
                Map.of("displayName","1-80 characters"));
        return name;
    }
    private static GroupMember member(GroupOrder g,Long userId,String name){
        GroupMember m=new GroupMember();
        m.group=g; m.userId=userId; m.displayName=name; m.joinedAt=Instant.now();
        return m;
    }
    private static boolean isMember(GroupOrder g,Long userId){
        return g.members.stream().anyMatch(m->m.userId.equals(userId));
    }
    private static void requireMember(GroupOrder g,Long userId){
        if(!isMember(g,userId))
            throw ApiException.forbidden("Join this group order with its code first");
    }
    private static void requireHost(GroupOrder g,Long userId,String action){
        if(!g.hostUserId.equals(userId))
            throw ApiException.forbidden("Only the host can "+action+" the group order");
    }
    private static void requireOpen(GroupOrder g,String action){
        if(g.status!=GroupStatus.OPEN)
            throw ApiException.conflict("Cannot "+action+" a "+g.status.name().toLowerCase(Locale.ROOT)
                +" group order");
    }
    /** Group restaurant name is derived from its items (not stored on the group). */
    private static String restaurantName(GroupOrder g){
        return g.items.stream().filter(i->i.restaurantId.equals(g.restaurantId))
            .map(i->i.restaurantName).findFirst()
            .orElse(g.restaurantId==null?null:"restaurant "+g.restaurantId);
    }
    static int deliveryFeeFor(int subtotal){
        return subtotal>0&&subtotal<CartService.FREE_DELIVERY_THRESHOLD?CartService.DELIVERY_FEE:0;
    }
    private Map<Long,String> names(GroupOrder g){
        Map<Long,String> names=new LinkedHashMap<>();
        for(GroupMember m:g.members) names.put(m.userId,m.displayName);
        return names;
    }
    private ItemView itemView(GroupItem i,Map<Long,String> names){
        return new ItemView(i.id,i.userId,names.get(i.userId),i.dishId,i.dishName,i.restaurantId,
            i.restaurantName,i.unitPrice,i.quantity,i.lineTotal(),i.addedAt);
    }
    SplitView splitView(GroupOrder g){
        int subtotal=g.items.stream().mapToInt(GroupItem::lineTotal).sum();
        int itemCount=g.items.stream().mapToInt(i->i.quantity).sum();
        int fee=deliveryFeeFor(subtotal);
        int grand=subtotal+fee;
        int memberCount=g.members.size();
        BigDecimal perPerson=memberCount==0?BigDecimal.ZERO.setScale(2)
            :BigDecimal.valueOf(grand).divide(BigDecimal.valueOf(memberCount),2,RoundingMode.HALF_UP);
        List<MemberSplit> members=g.members.stream().map(m->{
            List<GroupItem> mine=g.items.stream().filter(i->i.userId.equals(m.userId)).toList();
            return new MemberSplit(m.userId,m.displayName,m.userId.equals(g.hostUserId),
                mine.stream().mapToInt(i->i.quantity).sum(),
                mine.stream().mapToInt(GroupItem::lineTotal).sum(),perPerson);
        }).toList();
        return new SplitView(g.code,g.status.name(),memberCount,itemCount,subtotal,fee,grand,
            perPerson,perPerson,members);
    }
    GroupView view(GroupOrder g){
        Map<Long,String> names=names(g);
        List<ItemView> items=g.items.stream().map(i->itemView(i,names)).toList();
        List<MemberView> members=g.members.stream().map(m->{
            List<ItemView> mine=items.stream().filter(i->i.userId().equals(m.userId)).toList();
            return new MemberView(m.id,m.userId,m.displayName,m.userId.equals(g.hostUserId),m.joinedAt,
                mine.stream().mapToInt(ItemView::quantity).sum(),
                mine.stream().mapToInt(ItemView::lineTotal).sum(),mine);
        }).toList();
        SplitView split=splitView(g);
        return new GroupView(g.id,g.code,g.hostUserId,g.hostName,g.restaurantId,restaurantName(g),
            g.status.name(),g.createdAt,g.members.size(),split.itemCount(),split.subtotal(),
            split.deliveryFee(),split.grandTotal(),members,items,split,g.orderCode,g.orderedAt);
    }
}
