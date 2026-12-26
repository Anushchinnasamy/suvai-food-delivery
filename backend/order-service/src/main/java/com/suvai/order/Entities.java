package com.suvai.order;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
@Entity @Table(name="coupons")
class Coupon {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(nullable=false,unique=true,length=30) String code;
    @Column(nullable=false,length=200) String description;
    @Column(name="discount_type",nullable=false,length=20) String discountType;
    @Column(name="discount_value",nullable=false) int discountValue;
    @Column(name="min_order",nullable=false) int minOrder;
    @Column(name="max_discount",nullable=false) int maxDiscount;
    @Column(nullable=false) boolean active=true;
    protected Coupon(){}
    Coupon(String code,String desc,String type,int value,int min,int max){
        this.code=code;this.description=desc;this.discountType=type;this.discountValue=value;this.minOrder=min;this.maxDiscount=max;}
}
/** Admin-managed delivery partner; DELETE deactivates instead of removing. */
@Entity @Table(name="delivery_partners")
class DeliveryPartner {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(nullable=false,length=120) String name;
    @Column(nullable=false,length=20) String phone;
    @Column(nullable=false,length=120) String area;
    @Column(length=120) String vehicle;
    @Column(nullable=false) boolean online;
    @Column(nullable=false) boolean active=true;
    @Column(name="linked_user_id") Long linkedUserId;
    @Column(nullable=false) double rating;
    @Column(nullable=false) int trips;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    @Column(name="updated_at",nullable=false) Instant updatedAt=Instant.now();
    protected DeliveryPartner(){}
}
@Entity @Table(name="orders")
class Order {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="order_code",nullable=false,unique=true,length=40) String orderCode;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(name="restaurant_id",nullable=false) Long restaurantId;
    @Column(name="restaurant_name",nullable=false,length=160) String restaurantName;
    @Column(nullable=false,length=30) String status;
    @Column(name="payment_method",nullable=false,length=20) String paymentMethod;
    @Column(name="payment_status",nullable=false,length=30) String paymentStatus;
    @Column(name="payment_ref",length=60) String paymentRef;
    @Column(name="idempotency_key",nullable=false,unique=true,length=120) String idempotencyKey;
    @Column(name="address_label",length=30) String addressLabel;
    @Column(length=120) String flat;
    @Column(length=300) String street;
    @Column(length=200) String landmark;
    @Column(length=80) String city;
    @Column(name="pin_code",length=10) String pinCode;
    @Column(name="receiver_name",length=120) String receiverName;
    @Column(name="receiver_phone",length=20) String receiverPhone;
    @Column(length=400) String instructions;
    @Column(nullable=false) boolean contactless;
    @Column(name="scheduled_at") Instant scheduledAt;
    @Column(name="coupon_code",length=30) String couponCode;
    @Column(name="item_subtotal",nullable=false) int itemSubtotal;
    @Column(name="coupon_discount",nullable=false) int couponDiscount;
    @Column(name="delivery_fee",nullable=false) int deliveryFee;
    @Column(nullable=false) int gst;
    @Column(name="platform_fee",nullable=false) int platformFee;
    @Column(nullable=false) int tip;
    @Column(nullable=false) int total;
    @Column(name="eta_minutes",nullable=false) int etaMinutes=35;
    @ManyToOne(fetch=FetchType.LAZY) @JoinColumn(name="assigned_partner_id")
    DeliveryPartner assignedPartner;
    @Column(name="assigned_at") Instant assignedAt;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    @Column(name="updated_at",nullable=false) Instant updatedAt=Instant.now();
    @OneToMany(mappedBy="order",cascade=CascadeType.ALL,orphanRemoval=true) List<OrderItem> items=new ArrayList<>();
    protected Order(){}
    String addressLine(){ return String.join(", ", java.util.stream.Stream.of(flat,street,landmark,city,pinCode)
        .filter(s->s!=null&&!s.isBlank()).toList()); }
}
@Entity @Table(name="order_items")
class OrderItem {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @ManyToOne(fetch=FetchType.LAZY,optional=false) @JoinColumn(name="order_id",nullable=false) Order order;
    @Column(name="dish_id",nullable=false) Long dishId;
    @Column(name="dish_name",nullable=false,length=160) String dishName;
    @Column(nullable=false) boolean veg;
    @Column(name="unit_price",nullable=false) int unitPrice;
    @Column(name="addon_total",nullable=false) int addonTotal;
    @Column(nullable=false,length=500) String addons="";
    @Column(name="spice_level",length=20) String spiceLevel;
    @Column(length=300) String instructions;
    @Column(nullable=false) int quantity;
    @Column(name="line_total",nullable=false) int lineTotal;
    protected OrderItem(){}
}
/** Outbox-style status history: Phase 4 tracking/notification consume unpublished rows (Kafka in production). */
@Entity @Table(name="order_status_events")
class OrderStatusEvent {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @ManyToOne(fetch=FetchType.LAZY,optional=false) @JoinColumn(name="order_id",nullable=false) Order order;
    @Column(name="from_status",length=30) String fromStatus;
    @Column(name="to_status",nullable=false,length=30) String toStatus;
    @Column(length=300) String note;
    @Column(nullable=false) boolean published;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected OrderStatusEvent(){}
    OrderStatusEvent(Order o,String from,String to,String note){order=o;fromStatus=from;toStatus=to;this.note=note;}
}
