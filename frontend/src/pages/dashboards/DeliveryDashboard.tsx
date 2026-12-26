/**
 * Delivery partner dashboard — route / scooter theme.
 *
 * Everything is backend-linked to the rider this account is linked
 * to (nothing in localStorage):
 *   profile  GET/PUT  /api/v1/orders/partner/delivery/profile
 *   online   POST     /api/v1/orders/partner/delivery/online {online}
 *   orders   GET      /api/v1/orders/partner/delivery/orders
 *            GET      .../orders/{code}   (complete detail + timeline)
 *            POST     .../orders/{code}/accept
 *            POST     .../orders/{code}/status {toStatus}
 *            POST     .../orders/{code}/deliver {otp}  (server-verified)
 *   alerts   GET      /api/v1/notifications (+ read-all)
 * Guests / non-delivery accounts get an honest sign-in state only.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type UserView } from '../../api/client';
import type { DeliveryProfile, NotificationView, OrderView } from '../../api/types';
import {
  ActionButton, BarChart, BarList, ChartCard, DashboardShell, DonutChart,
  EmptyState, LoadingRows, Notice, OrderCard, RefreshButton, Section,
  StatCard, StatGrid, dayBuckets, errText, inThisWeek, inputCls, isToday,
  labelCls, money, statusSlices, timeLabel, useNotice, useOrderDetail,
  type DashboardKind,
} from './shared';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'deliveries', label: 'Deliveries' },
  { id: 'earnings', label: 'Earnings & history' },
  { id: 'profile', label: 'Profile' },
];

const earningsOf = (o: OrderView) => o.deliveryFee + o.tip;
/** When the delivery actually completed (event time), else order time. */
const deliveredAt = (o: OrderView) =>
  o.events?.find((e) => e.toStatus === 'DELIVERED')?.createdAt ?? o.createdAt;
const byOldest = (a: OrderView, b: OrderView) =>
  new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
const byNewest = (a: OrderView, b: OrderView) => byOldest(b, a);
const stars = (rating: number) =>
  '★★★★★'.slice(0, Math.round(rating)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(rating));

const NEXT_STEP: Record<string, { to: string; label: string; done: string }> = {
  PARTNER_ASSIGNED: { to: 'PICKED_UP', label: 'Picked up from kitchen', done: 'picked up' },
  PICKED_UP: { to: 'ON_THE_WAY', label: 'Start delivery 🛵', done: 'on the way' },
  ON_THE_WAY: { to: 'NEARBY', label: 'I have arrived nearby', done: 'nearby' },
};

export function DeliveryDashboard({ user, onBack, onSwitch, onLogin, onLogout }: {
  user: UserView | null;
  onBack: () => void;
  onSwitch: (k: DashboardKind) => void;
  onLogin: () => void;
  onLogout?: () => void;
}) {
  const roleOk = user?.role === 'DELIVERY';
  const { notice, noticeKind, noticeSeq, show, showError, clear } = useNotice();
  const [tab, setTab] = useState('overview');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [profile, setProfile] = useState<DeliveryProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [notifications, setNotifications] = useState<NotificationView[] | null>(null);
  const [otpByCode, setOtpByCode] = useState<Record<string, string>>({});
  const [otpErrorByCode, setOtpErrorByCode] = useState<Record<string, string | null>>({});
  const { openDetail, detailModal } = useOrderDetail(
    '/api/v1/orders/partner/delivery/orders', showError);

  const loadProfile = useCallback(async () => {
    try {
      setProfile(await api.getFresh<DeliveryProfile>('/api/v1/orders/partner/delivery/profile'));
      setProfileError(null);
    } catch (e) {
      setProfileError(errText(e, 'Could not load your rider profile.'));
    }
  }, []);
  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      setOrders(await api.getFresh<OrderView[]>('/api/v1/orders/partner/delivery/orders'));
      setOrdersError(null);
    } catch (e) {
      setOrdersError(errText(e, 'Could not load your deliveries.'));
    } finally { setLoading(false); }
  }, []);
  const loadNotifications = useCallback(async () => {
    try {
      setNotifications(await api.getFresh<NotificationView[]>('/api/v1/notifications'));
    } catch {
      setNotifications(null); // alerts unavailable — timeline still shows in order details
    }
  }, []);
  const refreshAll = useCallback(async () => {
    await Promise.all([loadProfile(), loadOrders(), loadNotifications()]);
    setLoaded(true);
  }, [loadProfile, loadOrders, loadNotifications]);

  useEffect(() => { if (roleOk) void refreshAll(); }, [roleOk, refreshAll]);

  const mutate = useCallback(async (
    key: string, run: () => Promise<unknown>, done: string,
  ) => {
    setBusyKey(key);
    try {
      await run();
      show(done);
      await refreshAll();
      return true;
    } catch (e) {
      showError(errText(e, 'That update could not be saved. Please refresh and try again.'));
      return false;
    } finally { setBusyKey(null); }
  }, [refreshAll, show, showError]);

  const online = profile?.online ?? false;
  const toggleOnline = (next: boolean) => {
    void mutate('online',
      () => api.post('/api/v1/orders/partner/delivery/online', { online: next }),
      next ? 'You are online — ready for assignments 🛵' : 'You are offline. No new assignments will come in.');
  };

  /* ---------------- order classification ---------------- */
  const mine = useCallback(
    (o: OrderView) => profile != null && o.deliveryPartner?.id === profile.id,
    [profile]);
  const waitingPool = useMemo(
    () => orders.filter((o) => o.status === 'WAITING_PARTNER_ASSIGNMENT' && !mine(o)).sort(byOldest),
    [orders, mine]);
  const assignedQueue = useMemo(
    () => orders.filter((o) =>
      (o.status === 'PARTNER_ASSIGNED' && (!o.deliveryPartner || mine(o)))
      || (['ACCEPTED', 'PREPARING', 'WAITING_PARTNER_ASSIGNMENT'].includes(o.status) && mine(o)))
      .sort(byOldest),
    [orders, mine]);
  const onDelivery = useMemo(
    () => orders.filter((o) => ['PICKED_UP', 'ON_THE_WAY', 'NEARBY'].includes(o.status)
      && (!o.deliveryPartner || mine(o))).sort(byOldest),
    [orders, mine]);
  const delivered = useMemo(
    () => orders.filter((o) => o.status === 'DELIVERED').sort(byNewest), [orders]);
  const completedToday = delivered.filter((o) => isToday(deliveredAt(o)));
  const earnings = useMemo(() => ({
    today: delivered.filter((o) => isToday(deliveredAt(o)))
      .reduce((a, o) => a + earningsOf(o), 0),
    week: delivered.filter((o) => inThisWeek(deliveredAt(o)))
      .reduce((a, o) => a + earningsOf(o), 0),
    total: delivered.reduce((a, o) => a + earningsOf(o), 0),
  }), [delivered]);
  const earningsTrend = useMemo(
    () => dayBuckets(delivered, 14, deliveredAt, earningsOf), [delivered]);
  const activeCount = profile?.activeOrders ?? profile?.activeOrderCount
    ?? (assignedQueue.length + onDelivery.length);
  const unread = notifications?.filter((n) => !n.read).length ?? 0;

  /* ---------------- actions ---------------- */
  const acceptOrder = (order: OrderView) => {
    if (!online) { showError('Go online first to accept deliveries.'); return; }
    void mutate(`order-${order.orderCode}`,
      () => api.post(`/api/v1/orders/partner/delivery/orders/${encodeURIComponent(order.orderCode)}/accept`),
      `Order ${order.orderCode} is yours — head to ${order.restaurantName}.`);
  };
  const stepOrder = (order: OrderView) => {
    const step = NEXT_STEP[order.status];
    if (!step) return;
    if (!online) { showError('Go online first to update deliveries.'); return; }
    void mutate(`order-${order.orderCode}`,
      () => api.post(`/api/v1/orders/partner/delivery/orders/${encodeURIComponent(order.orderCode)}/status`,
        { toStatus: step.to }),
      `Order ${order.orderCode} ${step.done}.`);
  };
  const deliverWithOtp = async (order: OrderView) => {
    const entered = (otpByCode[order.orderCode] ?? '').trim();
    const setOtpError = (text: string | null) =>
      setOtpErrorByCode((prev) => ({ ...prev, [order.orderCode]: text }));
    if (!entered) {
      setOtpError('Enter the delivery OTP the receiver shows you, then verify.');
      return;
    }
    setOtpError(null);
    const ok = await mutate(`order-${order.orderCode}`,
      () => api.post(`/api/v1/orders/partner/delivery/orders/${encodeURIComponent(order.orderCode)}/deliver`,
        { otp: entered }),
      `Order ${order.orderCode} delivered. Earnings ${money(earningsOf(order))} added 🎉`);
    if (ok) {
      setOtpByCode((prev) => ({ ...prev, [order.orderCode]: '' }));
    } else {
      setOtpError('The server could not verify that OTP. Ask the receiver to check the code on '
        + 'their tracking screen and try again — the order has not been marked delivered.');
    }
  };

  const otpForm = (order: OrderView) => {
    const otpError = otpErrorByCode[order.orderCode];
    const busy = busyKey === `order-${order.orderCode}`;
    return (
      <div className="w-full space-y-2">
        <label htmlFor={`otp-${order.orderCode}`} className="block text-sm font-semibold">
          Delivery OTP from {order.receiverName}
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input id={`otp-${order.orderCode}`} value={otpByCode[order.orderCode] ?? ''}
            onChange={(e) => {
              setOtpByCode((prev) => ({
                ...prev, [order.orderCode]: e.target.value.replace(/\D/g, '').slice(0, 8),
              }));
              setOtpErrorByCode((prev) => ({ ...prev, [order.orderCode]: null }));
            }}
            inputMode="numeric" autoComplete="one-time-code" placeholder="Enter OTP"
            disabled={!online || busy}
            className="min-h-[52px] w-full rounded-full border border-suvai-border bg-suvai-surface px-5 font-display text-lg font-extrabold tracking-[0.3em] outline-none focus:border-suvai-primary disabled:opacity-50 sm:max-w-56" />
          <button onClick={() => void deliverWithOtp(order)} disabled={!online || busy}
            className="min-h-[52px] w-full rounded-full bg-suvai-primary px-6 font-display text-base font-bold text-white shadow-card transition active:scale-95 disabled:opacity-50 sm:w-auto">
            {busy ? 'Verifying…' : online ? 'Verify OTP & mark delivered' : 'Go online to update'}
          </button>
        </div>
        <p className="text-xs text-suvai-muted">
          The OTP is verified on the server — the order is marked delivered only when it matches.
        </p>
        {otpError && (
          <p role="alert" className="rounded-card border border-[#E5B7AE] bg-[#FDF1EF] px-3 py-2.5 text-sm font-semibold text-[#9C2B1B]">
            {otpError}
          </p>
        )}
      </div>
    );
  };

  const deliveryDetails = (order: OrderView) => {
    const collectCash = order.paymentStatus === 'COD_PENDING'
      && !['DELIVERED', 'CANCELLED'].includes(order.status);
    return (
      <div className="mt-3 space-y-2 border-t border-suvai-border pt-3 text-sm">
        <p>
          <span className="font-semibold">Pickup: {order.restaurantName}</span>
          <span className="text-suvai-muted"> · then deliver to {order.receiverName}</span>
          {order.addressLabel ? <span className="text-suvai-muted"> · {order.addressLabel}</span> : null}
        </p>
        <p className="text-suvai-muted">{order.address}</p>
        {order.instructions && (
          <p className="text-suvai-muted">
            <span className="font-semibold text-suvai-ink">Instructions:</span> {order.instructions}
          </p>
        )}
        {order.contactless && <p className="font-semibold">Contactless delivery requested.</p>}
        {order.scheduledAt && (
          <p className="text-suvai-muted">Scheduled for {timeLabel(order.scheduledAt)}</p>
        )}
        {collectCash ? (
          <p className="rounded-card border border-suvai-gold/60 bg-[#FFF3E2] px-3 py-2.5 font-display text-base font-extrabold text-[#8A5A00]">
            💵 Collect {money(order.total)} in cash on delivery
          </p>
        ) : (
          <p className="text-suvai-muted">
            {order.paymentMethod} · {order.paymentStatus.replace(/_/g, ' ').toLowerCase()}
            {order.paymentStatus === 'PAID' ? ' — no cash to collect' : ''}
          </p>
        )}
        <p className="text-suvai-muted">
          Your earnings: <span className="font-semibold text-suvai-ink">{money(earningsOf(order))}</span>
          {' '}(delivery fee {money(order.deliveryFee)}
          {order.tip > 0 ? ` + tip ${money(order.tip)}` : ''})
        </p>
        <a href={`tel:${order.receiverPhone.replace(/[^\d+]/g, '')}`}
          className="flex min-h-[52px] w-full items-center justify-center rounded-full border border-suvai-border bg-suvai-surface px-5 font-display text-base font-bold shadow-card transition active:scale-95 sm:w-auto sm:min-w-56">
          Call {order.receiverName} · {order.receiverPhone}
        </a>
      </div>
    );
  };

  const orderActions = (order: OrderView) => {
    const busy = busyKey === `order-${order.orderCode}`;
    const big = 'w-full sm:w-auto [&>button]:min-h-[52px] [&>button]:w-full [&>button]:px-6 [&>button]:text-base sm:[&>button]:w-auto';
    if (order.status === 'WAITING_PARTNER_ASSIGNMENT' && !mine(order)) {
      return (
        <div className={big}>
          <ActionButton busy={busy} onClick={() => acceptOrder(order)}>
            {online ? 'Accept this delivery' : 'Go online to accept'}
          </ActionButton>
        </div>
      );
    }
    if (order.status === 'NEARBY') return otpForm(order);
    const step = NEXT_STEP[order.status];
    if (step) {
      return (
        <div className={big}>
          <ActionButton busy={busy} onClick={() => stepOrder(order)}>
            {online ? step.label : 'Go online to update'}
          </ActionButton>
        </div>
      );
    }
    if (['ACCEPTED', 'PREPARING', 'WAITING_PARTNER_ASSIGNMENT'].includes(order.status)) {
      return <span className="font-semibold text-[#B5441A]">Kitchen is preparing — pickup soon ♨</span>;
    }
    return undefined;
  };

  const orderList = (list: OrderView[], emptyTitle: string, emptyBody: string) => (
    list.length === 0
      ? <EmptyState title={emptyTitle} body={emptyBody} />
      : (
        <div className="grid gap-3 lg:grid-cols-2">
          {list.map((order) => (
            <div key={order.orderCode} className="suvai-route-card rounded-card">
              <OrderCard order={order} footer={deliveryDetails(order)}
                actions={orderActions(order)} onOpen={() => void openDetail(order)} />
            </div>
          ))}
        </div>
      )
  );

  const shell = (children: React.ReactNode) => (
    <DashboardShell kind="delivery"
      title={profile ? `Namaste, ${profile.name.split(' ')[0]}` : 'Delivery dashboard'}
      script="🛵 on the road"
      subtitle={profile
        ? `${profile.area}${profile.vehicle ? ` · ${profile.vehicle}` : ''} · ${online ? 'Online and ready for assignments' : 'Offline — go online when you are ready to ride'}`
        : 'Pick up ready orders, ride to the receiver, and confirm each handover with the delivery OTP.'}
      user={user} requiredRole="DELIVERY" onBack={onBack} onSwitch={onSwitch}
      onLogin={onLogin} onLogout={onLogout}
      sections={TABS} activeSection={tab} onSectionSelect={setTab}>
      {children}
    </DashboardShell>
  );

  if (!roleOk) {
    return shell(
      <Section title="Delivery partner sign-in">
        <EmptyState title={user ? 'This is a delivery partner dashboard' : 'Sign in with your delivery account'}
          body={user
            ? `You are signed in as ${user.name} (${user.role.toLowerCase()} account). Assigned deliveries, the waiting pool and earnings load only for the rider linked to a delivery partner account.`
            : 'Assigned deliveries, the waiting pool, online status and earnings are tied to the rider linked to your partner account. Sign in to load them — nothing is shown from this device.'} />
        {!user && (
          <div className="mt-4 text-center">
            <ActionButton onClick={onLogin}>Login as delivery partner</ActionButton>
          </div>
        )}
      </Section>,
    );
  }

  const onlineCard = (
    <section className="flex flex-col gap-3 rounded-card border border-suvai-border bg-suvai-surface p-4 shadow-card sm:flex-row sm:items-center sm:p-5">
      <div className="min-w-0 flex-1">
        <p className="font-display text-lg font-extrabold">
          You are {online ? 'online 🛵' : 'offline'} {profile ? `· ${profile.area}` : ''}
        </p>
        <p className="text-sm text-suvai-muted">
          {profileError && !profile
            ? profileError
            : online
              ? 'Assignments can come in, and you can claim orders from the waiting pool. Saved on the server.'
              : 'No new assignments while offline. Go online when you are ready to ride — saved on the server.'}
        </p>
        {profile && (
          <p className="mt-1 text-sm">
            <span className="text-[#C48A1A]" aria-hidden>{stars(profile.rating)}</span>{' '}
            <b>{profile.rating.toFixed(1)}</b>
            <span className="text-suvai-muted">
              {' '}· {profile.trips} trips · {activeCount} active order{activeCount === 1 ? '' : 's'}
              {profile.vehicle ? ` · ${profile.vehicle}` : ''}
            </span>
          </p>
        )}
      </div>
      <button role="switch" aria-checked={online} aria-label="Online status"
        disabled={busyKey === 'online' || !profile}
        onClick={() => toggleOnline(!online)}
        className={`flex min-h-[56px] w-full shrink-0 items-center justify-between gap-3 rounded-full px-5 font-display text-base font-extrabold shadow-card transition active:scale-95 disabled:opacity-50 sm:w-52 ${
          online ? 'bg-[#124A2A] text-[#FFF3E2]' : 'border border-suvai-border bg-suvai-cream text-suvai-ink'}`}>
        <span>{busyKey === 'online' ? 'Saving…' : online ? 'Online' : 'Offline'}</span>
        <span aria-hidden className={`relative h-7 w-12 shrink-0 rounded-full ${online ? 'bg-white/25' : 'bg-suvai-border'}`}>
          <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-card transition-all ${online ? 'left-6' : 'left-1'}`} />
        </span>
      </button>
    </section>
  );

  return shell(
    <>
      <Notice key={noticeSeq} text={notice} kind={noticeKind} onClose={clear}
        timeoutMs={noticeKind === 'error' ? 6000 : 3500} />
      {ordersError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-[#E5B7AE] bg-[#FDF1EF] p-4 text-sm font-semibold text-[#9C2B1B] shadow-card">
          <p className="min-w-0 flex-1">{ordersError}</p>
          <RefreshButton onClick={() => void refreshAll()} busy={loading} />
        </div>
      )}
      {!loaded && !profile ? <LoadingRows label="Loading your route" /> : null}
      {onlineCard}

      {tab === 'overview' && (
        <>
          <StatGrid>
            <StatCard value={String(completedToday.length)} label="Deliveries today"
              sub="completed handovers" bg="#124A2A" />
            <StatCard value={money(earnings.today)} label="Earnings today"
              sub="delivery fee + tips" bg="#C48A1A" />
            <StatCard value={String(assignedQueue.length + onDelivery.length)} label="Active deliveries"
              sub={`${waitingPool.length} waiting to claim`} bg="#274B8F" />
            <StatCard value={money(earnings.week)} label="Earnings this week"
              sub={`total ${money(earnings.total)}`} bg="#B5441A" />
          </StatGrid>

          <Section title={`On delivery (${onDelivery.length})`}
            action={<RefreshButton onClick={() => void refreshAll()} busy={loading} />}>
            {orderList(onDelivery, 'No delivery in progress',
              'Orders you pick up ride here until the OTP handover is done.')}
          </Section>

          <Section title={`Waiting pool — claim a delivery (${waitingPool.length})`}>
            {orderList(waitingPool, 'Nothing waiting to claim',
              online
                ? 'Plated orders waiting for a partner will appear here to accept.'
                : 'Go online to claim deliveries from the waiting pool.')}
          </Section>

          <div className="grid gap-5 xl:grid-cols-2">
            <ChartCard title="Earnings · last 14 days"
              sub="Delivery fee + tips per completed day">
              <BarChart points={earningsTrend} color="#176B34"
                emptyText="Completed deliveries will stack up here day by day." />
            </ChartCard>
            <ChartCard title="Workload by status" sub="Every order on your rider account">
              <DonutChart slices={statusSlices(orders)} centerValue={String(orders.length)}
                centerLabel="orders" emptyText="Your workload split appears with your first orders." />
            </ChartCard>
          </div>

          {notifications !== null && (
            <Section title={`Notifications${unread ? ` (${unread} unread)` : ''}`}
              action={unread > 0 ? (
                <ActionButton tone="ghost" busy={busyKey === 'notif-read'}
                  onClick={() => void mutate('notif-read',
                    () => api.put('/api/v1/notifications/read-all'),
                    'All notifications marked as read.')}>
                  Mark all read
                </ActionButton>
              ) : undefined}>
              {notifications.length === 0 ? (
                <EmptyState title="No notifications yet"
                  body="Assignment and order alerts for your account will land here." />
              ) : (
                <ul className="divide-y divide-suvai-border">
                  {notifications.slice(0, 8).map((n) => (
                    <li key={n.id} className="flex gap-3 py-3">
                      <span aria-hidden className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${n.read ? 'bg-suvai-border' : 'bg-[#B5441A]'}`} />
                      <div className="min-w-0">
                        <p className="text-sm font-bold">{n.title}</p>
                        <p className="text-sm text-suvai-muted">{n.body}</p>
                        <p className="mt-0.5 text-xs text-suvai-muted">
                          {timeLabel(n.createdAt)}{n.orderId ? ` · ${n.orderId}` : ''}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
        </>
      )}

      {tab === 'deliveries' && (
        <>
          <Section title={`Assigned queue (${assignedQueue.length})`}
            action={<RefreshButton onClick={() => void refreshAll()} busy={loading} />}>
            {orderList(assignedQueue, 'Nothing assigned yet',
              'Orders assigned to you wait here until pickup. Claim one from the waiting pool below.')}
          </Section>
          <Section title={`Waiting pool (${waitingPool.length})`}>
            {orderList(waitingPool, 'Waiting pool is empty',
              'Plated orders that still need a partner appear here — accept one to make it yours.')}
          </Section>
          <Section title={`On delivery (${onDelivery.length})`}>
            {orderList(onDelivery, 'No delivery in progress',
              'Picked-up orders ride here: start delivery, arrive nearby, then verify the OTP.')}
          </Section>
        </>
      )}

      {tab === 'earnings' && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {([['Today', earnings.today], ['This week (from Monday)', earnings.week],
              ['Total', earnings.total]] as const).map(([label, value]) => (
              <div key={label} className="rounded-card border border-suvai-border bg-suvai-surface p-4 shadow-card">
                <p className="font-display text-3xl font-extrabold">{money(value)}</p>
                <p className="text-sm font-semibold">{label}</p>
                <p className="text-xs text-suvai-muted">delivery fee + tips, completed deliveries</p>
              </div>
            ))}
          </div>
          <div className="grid gap-5 xl:grid-cols-2">
            <ChartCard title="Earnings · last 14 days" sub="Per completed day">
              <BarChart points={earningsTrend} color="#176B34"
                emptyText="Completed deliveries will stack up here day by day." />
            </ChartCard>
            <ChartCard title="Deliveries per day · last 14 days" sub="Completed handovers">
              <BarList format={(n) => `${n} delivered`}
                items={earningsTrend.filter((p) => p.count > 0)
                  .map((p) => ({ label: p.label, value: p.count, sub: money(p.value) }))}
                emptyText="No completed deliveries in the last 14 days yet." />
            </ChartCard>
          </div>
          <Section title={`Completed history (${delivered.length})`}
            action={<RefreshButton onClick={() => void refreshAll()} busy={loading} />}>
            {delivered.length === 0 ? (
              <EmptyState title="No completed deliveries yet"
                body="Finished handovers land here with their earnings, newest first." />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {delivered.map((order) => (
                  <div key={order.orderCode} className="suvai-route-card rounded-card">
                    <OrderCard order={order} onOpen={() => void openDetail(order)}
                      footer={(
                        <p className="mt-3 border-t border-suvai-border pt-3 text-sm text-suvai-muted">
                          Delivered to <span className="font-semibold text-suvai-ink">{order.receiverName}</span>
                          {' '}· {timeLabel(deliveredAt(order))}
                          {' '}· earnings <span className="font-semibold text-suvai-ink">{money(earningsOf(order))}</span>
                          {order.tip > 0 ? ` (incl. ${money(order.tip)} tip)` : ''}
                        </p>
                      )} />
                  </div>
                ))}
              </div>
            )}
          </Section>
        </>
      )}

      {tab === 'profile' && (
        profile
          ? <ProfileForm key={`${profile.id}-${profile.online}-${profile.name}`} profile={profile} user={user}
              busy={busyKey === 'profile'}
              onSave={(payload) => mutate('profile',
                () => api.put('/api/v1/orders/partner/delivery/profile', payload),
                'Rider profile saved to the backend.')} />
          : (
            <Section title="Rider profile">
              {profileError
                ? <EmptyState title="Profile could not be loaded"
                    body={`${profileError} Your account may not be linked to a rider yet — ask the admin to link it.`} />
                : <LoadingRows label="Loading rider profile" />}
            </Section>
          )
      )}
      {detailModal}
    </>,
  );
}

function ProfileForm({ profile, user, busy, onSave }: {
  profile: DeliveryProfile; user: UserView | null; busy: boolean;
  onSave: (payload: Record<string, unknown>) => Promise<boolean>;
}) {
  const [form, setForm] = useState({
    name: profile.name, phone: profile.phone, area: profile.area,
    vehicle: profile.vehicle ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const save = async () => {
    if (!form.name.trim() || !form.phone.trim() || !form.area.trim()) {
      setError('Name, phone and area are required.');
      return;
    }
    setError(null);
    await onSave({
      name: form.name.trim(), phone: form.phone.trim(), area: form.area.trim(),
      vehicle: form.vehicle.trim() || null,
      online: profile.online, active: profile.active,
      linkedUserId: profile.linkedUserId, rating: profile.rating, trips: profile.trips,
    });
  };
  return (
    <div className="space-y-5">
      <Section title="Rider profile">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={labelCls}>Name *</span>
            <input value={form.name} onChange={(e) => set({ name: e.target.value })} className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Phone *</span>
            <input type="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })}
              placeholder="+91…" className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Home area *</span>
            <input value={form.area} onChange={(e) => set({ area: e.target.value })}
              placeholder="Thoraipakkam" className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Vehicle</span>
            <input value={form.vehicle} onChange={(e) => set({ vehicle: e.target.value })}
              placeholder="Honda Activa · TN 14 AB 4521" className={inputCls} />
          </label>
        </div>
        {error && (
          <p role="alert" className="mt-3 rounded-card border border-[#E5B7AE] bg-[#FDF1EF] px-4 py-3 text-sm font-semibold text-[#9C2B1B]">
            {error}
          </p>
        )}
        <div className="mt-5">
          <ActionButton busy={busy} onClick={() => void save()}>Save profile</ActionButton>
        </div>
      </Section>
      <Section title="Partner account">
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <p><span className="text-suvai-muted">Signed in as</span><br />
            <b>{user?.name}</b>{user?.username ? ` · @${user.username}` : ''}</p>
          <p><span className="text-suvai-muted">Rider</span><br />
            <b>{profile.name}</b> · #{profile.id} · {profile.area}</p>
          <p><span className="text-suvai-muted">Rating & trips</span><br />
            <b>★ {profile.rating.toFixed(1)}</b> · {profile.trips} trips</p>
          <p><span className="text-suvai-muted">Status</span><br />
            <b>{profile.active ? 'Active' : 'Inactive'}</b> · {profile.online ? 'Online' : 'Offline'}</p>
        </div>
      </Section>
    </div>
  );
}
