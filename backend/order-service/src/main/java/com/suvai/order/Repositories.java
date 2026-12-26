package com.suvai.order;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.*;
interface CouponRepository extends JpaRepository<Coupon,Long> {
    Optional<Coupon> findByCodeIgnoreCase(String code);
    List<Coupon> findByActiveTrueOrderByMinOrderAsc();
}
interface OrderRepository extends JpaRepository<Order,Long> {
    Optional<Order> findByIdempotencyKey(String key);
    Optional<Order> findByOrderCode(String code);
    List<Order> findByUserIdOrderByCreatedAtDesc(Long userId);
    List<Order> findByStatusIn(List<String> statuses);
}
interface DeliveryPartnerRepository extends JpaRepository<DeliveryPartner,Long> {
}
interface OrderStatusEventRepository extends JpaRepository<OrderStatusEvent,Long> {
    List<OrderStatusEvent> findByOrderIdOrderByCreatedAtAsc(Long orderId);
}
