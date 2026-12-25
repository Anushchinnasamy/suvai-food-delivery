package com.suvai.auth;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface OtpRepository extends JpaRepository<OtpChallenge, Long> {
    Optional<OtpChallenge> findFirstByMobileAndConsumedFalseOrderByCreatedAtDesc(String mobile);
}
