package com.suvai.cart;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
@Entity @Table(name="carts")
class Cart {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="user_id",nullable=false,unique=true) Long userId;
    @Column(name="restaurant_id") Long restaurantId;
    @Column(name="restaurant_name",length=160) String restaurantName;
    @Column(name="updated_at",nullable=false) Instant updatedAt=Instant.now();
    @OneToMany(mappedBy="cart",cascade=CascadeType.ALL,orphanRemoval=true) List<CartItem> items=new ArrayList<>();
    protected Cart(){}
    Cart(Long userId){this.userId=userId;}
}
@Entity @Table(name="cart_items")
class CartItem {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @ManyToOne(fetch=FetchType.LAZY,optional=false) @JoinColumn(name="cart_id",nullable=false) Cart cart;
    @Column(name="dish_id",nullable=false) Long dishId;
    @Column(name="dish_name",nullable=false,length=160) String dishName;
    @Column(nullable=false) boolean veg;
    @Column(name="unit_price",nullable=false) int unitPrice;
    @Column(name="addon_total",nullable=false) int addonTotal;
    @Column(nullable=false,length=500) String addons="";
    @Column(name="spice_level",length=20) String spiceLevel;
    @Column(length=300) String instructions;
    @Column(nullable=false) int quantity;
    protected CartItem(){}
    int lineTotal(){ return (unitPrice+addonTotal)*quantity; }
}
