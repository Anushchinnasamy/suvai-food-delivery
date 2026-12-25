package com.suvai.notification;
import jakarta.persistence.*;
import java.time.Instant;
@Entity @Table(name="notifications")
class Notification {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="user_id",nullable=false) Long userId;
    @Column(nullable=false,length=40) String type;
    @Column(nullable=false,length=160) String title;
    @Column(nullable=false,length=500) String body;
    @Column(name="order_id",length=40) String orderId;
    @Column(name="is_read",nullable=false) boolean read;
    @Column(name="created_at",nullable=false) Instant createdAt=Instant.now();
    protected Notification(){}
    Notification(Long userId,String type,String title,String body,String orderId){
        this.userId=userId;this.type=type;this.title=title;this.body=body;this.orderId=orderId;}
}
