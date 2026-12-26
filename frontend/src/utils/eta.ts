/**
 * Live ETA display derivation. The backend recalculates etaAt on every
 * read; between reads this keeps the displayed arrival honest: the
 * countdown ticks down, but never below the minimum time still needed
 * for the remaining steps, so a delayed/waiting order's arrival clock
 * keeps moving forward instead of freezing at the original promise.
 */
export interface EtaFields {
  etaMinutes: number;
  originalEtaMinutes?: number;
  originalEtaAt?: string | null;
  etaAt?: string | null;
  etaUpdatedAt?: string | null;
  delayed?: boolean;
  delayMinutes?: number;
  createdAt?: string;
  orderCreatedAt?: string;
  status: string;
}

const FLOOR_MINUTES: Record<string, number> = {
  PLACED: 34, PAYMENT_PENDING: 34, ACCEPTED: 27, PREPARING: 22,
  WAITING_PARTNER_ASSIGNMENT: 20, PARTNER_ASSIGNED: 16, PICKED_UP: 12,
  ON_THE_WAY: 6, NEARBY: 2, DELIVERED: 0, CANCELLED: 0,
};

export interface LiveEta {
  etaAt: Date;
  originalEtaAt: Date | null;
  etaMinutes: number;
  delayed: boolean;
  delayMinutes: number;
}

export function liveEta(source: EtaFields, now: Date): LiveEta {
  const createdIso = source.createdAt ?? source.orderCreatedAt;
  const originalEtaAt = source.originalEtaAt
    ? new Date(source.originalEtaAt)
    : createdIso
      ? new Date(new Date(createdIso).getTime()
          + (source.originalEtaMinutes ?? source.etaMinutes ?? 35) * 60000)
      : null;
  let etaAt = source.etaAt
    ? new Date(source.etaAt)
    : new Date(now.getTime() + (source.etaMinutes ?? 0) * 60000);
  const floor = FLOOR_MINUTES[source.status] ?? 0;
  if (floor > 0) {
    const earliest = new Date(now.getTime() + floor * 60000);
    if (etaAt < earliest) etaAt = earliest;
  }
  const lateMinutes = originalEtaAt
    ? Math.ceil((etaAt.getTime() - originalEtaAt.getTime()) / 60000)
    : 0;
  const delayed = source.status !== 'CANCELLED'
    && (lateMinutes > 1 || !!source.delayed);
  return {
    etaAt,
    originalEtaAt,
    etaMinutes: Math.max(0, Math.ceil((etaAt.getTime() - now.getTime()) / 60000)),
    delayed,
    delayMinutes: delayed ? Math.max(lateMinutes, source.delayMinutes ?? 0) : 0,
  };
}

export const fmtEtaTime = (d: Date) =>
  d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
