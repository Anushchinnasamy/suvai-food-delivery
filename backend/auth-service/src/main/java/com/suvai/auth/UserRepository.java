package com.suvai.auth;

import com.suvai.common.security.Role;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface UserRepository extends JpaRepository<UserAccount, Long> {
    Optional<UserAccount> findByMobile(String mobile);
    Optional<UserAccount> findByEmailIgnoreCase(String email);
    boolean existsByMobile(String mobile);
    boolean existsByEmailIgnoreCase(String email);
    boolean existsByReferralCode(String referralCode);
    Optional<UserAccount> findByReferralCode(String referralCode);

    // Partner accounts (username login, admin partner management).
    Optional<UserAccount> findByUsernameIgnoreCase(String username);
    boolean existsByUsernameIgnoreCase(String username);
    List<UserAccount> findByRoleNotOrderByCreatedAtDesc(Role role);
    boolean existsByRole(Role role);

    // Admin user management (all roles, newest first).
    List<UserAccount> findAllByOrderByCreatedAtDesc();
    List<UserAccount> findByRoleOrderByCreatedAtDesc(Role role);
    long countByRoleAndEnabledTrue(Role role);
}
