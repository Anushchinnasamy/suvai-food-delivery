package com.suvai.order;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.*;
interface CouponRepository extends JpaRepository<Coupon,Long> {
    Optional<Coupon> findByCodeIgnoreCase(String code);
    List<Coupon> findByActiveTrueOrderByMinOrderAsc();
}
interface OrderRepository extends JpaRepository<Order,Long> {
    Optional<Order> findByIdempotencyKey(String key);
    Optional<Order> findByOrderCode(String code);
    List<Order> findByUserIdOrderByCreatedAtDesc(Long userId);
    List<Order> findByRestaurantIdOrderByCreatedAtDesc(Long restaurantId);
    @Query("select o from Order o where o.assignedPartner.id = :partnerId"
        +" order by o.createdAt desc")
    List<Order> findByAssignedPartnerIdOrderByCreatedAtDesc(@Param("partnerId") Long partnerId);
    List<Order> findByStatusIn(List<String> statuses);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select o from Order o where o.status in :statuses order by o.updatedAt asc")
    List<Order> findByStatusInForUpdate(@Param("statuses") List<String> statuses);
    /** Row lock for the delivery claim, so two riders cannot both win. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select o from Order o where o.orderCode = :code")
    Optional<Order> findByOrderCodeForUpdate(@Param("code") String code);
}
interface DeliveryPartnerRepository extends JpaRepository<DeliveryPartner,Long> {
    Optional<DeliveryPartner> findFirstByLinkedUserIdOrderByIdAsc(Long linkedUserId);
}
interface OrderStatusEventRepository extends JpaRepository<OrderStatusEvent,Long> {
    List<OrderStatusEvent> findByOrderIdOrderByCreatedAtAsc(Long orderId);
}
