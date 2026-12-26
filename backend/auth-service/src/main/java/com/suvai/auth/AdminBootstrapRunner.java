package com.suvai.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

import java.util.Locale;

/**
 * Creates the first ADMIN account from the ADMIN_USERNAME /
 * ADMIN_TEMP_PASSWORD environment variables, only when both are set and
 * no ADMIN exists yet. The password is a temporary one (must be changed
 * on first login, expires after 48 hours) and is never logged. Once an
 * admin exists this is a no-op, so the variables can stay set or be
 * removed; removing them after bootstrap is recommended.
 */
@Component
public class AdminBootstrapRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(AdminBootstrapRunner.class);

    private final PartnerAccountService partners;
    private final String username;
    private final String temporaryPassword;

    public AdminBootstrapRunner(PartnerAccountService partners,
                                @Value("${suvai.auth.admin-bootstrap.username:}")
                                String username,
                                @Value("${suvai.auth.admin-bootstrap.temp-password:}")
                                String temporaryPassword) {
        this.partners = partners;
        this.username = username;
        this.temporaryPassword = temporaryPassword;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (username == null || username.isBlank()
                || temporaryPassword == null || temporaryPassword.isBlank()) {
            return;
        }
        try {
            if (partners.bootstrapAdminIfNeeded(username.trim(), temporaryPassword)) {
                log.info("Bootstrapped first admin account for username '{}'; "
                        + "the temporary password must be changed on first login",
                        username.trim().toLowerCase(Locale.ROOT));
            }
        } catch (RuntimeException e) {
            // Never fail startup (or log the password) over bootstrap:
            // surface the reason so the operator can fix the env vars.
            log.error("Admin bootstrap skipped: {}", e.getMessage());
        }
    }
}
