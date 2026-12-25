package com.suvai.tracking;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.*;
interface TrackingRecordRepository extends JpaRepository<TrackingRecord,Long> {
    Optional<TrackingRecord> findByOrderCode(String orderCode);
}
interface TrackingEventRepository extends JpaRepository<TrackingEvent,Long> {
    List<TrackingEvent> findByOrderCodeOrderByCreatedAtAsc(String orderCode);
    void deleteByOrderCode(String orderCode);
}
