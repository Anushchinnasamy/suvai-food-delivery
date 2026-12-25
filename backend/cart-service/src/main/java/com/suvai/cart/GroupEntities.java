package com.suvai.cart;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
enum GroupStatus { OPEN, LOCKED, ORDERED, CANCELLED }
@Entity @Table(name="group_orders")
class GroupOrder {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(nullable=false,unique=true,length=6) String code;
    @Column(name="host_user_id",nullable=false) Long hostUserId;
    @Column(name="host_name",nullable=false,length=80) String hostName;
    @Column(name="restaurant_id") Long restaurantId;
    @Enumerated(EnumType.STRING) @Column(nullable=false,length=20) GroupStatus status=GroupStatus.OPEN;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    @Column(name="order_code",length=40) String orderCode;
    @Column(name="ordered_at") Instant orderedAt;
    @OneToMany(mappedBy="group",cascade=CascadeType.ALL,orphanRemoval=true)
    @OrderBy("joinedAt ASC") List<GroupMember> members=new ArrayList<>();
    @OneToMany(mappedBy="group",cascade=CascadeType.ALL,orphanRemoval=true)
    @OrderBy("addedAt ASC") List<GroupItem> items=new ArrayList<>();
    protected GroupOrder(){}
}
@Entity @Table(name="group_members",uniqueConstraints=@UniqueConstraint(columnNames={"group_id","user_id"}))
class GroupMember {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @ManyToOne(fetch=FetchType.LAZY,optional=false) @JoinColumn(name="group_id",nullable=false) GroupOrder group;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(name="display_name",nullable=false,length=80) String displayName;
    @Column(name="joined_at",nullable=false) Instant joinedAt=Instant.now();
    protected GroupMember(){}
}
@Entity @Table(name="group_items")
class GroupItem {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @ManyToOne(fetch=FetchType.LAZY,optional=false) @JoinColumn(name="group_id",nullable=false) GroupOrder group;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(name="dish_id",nullable=false) Long dishId;
    @Column(name="dish_name",nullable=false,length=160) String dishName;
    @Column(name="restaurant_id",nullable=false) Long restaurantId;
    @Column(name="restaurant_name",nullable=false,length=160) String restaurantName;
    @Column(name="unit_price",nullable=false) int unitPrice;
    @Column(nullable=false) int quantity;
    @Column(name="added_at",nullable=false) Instant addedAt=Instant.now();
    protected GroupItem(){}
    int lineTotal(){ return unitPrice*quantity; }
}
