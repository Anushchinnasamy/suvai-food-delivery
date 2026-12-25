package com.suvai.payment;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.*;
interface PaymentRepository extends JpaRepository<Payment,Long> {
    Optional<Payment> findByIdempotencyKey(String key);
    List<Payment> findByOrderIdOrderByIdDesc(String orderId);
    Optional<Payment> findByRazorpayOrderId(String razorpayOrderId);
    Optional<Payment> findByRazorpayPaymentId(String razorpayPaymentId);
}
