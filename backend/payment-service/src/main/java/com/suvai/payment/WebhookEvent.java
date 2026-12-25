package com.suvai.payment;
import jakarta.persistence.*;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.Instant;
import java.util.Optional;
/** Processed Razorpay webhook events, for idempotent replay handling. */
@Entity @Table(name="payment_webhook_events")
class WebhookEvent {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="event_id",nullable=false,unique=true,length=80) String eventId;
    @Column(name="event_type",nullable=false,length=60) String eventType;
    @Column(name="order_id",length=40) String orderId;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected WebhookEvent(){}
    WebhookEvent(String eventId,String eventType,String orderId){
        this.eventId=eventId;this.eventType=eventType;this.orderId=orderId;}
}
interface WebhookEventRepository extends JpaRepository<WebhookEvent,Long> {
    Optional<WebhookEvent> findByEventId(String eventId);
}
