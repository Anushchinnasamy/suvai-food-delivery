package com.suvai.notification;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import java.util.*;
interface NotificationRepository extends JpaRepository<Notification,Long> {
    List<Notification> findByUserIdOrderByCreatedAtDesc(Long userId);
    long countByUserIdAndReadFalse(Long userId);
    boolean existsByUserId(Long userId);
    @Modifying @Query("update Notification n set n.read=true where n.userId=:u and n.read=false")
    int markAllRead(@Param("u") Long userId);
}
