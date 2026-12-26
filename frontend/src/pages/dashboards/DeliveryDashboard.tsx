/**
 * Delivery partner dashboard.
 *
 * Shows the orders visible to the signed-in account, split into
 * ready-for-pickup, on-delivery, and completed-today lists. Every
 * status button advances the order by exactly one step of the order
 * state machine (enforced again on the server), and the final
 * NEARBY -> DELIVERED step is gated on the receiver's delivery OTP:
 * the code is fetched from the tracking endpoint and compared with
 * what the rider entered before the order is marked delivered.
 */
import { useState } from 'react';
import { api, type UserView } from '../../api/client';
import type { OrderView, TrackingView } from '../../api/types';
import {
  ActionButton, DashboardShell, EmptyState, LoadingRows, Notice, OrderCard,
  RefreshButton, Section, StatCard, StatGrid, errText, isToday, money,
  timeLabel, useOrders, type DashboardKind,
} from './shared';

const ONLINE_KEY = 'suvai.riderOnline';

const PICKUP_STATUSES = ['ACCEPTED', 'PREPARING', 'WAITING_PARTNER_ASSIGNMENT', 'PARTNER_ASSIGNED'];
const ON_DELIVERY_STATUSES = ['PICKED_UP', 'ON_THE_WAY', 'NEARBY'];

/** The single legal next step for each pre-delivery status. */
const NEXT_STEP: Record<string, { to: string; label: string; done: string }> = {
  ACCEPTED: { to: 'PREPARING', label: 'Kitchen preparing', done: 'marked as being prepared by the kitchen' },
  PREPARING: { to: 'WAITING_PARTNER_ASSIGNMENT', label: 'Food ready', done: 'ready — waiting for partner assignment' },
  PARTNER_ASSIGNED: { to: 'PICKED_UP', label: 'Picked up', done: 'marked as picked up' },
  PICKED_UP: { to: 'ON_THE_WAY', label: 'Start delivery', done: 'marked as on the way' },
  ON_THE_WAY: { to: 'NEARBY', label: 'I have arrived nearby', done: 'marked as nearby' },
};

const earningsOf = (order: OrderView) => order.deliveryFee + order.tip;
const byOldest = (a: OrderView, b: OrderView) =>
  new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
const byNewest = (a: OrderView, b: OrderView) => byOldest(b, a);

/** Receiver, address, phone, and cash-to-collect details for one order. */
function DeliveryDetails({ order }: { order: OrderView }) {
  const collectCash = order.paymentStatus === 'COD_PENDING';
  return (
    <div className="mt-3 space-y-2 border-t border-suvai-border pt-3 text-sm">
      <p>
        <span className="font-semibold">Deliver to {order.receiverName}</span>
        {order.addressLabel ? <span className="text-suvai-muted"> · {order.addressLabel}</span> : null}
      </p>
      <p className="text-suvai-muted">{order.address}</p>
      {order.instructions ? (
        <p className="text-suvai-muted">
          <span className="font-semibold text-suvai-ink">Instructions:</span> {order.instructions}
        </p>
      ) : null}
      {order.contactless ? <p className="font-semibold">Contactless delivery requested.</p> : null}
      {order.scheduledAt ? (
        <p className="text-suvai-muted">Scheduled for {timeLabel(order.scheduledAt)}</p>
      ) : null}
      {collectCash ? (
        <p className="rounded-card border border-suvai-gold/60 bg-suvai-surface px-3 py-2.5 font-display text-base font-extrabold">
          Collect {money(order.total)} in cash on delivery
        </p>
      ) : (
        <p className="text-suvai-muted">
          {order.paymentMethod} · {order.paymentStatus.replace(/_/g, ' ').toLowerCase()}
          {order.paymentStatus === 'PAID' ? ' — no cash to collect' : ''}
        </p>
      )}
      <p className="text-suvai-muted">
        Your earnings for this order: <span className="font-semibold text-suvai-ink">{money(earningsOf(order))}</span>
        {' '}(delivery fee {money(order.deliveryFee)}
        {order.tip > 0 ? ` + tip ${money(order.tip)}` : ''})
      </p>
      <a
        href={`tel:${order.receiverPhone.replace(/[^\d+]/g, '')}`}
        className="flex min-h-[52px] w-full items-center justify-center rounded-full border border-suvai-border bg-suvai-surface px-5 font-display text-base font-bold shadow-card transition active:scale-95 sm:w-auto sm:min-w-56"
      >
        Call {order.receiverName} · {order.receiverPhone}
      </a>
    </div>
  );
}

export function DeliveryDashboard({ user, onBack, onSwitch, onLogin, onLogout }: {
  user: UserView | null;
  onBack: () => void;
  onSwitch: (k: DashboardKind) => void;
  onLogin: () => void;
  onLogout?: () => void;
}) {
  const { orders, loading, error, refresh, advance, busyCode, notice } = useOrders(!!user);

  const [online, setOnline] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONLINE_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const toggleOnline = () => {
    setOnline((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(ONLINE_KEY, String(next));
      } catch {
        /* Storage unavailable: the toggle still applies for this visit. */
      }
      return next;
    });
  };

  const [otpByCode, setOtpByCode] = useState<Record<string, string>>({});
  const [otpErrorByCode, setOtpErrorByCode] = useState<Record<string, string | null>>({});
  const [checkingCode, setCheckingCode] = useState<string | null>(null);

  const readyForPickup = orders.filter((o) => PICKUP_STATUSES.includes(o.status)).sort(byOldest);
  const onDelivery = orders.filter((o) => ON_DELIVERY_STATUSES.includes(o.status)).sort(byOldest);
  const delivered = orders.filter((o) => o.status === 'DELIVERED');
  const completedToday = delivered.filter((o) => isToday(o.createdAt)).sort(byNewest);
  const earningsToday = completedToday.reduce((sum, o) => sum + earningsOf(o), 0);
  const totalEarnings = delivered.reduce((sum, o) => sum + earningsOf(o), 0);
  const activeCount = readyForPickup.length + onDelivery.length;

  const stepButton = (order: OrderView) => {
    const step = NEXT_STEP[order.status];
    if (!step) return null;
    return (
      <div className="w-full sm:w-auto [&>button]:min-h-[52px] [&>button]:w-full [&>button]:px-6 [&>button]:text-base sm:[&>button]:w-auto">
        <ActionButton
          busy={busyCode === order.orderCode}
          onClick={() => {
            if (!online) return;
            void advance(order, step.to, `Order ${order.orderCode} ${step.done}.`);
          }}
        >
          {online ? step.label : 'Go online to update'}
        </ActionButton>
      </div>
    );
  };

  /**
   * Verify the receiver's OTP before marking an order delivered.
   * The expected code comes from the tracking endpoint; if that
   * lookup fails, or no code is available, the order is NOT marked
   * delivered — the rider sees the error and can retry.
   */
  const verifyOtpAndDeliver = async (order: OrderView) => {
    const entered = (otpByCode[order.orderCode] ?? '').trim();
    const setOtpError = (text: string | null) =>
      setOtpErrorByCode((prev) => ({ ...prev, [order.orderCode]: text }));
    if (!entered) {
      setOtpError('Enter the delivery OTP the receiver shows you, then verify.');
      return;
    }
    setCheckingCode(order.orderCode);
    setOtpError(null);
    try {
      const tracking = await api.getFresh<TrackingView>(
        `/api/v1/tracking/orders/${encodeURIComponent(order.orderCode)}`,
      );
      const expected = (tracking.deliveryOtp ?? '').trim();
      if (!expected) {
        setOtpError(
          'No delivery OTP is available for this order right now, so the handover cannot be verified here. '
          + 'The order has not been marked delivered. Refresh and try again.',
        );
        return;
      }
      if (entered !== expected) {
        setOtpError('That OTP does not match. Ask the receiver to check the code on their tracking screen and try again.');
        return;
      }
      const saved = await advance(
        order, 'DELIVERED', `Order ${order.orderCode} delivered. Earnings ${money(earningsOf(order))} added.`,
      );
      if (saved) {
        setOtpByCode((prev) => ({ ...prev, [order.orderCode]: '' }));
      }
    } catch (e) {
      setOtpError(
        `${errText(e, 'The delivery OTP could not be checked.')} `
        + 'The order has not been marked delivered. Check your connection and tap "Verify OTP" again to retry.',
      );
    } finally {
      setCheckingCode(null);
    }
  };

  const otpForm = (order: OrderView) => {
    const otpError = otpErrorByCode[order.orderCode];
    const checking = checkingCode === order.orderCode;
    const busy = busyCode === order.orderCode;
    return (
      <div className="w-full space-y-2">
        <label htmlFor={`otp-${order.orderCode}`} className="block text-sm font-semibold">
          Delivery OTP from {order.receiverName}
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id={`otp-${order.orderCode}`}
            value={otpByCode[order.orderCode] ?? ''}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
              setOtpByCode((prev) => ({ ...prev, [order.orderCode]: digits }));
              setOtpErrorByCode((prev) => ({ ...prev, [order.orderCode]: null }));
            }}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Enter OTP"
            disabled={!online || checking || busy}
            className="min-h-[52px] w-full rounded-full border border-suvai-border bg-suvai-surface px-5 font-display text-lg font-extrabold tracking-[0.3em] outline-none focus:border-suvai-primary disabled:opacity-50 sm:max-w-56"
          />
          <button
            onClick={() => void verifyOtpAndDeliver(order)}
            disabled={!online || checking || busy}
            className="min-h-[52px] w-full rounded-full bg-suvai-primary px-6 font-display text-base font-bold text-white shadow-card transition active:scale-95 disabled:opacity-50 sm:w-auto"
          >
            {checking ? 'Checking OTP…' : busy ? 'Saving…' : online ? 'Verify OTP & mark delivered' : 'Go online to update'}
          </button>
        </div>
        <p className="text-xs text-suvai-muted">
          Ask the receiver for the delivery OTP on their tracking screen. The order is marked
          delivered only after the code you enter matches.
        </p>
        {otpError ? (
          <p role="alert" className="rounded-card border border-[#E5B7AE] bg-[#FDF1EF] px-3 py-2.5 text-sm font-semibold text-[#9C2B1B]">
            {otpError}
          </p>
        ) : null}
      </div>
    );
  };

  const signedOutBody = 'Sign in with your delivery account to load the orders assigned to you.';
  const visibleNote = 'Orders shown here are the ones visible to your signed-in account.';

  return (
    <DashboardShell
      kind="delivery"
      title="Delivery dashboard"
      script="On the road"
      subtitle="Pick up ready orders, ride to the receiver, and confirm each handover with the delivery OTP."
      user={user}
      requiredRole="DELIVERY"
      onBack={onBack}
      onSwitch={onSwitch}
      onLogin={onLogin}
      onLogout={onLogout}
    >
      <Notice text={notice} />
      {user?.riderId != null && user.riderId !== '' && (
        <p className="text-sm text-suvai-muted">
          Signed in as rider{' '}
          <b className="text-suvai-ink">#{user.riderId}</b>
          {user.username ? <> · <b className="text-suvai-ink">@{user.username}</b></> : null}
        </p>
      )}
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-[#E5B7AE] bg-[#FDF1EF] p-4 text-sm font-semibold text-[#9C2B1B] shadow-card">
          <p className="min-w-0 flex-1">{error}</p>
          <RefreshButton onClick={() => void refresh()} busy={loading} />
        </div>
      ) : null}

      <section className="flex flex-col gap-3 rounded-card border border-suvai-border bg-suvai-surface p-4 shadow-card sm:flex-row sm:items-center sm:p-5">
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-extrabold">
            You are {online ? 'online' : 'offline'} on this device
          </p>
          <p className="text-sm text-suvai-muted">
            {online
              ? 'You can accept pickups and update deliveries from this dashboard.'
              : 'Delivery updates are paused here. Go online when you are ready to ride.'}
            {' '}This setting is saved on this device only and does not change your availability on the server.
          </p>
        </div>
        <button
          role="switch"
          aria-checked={online}
          aria-label="Online on this device"
          onClick={toggleOnline}
          className={`flex min-h-[56px] w-full shrink-0 items-center justify-between gap-3 rounded-full px-5 font-display text-base font-extrabold shadow-card transition active:scale-95 sm:w-52 ${
            online ? 'bg-[#124A2A] text-[#FFF3E2]' : 'border border-suvai-border bg-suvai-cream text-suvai-ink'
          }`}
        >
          <span>{online ? 'Online' : 'Offline'}</span>
          <span aria-hidden className={`relative h-7 w-12 shrink-0 rounded-full ${online ? 'bg-white/25' : 'bg-suvai-border'}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-card transition-all ${online ? 'left-6' : 'left-1'}`} />
          </span>
        </button>
      </section>

      <StatGrid>
        <StatCard
          value={String(completedToday.length)}
          label="Deliveries today"
          sub="delivered orders placed today"
          bg="#124A2A"
        />
        <StatCard
          value={money(earningsToday)}
          label="Earnings today"
          sub="delivery fee + tips, placed today"
          bg="#C98A1B"
        />
        <StatCard
          value={String(activeCount)}
          label="Active deliveries"
          sub="waiting for pickup or on the road"
          bg="#274B8F"
        />
        <StatCard
          value={money(totalEarnings)}
          label="Total earnings visible"
          sub="all delivered orders on your account"
          bg="#B5441A"
        />
      </StatGrid>

      <p className="text-sm text-suvai-muted">{visibleNote}</p>

      {loading && orders.length === 0 ? (
        <Section title="Your deliveries">
          <LoadingRows label="Loading your deliveries" />
        </Section>
      ) : (
        <>
          <Section
            title={`Ready for pickup (${readyForPickup.length})`}
            action={<RefreshButton onClick={() => void refresh()} busy={loading} />}
          >
            {readyForPickup.length === 0 ? (
              <EmptyState
                title="Nothing waiting for pickup"
                body={user
                  ? `No accepted or preparing orders are waiting right now. ${visibleNote}`
                  : signedOutBody}
              />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {readyForPickup.map((order) => (
                  <OrderCard
                    key={order.orderCode}
                    order={order}
                    footer={<DeliveryDetails order={order} />}
                    actions={stepButton(order)}
                  />
                ))}
              </div>
            )}
          </Section>

          <Section title={`On delivery (${onDelivery.length})`}>
            {onDelivery.length === 0 ? (
              <EmptyState
                title="No delivery in progress"
                body={user
                  ? `Orders you pick up will appear here until they are delivered. ${visibleNote}`
                  : signedOutBody}
              />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {onDelivery.map((order) => (
                  <OrderCard
                    key={order.orderCode}
                    order={order}
                    footer={<DeliveryDetails order={order} />}
                    actions={order.status === 'NEARBY' ? otpForm(order) : stepButton(order)}
                  />
                ))}
              </div>
            )}
          </Section>

          <Section title={`Completed today (${completedToday.length})`}>
            {completedToday.length === 0 ? (
              <EmptyState
                title="No completed deliveries yet today"
                body={user
                  ? `Deliveries you finish today will be listed here with their earnings. ${visibleNote}`
                  : signedOutBody}
              />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {completedToday.map((order) => (
                  <OrderCard
                    key={order.orderCode}
                    order={order}
                    footer={(
                      <p className="mt-3 border-t border-suvai-border pt-3 text-sm text-suvai-muted">
                        Delivered to <span className="font-semibold text-suvai-ink">{order.receiverName}</span>
                        {' '}· earnings <span className="font-semibold text-suvai-ink">{money(earningsOf(order))}</span>
                        {order.paymentStatus === 'COD_PENDING'
                          ? ` · cash of ${money(order.total)} was to be collected`
                          : ''}
                      </p>
                    )}
                  />
                ))}
              </div>
            )}
          </Section>
        </>
      )}
    </DashboardShell>
  );
}
