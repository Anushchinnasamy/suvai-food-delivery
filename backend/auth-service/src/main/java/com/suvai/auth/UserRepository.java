package com.suvai.auth;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface UserRepository extends JpaRepository<UserAccount, Long> {
    Optional<UserAccount> findByMobile(String mobile);
    Optional<UserAccount> findByEmailIgnoreCase(String email);
    boolean existsByMobile(String mobile);
    boolean existsByEmailIgnoreCase(String email);
    boolean existsByReferralCode(String referralCode);
    Optional<UserAccount> findByReferralCode(String referralCode);
}
