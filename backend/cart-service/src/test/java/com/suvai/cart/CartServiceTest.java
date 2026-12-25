package com.suvai.cart;
import com.suvai.common.error.ApiException;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
class CartServiceTest {
    @Test void pricingAndFreeDeliveryThreshold(){
        var b=CartService.billFor(200);
        assertEquals(29,b.deliveryFee()); assertEquals(10,b.gst()); assertEquals(5,b.platformFee());
        assertEquals(244,b.total()); assertEquals(99,b.amountToFreeDelivery()); assertFalse(b.freeDeliveryUnlocked());
        var free=CartService.billFor(299);
        assertEquals(0,free.deliveryFee()); assertTrue(free.freeDeliveryUnlocked()); assertEquals(0,free.amountToFreeDelivery());
        assertEquals(299+15+5,free.total());
        assertEquals(0,CartService.billFor(0).total());
    }
    private CartService svc(Cart existing, CatalogClient.DishInfo dish){
        CartRepository repo=mock(CartRepository.class);
        when(repo.findByUserId(7L)).thenReturn(Optional.ofNullable(existing));
        when(repo.save(any())).thenAnswer(i->i.getArgument(0));
        CatalogClient cat=mock(CatalogClient.class); when(cat.dish(anyLong())).thenReturn(dish);
        return new CartService(repo,cat);
    }
    @Test void oneRestaurantConflictAndReplace(){
        Cart cart=new Cart(7L); cart.restaurantId=1L; cart.restaurantName="Old Place";
        CartItem i=new CartItem(); i.cart=cart; i.dishId=10L; i.dishName="Dosa"; i.unitPrice=100; i.quantity=1; cart.items.add(i);
        var svc=svc(cart,new CatalogClient.DishInfo(20L,2L,"New Place","Biryani",250,false,true));
        var req=new CartService.AddItemRequest(20L,1,List.of(),null,null,false);
        ApiException ex=assertThrows(ApiException.class,()->svc.addItem(7L,req));
        assertEquals(409,ex.httpStatus()); assertTrue(ex.getMessage().contains("Old Place"));
        var replaced=svc.addItem(7L,new CartService.AddItemRequest(20L,1,List.of("Raita"),"Medium",null,true));
        assertEquals("New Place",replaced.restaurantName()); assertEquals(1,replaced.items().size());
        assertEquals(280,replaced.bill().itemSubtotal());
    }
    @Test void quantityUpdateAndRemoval(){
        Cart cart=new Cart(7L); cart.restaurantId=1L; cart.restaurantName="Place";
        CartItem i=new CartItem(); i.id=5L; i.cart=cart; i.dishId=10L; i.dishName="Dosa"; i.unitPrice=150; i.quantity=1; cart.items.add(i);
        var svc=svc(cart,new CatalogClient.DishInfo(10L,1L,"Place","Dosa",150,true,true));
        var v=svc.updateQuantity(7L,5L,2);
        assertEquals(300,v.bill().itemSubtotal()); assertEquals(0,v.bill().deliveryFee());
        var empty=svc.updateQuantity(7L,5L,0);
        assertEquals(0,empty.itemCount()); assertNull(empty.restaurantId());
    }
}
