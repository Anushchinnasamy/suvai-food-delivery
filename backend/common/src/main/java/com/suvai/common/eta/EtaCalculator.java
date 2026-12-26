package com.suvai.common.eta;
import java.time.Duration;
import java.time.Instant;
import java.util.List;

/**
 * Dynamic order ETA shared by order-service and tracking-service.
 *
 * The stored etaMinutes is the promise made at placement. The revised
 * ETA is recalculated on every read from the current status and how
 * long the order has been in that status. Each status has a minimum
 * remaining time (the time still needed for the remaining steps plus
 * a small buffer), so once a step overruns, etaAt keeps moving
 * forward with the clock instead of staying at the original promise.
 * In particular WAITING_PARTNER_ASSIGNMENT never counts below the
 * assignment buffer + delivery time: its ETA keeps pushing until a
 * partner is actually assigned. NEARBY likewise holds a small floor
 * and keeps pushing until the assigned partner confirms delivery
 * with the customer's OTP — it never counts down to delivered.
 */
public final class EtaCalculator {
    private EtaCalculator() {}

    public record Estimate(int etaMinutes, int originalEtaMinutes,
                           Instant originalEtaAt, Instant etaAt,
                           Instant etaUpdatedAt, boolean delayed,
                           int delayMinutes) {}

    private static final List<String> FLOW = List.of(
        "PLACED", "ACCEPTED", "PREPARING", "WAITING_PARTNER_ASSIGNMENT",
        "PARTNER_ASSIGNED", "PICKED_UP", "ON_THE_WAY", "NEARBY", "DELIVERED");
    /** Base remaining minutes at entry to each step (35-minute promise). */
    private static final int[] BASE_REMAINING = {35, 32, 25, 20, 18, 14, 10, 4, 0};
    /** Minimum remaining minutes while stuck in each step. */
    private static final int[] FLOOR_REMAINING = {34, 27, 22, 20, 16, 12, 6, 2, 0};
    private static final double REFERENCE_MINUTES = 35.0;

    public static Estimate estimate(String status, int originalEtaMinutes,
                                    Instant createdAt, Instant scheduledAt,
                                    Instant statusSince, Instant now) {
        int original = originalEtaMinutes > 0 ? originalEtaMinutes : 35;
        Instant created = createdAt != null ? createdAt : now;
        Instant start = scheduledAt != null && scheduledAt.isAfter(created)
            ? scheduledAt : created;
        Instant originalEtaAt = start.plus(Duration.ofMinutes(original));
        String effective = status == null ? "PLACED" : status;
        if ("CANCELLED".equals(effective)) {
            return new Estimate(0, original, originalEtaAt, originalEtaAt, now, false, 0);
        }
        if ("DELIVERED".equals(effective)) {
            Instant deliveredAt = statusSince != null ? statusSince : now;
            long lateSeconds = Duration.between(originalEtaAt, deliveredAt).getSeconds();
            boolean delayed = lateSeconds > 60;
            return new Estimate(0, original, originalEtaAt, deliveredAt, now,
                delayed, delayed ? (int) Math.ceil(lateSeconds / 60.0) : 0);
        }
        int idx = FLOW.indexOf(effective);
        if (idx < 0) idx = 0; // PAYMENT_PENDING and friends behave like PLACED
        double scale = original / REFERENCE_MINUTES;
        double base = BASE_REMAINING[idx] * scale;
        double floor = FLOOR_REMAINING[idx] * scale;
        Instant since = statusSince != null ? statusSince : created;
        double elapsedMinutes = Math.max(0,
            Duration.between(since, now).getSeconds() / 60.0);
        double remaining = Math.max(floor, base - elapsedMinutes);
        if (now.isBefore(start)) {
            // Scheduled order: never promise earlier than the slot + ETA.
            remaining = Math.max(remaining,
                Duration.between(now, originalEtaAt).getSeconds() / 60.0);
        }
        Instant etaAt = now.plusSeconds(Math.round(remaining * 60));
        long lateSeconds = Duration.between(originalEtaAt, etaAt).getSeconds();
        boolean delayed = lateSeconds > 60;
        return new Estimate((int) Math.ceil(remaining), original, originalEtaAt,
            etaAt, now, delayed,
            delayed ? (int) Math.ceil(lateSeconds / 60.0) : 0);
    }
}
