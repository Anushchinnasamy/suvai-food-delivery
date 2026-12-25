package com.suvai.profile;
import jakarta.persistence.*;
import java.time.Instant;
@Entity @Table(name="profile_accounts")
class ProfileAccount {
    @Id @Column(name="user_id") Long userId;
    @Column(name="display_name",length=120) String displayName;
    @Column(name="referral_code",unique=true,length=20) String referralCode;
    @Column(name="referred_by_code",length=20) String referredByCode;
    @Column(name="wallet_balance",nullable=false) int walletBalance;
    @Column(name="loyalty_points",nullable=false) int loyaltyPoints;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected ProfileAccount(){}
    ProfileAccount(Long userId){this.userId=userId;}
}
@Entity @Table(name="addresses")
class Address {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(nullable=false,length=30) String label;
    @Column(nullable=false,length=120) String flat;
    @Column(nullable=false,length=300) String street;
    @Column(length=200) String landmark;
    @Column(nullable=false,length=80) String city="Chennai";
    @Column(name="pin_code",length=10) String pinCode;
    @Column(name="receiver_name",length=120) String receiverName;
    @Column(name="receiver_phone",length=20) String receiverPhone;
    @Column(name="is_default",nullable=false) boolean isDefault;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected Address(){}
}
@Entity @Table(name="favourites")
class Favourite {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(name="restaurant_id",nullable=false) Long restaurantId;
    @Column(name="restaurant_name",length=160) String restaurantName;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected Favourite(){}
    Favourite(Long u,Long r,String n){userId=u;restaurantId=r;restaurantName=n;}
}
@Entity @Table(name="wallet_transactions")
class WalletTransaction {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(nullable=false,length=20) String type; // CREDIT, DEBIT
    @Column(nullable=false) int amount; // signed: + credit, - debit
    @Column(name="balance_after",nullable=false) int balanceAfter;
    @Column(nullable=false,length=200) String reason;
    @Column(name="order_id",length=40) String orderId;
    @Column(name="idempotency_key",unique=true,length=120) String idempotencyKey;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected WalletTransaction(){}
}
@Entity @Table(name="referral_rewards")
class ReferralReward {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="referrer_user_id",nullable=false) Long referrerUserId;
    @Column(name="referred_user_id",nullable=false,unique=true) Long referredUserId;
    @Column(nullable=false) int amount;
    @Column(name="order_id",length=40) String orderId;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected ReferralReward(){}
}
@Entity @Table(name="loyalty_transactions")
class LoyaltyTransaction {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(nullable=false) int points;
    @Column(nullable=false,length=200) String reason;
    @Column(name="order_id",unique=true,length=40) String orderId;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected LoyaltyTransaction(){}
}
@Entity @Table(name="user_settings")
class UserSettings {
    @Id @Column(name="user_id") Long userId;
    @Column(name="notifications_enabled",nullable=false) boolean notificationsEnabled=true;
    @Column(name="veg_only",nullable=false) boolean vegOnly;
    @Column(nullable=false,length=20) String language="en";
    protected UserSettings(){}
    UserSettings(Long u){userId=u;}
}
@Entity @Table(name="help_requests")
class HelpRequest {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(nullable=false,length=60) String category;
    @Column(nullable=false,length=1000) String message;
    @Column(name="order_id",length=40) String orderId;
    @Column(nullable=false,length=20) String status="OPEN";
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected HelpRequest(){}
}
@Entity @Table(name="saved_payment_methods")
class SavedPaymentMethod {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(nullable=false,length=20) String type; // UPI, CARD
    @Column(nullable=false,length=80) String label;
    @Column(name="detail_masked",nullable=false,length=120) String detailMasked; // never store full detail
    @Column(name="is_default",nullable=false) boolean isDefault;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected SavedPaymentMethod(){}
}
