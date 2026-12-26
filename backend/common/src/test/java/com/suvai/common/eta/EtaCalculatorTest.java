package com.suvai.common.eta;
import org.junit.jupiter.api.Test;
import java.time.Instant;
import static org.junit.jupiter.api.Assertions.*;

class EtaCalculatorTest {
    private final Instant t0 = Instant.parse("2026-12-26T04:00:00Z");

    @Test void onTimeEtaCountsDown() {
        var placed = EtaCalculator.estimate("PLACED", 35, t0, null, t0, t0);
        assertEquals(35, placed.etaMinutes());
        assertEquals(t0.plusSeconds(35 * 60), placed.etaAt());
        assertFalse(placed.delayed());
        var preparing = EtaCalculator.estimate("PREPARING", 35, t0, null,
            t0.plusSeconds(5 * 60), t0.plusSeconds(7 * 60));
        assertEquals(23, preparing.etaMinutes());
        assertFalse(preparing.delayed());
    }

    @Test void waitingAssignmentEtaKeepsPushing() {
        Instant waitingSince = t0.plusSeconds(15 * 60);
        var first = EtaCalculator.estimate("WAITING_PARTNER_ASSIGNMENT", 35,
            t0, null, waitingSince, waitingSince);
        var later = EtaCalculator.estimate("WAITING_PARTNER_ASSIGNMENT", 35,
            t0, null, waitingSince, waitingSince.plusSeconds(10 * 60));
        // Remaining time holds at the floor while the clock ETA moves.
        assertEquals(20, first.etaMinutes());
        assertEquals(20, later.etaMinutes());
        assertEquals(first.etaAt().plusSeconds(10 * 60), later.etaAt());
        assertTrue(later.delayed());
        assertEquals(10, later.delayMinutes());
        assertEquals(t0.plusSeconds(35 * 60), later.originalEtaAt());
    }

    @Test void overdueStepsExtendEta() {
        // Preparing for 30 minutes: ETA is now + floor, well past promise.
        var prep = EtaCalculator.estimate("PREPARING", 35, t0, null,
            t0.plusSeconds(5 * 60), t0.plusSeconds(35 * 60));
        assertEquals(22, prep.etaMinutes());
        assertTrue(prep.delayed());
        assertEquals(22, prep.delayMinutes());
        // On the way for 20 minutes still keeps a realistic remainder.
        var onWay = EtaCalculator.estimate("ON_THE_WAY", 35, t0, null,
            t0.plusSeconds(25 * 60), t0.plusSeconds(45 * 60));
        assertEquals(6, onWay.etaMinutes());
        assertTrue(onWay.delayed());
        assertEquals(16, onWay.delayMinutes());
        // Nearby overdue keeps 2 minutes and pushes.
        var nearby = EtaCalculator.estimate("NEARBY", 35, t0, null,
            t0.plusSeconds(31 * 60), t0.plusSeconds(40 * 60));
        assertEquals(2, nearby.etaMinutes());
        assertEquals(t0.plusSeconds(42 * 60), nearby.etaAt());
    }

    @Test void assignedAfterWaitRecalculatesFromAssignment() {
        Instant assignedAt = t0.plusSeconds(40 * 60);
        var assigned = EtaCalculator.estimate("PARTNER_ASSIGNED", 35, t0, null,
            assignedAt, assignedAt.plusSeconds(60));
        assertEquals(17, assigned.etaMinutes());
        assertTrue(assigned.delayed());
        assertEquals(23, assigned.delayMinutes());
    }

    @Test void scheduledAndDelivered() {
        Instant slot = t0.plusSeconds(60 * 60);
        var scheduled = EtaCalculator.estimate("PLACED", 35, t0, slot, t0, t0);
        assertEquals(95, scheduled.etaMinutes());
        assertEquals(slot.plusSeconds(35 * 60), scheduled.etaAt());
        assertFalse(scheduled.delayed());
        var deliveredLate = EtaCalculator.estimate("DELIVERED", 35, t0, null,
            t0.plusSeconds(50 * 60), t0.plusSeconds(55 * 60));
        assertEquals(0, deliveredLate.etaMinutes());
        assertTrue(deliveredLate.delayed());
        assertEquals(15, deliveredLate.delayMinutes());
    }
}
