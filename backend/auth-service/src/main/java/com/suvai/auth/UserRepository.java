package com.suvai.auth;

import com.suvai.common.security.Role;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface UserRepository extends JpaRepository<UserAccount, Long> {
    Optional<UserAccount> findByMobile(String mobile);

    /** Row lock for the internal rider-link backfill (race-safe). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from UserAccount u where u.id = :id")
    Optional<UserAccount> findByIdForUpdate(@Param("id") Long id);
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
