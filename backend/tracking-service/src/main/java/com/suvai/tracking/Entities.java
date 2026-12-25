package com.suvai.tracking;
import jakarta.persistence.*;
import java.time.Instant;
@Entity @Table(name="tracking_records")
class TrackingRecord {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="order_code",nullable=false,unique=true,length=40) String orderCode;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(name="restaurant_id") Long restaurantId;
    @Column(name="restaurant_name",length=160) String restaurantName;
    @Column(nullable=false,length=30) String status;
    @Column(name="delivery_otp",nullable=false,length=6) String deliveryOtp;
    @Column(name="total_distance_km",nullable=false) double totalDistanceKm=3.2;
    @Column(name="partner_name",length=80) String partnerName;
    @Column(name="partner_rating") Double partnerRating;
    @Column(name="partner_trips") Integer partnerTrips;
    @Column(name="partner_vehicle",length=60) String partnerVehicle;
    @Column(name="partner_phone",length=20) String partnerPhone;
    @Column(name="food_rating") Integer foodRating;
    @Column(name="partner_rating_given") Integer partnerRatingGiven;
    @Column(name="rating_comment",length=500) String ratingComment;
    @Column(name="tip_added",nullable=false) int tipAdded;
    @Column(name="order_created_at") Instant orderCreatedAt;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    @Column(name="updated_at",nullable=false) Instant updatedAt=Instant.now();
    protected TrackingRecord(){}
}
@Entity @Table(name="tracking_events")
class TrackingEvent {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="order_code",nullable=false,length=40) String orderCode;
    @Column(nullable=false,length=30) String status;
    @Column(length=300) String note;
    @Column(name="created_at",nullable=false) Instant createdAt;
    protected TrackingEvent(){}
    TrackingEvent(String code,String status,String note,Instant at){
        orderCode=code;this.status=status;this.note=note;createdAt=at;}
}
