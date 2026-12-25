package com.suvai.profile;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.*;
interface ProfileAccountRepository extends JpaRepository<ProfileAccount,Long> {
    Optional<ProfileAccount> findByReferralCode(String code);
}
interface AddressRepository extends JpaRepository<Address,Long> {
    List<Address> findByUserIdOrderByIsDefaultDescIdAsc(Long userId);
}
interface FavouriteRepository extends JpaRepository<Favourite,Long> {
    List<Favourite> findByUserIdOrderByCreatedAtDesc(Long userId);
    Optional<Favourite> findByUserIdAndRestaurantId(Long userId,Long restaurantId);
    void deleteByUserIdAndRestaurantId(Long userId,Long restaurantId);
}
interface WalletTransactionRepository extends JpaRepository<WalletTransaction,Long> {
    List<WalletTransaction> findByUserIdOrderByCreatedAtDescIdDesc(Long userId);
    Optional<WalletTransaction> findByIdempotencyKey(String key);
}
interface ReferralRewardRepository extends JpaRepository<ReferralReward,Long> {
    boolean existsByReferredUserId(Long referredUserId);
    List<ReferralReward> findByReferrerUserIdOrderByCreatedAtDesc(Long referrerUserId);
}
interface LoyaltyTransactionRepository extends JpaRepository<LoyaltyTransaction,Long> {
    boolean existsByOrderId(String orderId);
    List<LoyaltyTransaction> findByUserIdOrderByCreatedAtDesc(Long userId);
}
interface UserSettingsRepository extends JpaRepository<UserSettings,Long> {}
interface HelpRequestRepository extends JpaRepository<HelpRequest,Long> {
    List<HelpRequest> findByUserIdOrderByCreatedAtDesc(Long userId);
}
interface SavedPaymentMethodRepository extends JpaRepository<SavedPaymentMethod,Long> {
    List<SavedPaymentMethod> findByUserIdOrderByIsDefaultDescCreatedAtDesc(Long userId);
}
