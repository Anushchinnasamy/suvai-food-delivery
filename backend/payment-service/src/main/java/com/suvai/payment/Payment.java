package com.suvai.payment;
import jakarta.persistence.*;
import java.time.Instant;
@Entity @Table(name="payments")
class Payment {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="order_id",nullable=false,length=40) String orderId;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(nullable=false) int amount;
    @Column(nullable=false,length=20) String method;
    @Column(nullable=false,length=20) String status; // PENDING, SUCCESS, DECLINED, REFUNDED, PARTIALLY_REFUNDED, COD_PENDING
    @Column(name="gateway_ref",nullable=false,length=60) String gatewayRef;
    @Column(name="idempotency_key",nullable=false,unique=true,length=120) String idempotencyKey;
    @Column(name="detail_masked",length=120) String detailMasked;
    @Column(name="failure_reason",length=200) String failureReason;
    @Column(name="refunded_amount",nullable=false) int refundedAmount;
    @Column(nullable=false,length=20) String provider="simulated"; // simulated | razorpay
    @Column(name="razorpay_order_id",length=60) String razorpayOrderId;
    @Column(name="razorpay_payment_id",length=60) String razorpayPaymentId;
    @Column(name="razorpay_refund_id",length=60) String razorpayRefundId;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    @Column(name="updated_at",nullable=false) Instant updatedAt=Instant.now();
    protected Payment(){}
}
