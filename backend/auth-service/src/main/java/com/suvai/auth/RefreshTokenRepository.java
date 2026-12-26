package com.suvai.auth;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface RefreshTokenRepository extends JpaRepository<RefreshToken, Long> {
    Optional<RefreshToken> findByTokenHash(String tokenHash);

    @Modifying
    @Query("update RefreshToken t set t.revoked = true where t.familyId = :familyId")
    int revokeFamily(@Param("familyId") String familyId);

    /** Revokes every live refresh token of a user (all session families). */
    @Modifying
    @Query("update RefreshToken t set t.revoked = true "
            + "where t.userId = :userId and t.revoked = false")
    int revokeAllForUser(@Param("userId") Long userId);
}
