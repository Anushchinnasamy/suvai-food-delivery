package com.suvai.cart;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;
interface CartRepository extends JpaRepository<Cart,Long> { Optional<Cart> findByUserId(Long userId); }
interface CartItemRepository extends JpaRepository<CartItem,Long> {}
interface GroupOrderRepository extends JpaRepository<GroupOrder,Long> {
    Optional<GroupOrder> findByCodeIgnoreCase(String code);
    Optional<GroupOrder> findByOrderCode(String orderCode);
    boolean existsByCodeIgnoreCase(String code);
}
interface GroupMemberRepository extends JpaRepository<GroupMember,Long> {}
interface GroupItemRepository extends JpaRepository<GroupItem,Long> {}
