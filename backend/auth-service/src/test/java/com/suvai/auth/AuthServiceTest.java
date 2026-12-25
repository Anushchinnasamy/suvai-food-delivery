package com.suvai.auth;

import com.suvai.common.error.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * Unit tests with mocked repositories — no database needed to run them
 * (the service itself uses PostgreSQL; see README).
 */
@ExtendWith(MockitoExtension.class)
class AuthServiceTest {

    @Mock
    UserRepository users;
    @Mock
    OtpRepository otps;
    @Mock
    RefreshTokenRepository refreshTokens;

    AuthService auth;
    AtomicReference<UserAccount> savedUser = new AtomicReference<>();
    AtomicReference<OtpChallenge> savedOtp = new AtomicReference<>();
    AtomicReference<RefreshToken> savedRefresh = new AtomicReference<>();

    @BeforeEach
    void setUp() {
        JwtService jwt = new JwtService("test-secret-test-secret-test-secret-1234", 15);
        auth = new AuthService(users, otps, refreshTokens, jwt, 5, 5, true, 30);
        lenient().when(users.save(any())).thenAnswer(inv -> {
            savedUser.set(inv.getArgument(0));
            return inv.getArgument(0);
        });
        lenient().when(otps.save(any())).thenAnswer(inv -> {
            savedOtp.set(inv.getArgument(0));
            return inv.getArgument(0);
        });
        lenient().when(refreshTokens.save(any())).thenAnswer(inv -> {
            savedRefresh.set(inv.getArgument(0));
            return inv.getArgument(0);
        });
    }

    @Test
    void registerThenOtpLoginFlow() {
        when(users.existsByMobile("+919876543210")).thenReturn(false);
        when(users.existsByEmailIgnoreCase("anush@example.com")).thenReturn(false);
        when(users.existsByReferralCode(any())).thenReturn(false);

        AuthService.OtpIssued issued = auth.register(
                "Anush", "Anush@Example.com", "9876543210", null, "secret123");
        assertTrue(issued.demo());
        assertNotNull(issued.demoOtp());
        assertEquals(6, issued.demoOtp().length());
        assertNotNull(savedUser.get().getReferralCode());

        when(otps.findFirstByMobileAndConsumedFalseOrderByCreatedAtDesc("+919876543210"))
                .thenReturn(Optional.of(savedOtp.get()));
        when(users.findByMobile("+919876543210")).thenReturn(Optional.of(savedUser.get()));

        AuthService.AuthTokens tokens = auth.verifyOtp("9876543210", issued.demoOtp());
        assertNotNull(tokens.accessToken());
        assertEquals(3, tokens.accessToken().split("\\.").length);
        assertNotNull(tokens.refreshToken());
        assertTrue(savedUser.get().isVerified());
        assertEquals("CUSTOMER", tokens.user().role());
    }

    @Test
    void duplicateMobileRejected() {
        when(users.existsByMobile("+919876543210")).thenReturn(true);
        ApiException ex = assertThrows(ApiException.class, () -> auth.register(
                "Anush", "a@example.com", "9876543210", null, null));
        assertEquals(409, ex.httpStatus());
    }

    @Test
    void wrongOtpRejectedAndAttemptCounted() {
        OtpChallenge challenge = new OtpChallenge("+919876543210",
                Hashes.sha256("123456"), "LOGIN", Instant.now().plusSeconds(300));
        when(otps.findFirstByMobileAndConsumedFalseOrderByCreatedAtDesc("+919876543210"))
                .thenReturn(Optional.of(challenge));
        ApiException ex = assertThrows(ApiException.class,
                () -> auth.verifyOtp("9876543210", "000000"));
        assertEquals(401, ex.httpStatus());
        assertEquals(1, challenge.getAttempts());
    }

    @Test
    void refreshRotatesAndReuseRevokesFamily() {
        UserAccount user = new UserAccount("Anush", "a@example.com", "+919876543210",
                null, "ANUSH1234", null);
        String raw = "raw-refresh-token-value";
        RefreshToken stored = new RefreshToken(1L, "family-1", Hashes.sha256(raw),
                Instant.now().plusSeconds(86400));
        when(refreshTokens.findByTokenHash(Hashes.sha256(raw))).thenReturn(Optional.of(stored));
        when(users.findById(1L)).thenReturn(Optional.of(user));

        AuthService.AuthTokens rotated = auth.refresh(raw);
        assertNotEquals(raw, rotated.refreshToken());
        assertTrue(stored.isRevoked());
        assertNotNull(stored.getReplacedBy());

        // Presenting the old token again = reuse -> family revoked, 401.
        assertThrows(ApiException.class, () -> auth.refresh(raw));
        verify(refreshTokens).revokeFamily("family-1");
    }

    @Test
    void passwordLoginWorksAndWrongPasswordFails() {
        when(users.existsByMobile("+919876543210")).thenReturn(false);
        when(users.existsByEmailIgnoreCase("a@example.com")).thenReturn(false);
        when(users.existsByReferralCode(any())).thenReturn(false);
        auth.register("Anush", "a@example.com", "9876543210", null, "secret123");
        when(users.findByMobile("+919876543210")).thenReturn(Optional.of(savedUser.get()));

        assertNotNull(auth.loginWithPassword("9876543210", "secret123").accessToken());
        assertThrows(ApiException.class, () -> auth.loginWithPassword("9876543210", "wrong-pass"));
    }

    @Test
    void updateInternalUserEditsNameAndEmailWithUniqueness() {
        UserAccount me = new UserAccount("Anush", "old@example.com", "+919876543210", null, "ANUSH1", null);
        UserAccount other = new UserAccount("Other", "taken@example.com", "+919876543211", null, "OTHER1", null);
        // ids are generated by JPA in prod; set via reflection for the unit test
        try {
            var idField = UserAccount.class.getDeclaredField("id");
            idField.setAccessible(true);
            idField.set(me, 7L);
            idField.set(other, 8L);
        } catch (Exception e) { throw new RuntimeException(e); }
        when(users.findById(7L)).thenReturn(Optional.of(me));
        when(users.findByEmailIgnoreCase("new@example.com")).thenReturn(Optional.empty());
        var updated = auth.updateInternalUser(7L, "Anush C", "New@Example.com");
        assertEquals("Anush C", updated.name());
        assertEquals("new@example.com", updated.email()); // normalized lowercase

        // keeping own email is fine, taking another account's email conflicts
        when(users.findByEmailIgnoreCase("new@example.com")).thenReturn(Optional.of(me));
        assertEquals("new@example.com", auth.updateInternalUser(7L, "Anush C", "new@example.com").email());
        when(users.findByEmailIgnoreCase("taken@example.com")).thenReturn(Optional.of(other));
        ApiException ex = assertThrows(ApiException.class,
                () -> auth.updateInternalUser(7L, "Anush C", "taken@example.com"));
        assertEquals(409, ex.httpStatus());
        // invalid email rejected
        assertThrows(ApiException.class, () -> auth.updateInternalUser(7L, "Anush C", "not-an-email"));
    }
}
