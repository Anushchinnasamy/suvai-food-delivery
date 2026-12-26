# order-service (:8084, order_db)
Checkout from cart-service snapshot, seeded coupons (SUVAI50, FIRST100,
FREEDEL, WELCOME20), idempotent placement (Idempotency-Key), state machine
PLACED->ACCEPTED->PREPARING->WAITING_PARTNER_ASSIGNMENT->PARTNER_ASSIGNED
->PICKED_UP->ON_THE_WAY->NEARBY->DELIVERED + CANCELLED,
order_status_events outbox-style history, cancel before PREPARING with
payment refund. Server-side background progression (poll
ORDER_PROGRESSION_POLL_SECONDS, default 15s; per-phase
ORDER_ACCEPT/PREPARING/READY/PICKUP/ON_THE_WAY/NEARBY_DELAY_SECONDS,
defaults 60/60/180/120/60/60) runs with no browser open, stops at
WAITING_PARTNER_ASSIGNMENT until an admin assigns a partner, then
advances to NEARBY and stops: only the assigned delivery partner can
mark DELIVERED (OTP endpoint; admin/restaurant/customer/scheduler are
blocked, COD is collected only then); scheduled orders wait for their slot. COD skips payment; WALLET tries
profile-service internal debit, else documented simulated debit (Phase 4).
Endpoints: POST/GET /api/v1/orders, GET /{code}, POST /{code}/cancel|advance,
GET /{code}/reorder|invoice, GET /coupons, POST /api/v1/checkout/validate-coupon.
Admin (X-User-Role: ADMIN): GET/POST/PUT/DELETE /api/v1/orders/admin/
delivery-partners[/{id}] (DELETE deactivates), GET /admin/orders?search=&status=,
GET /admin/stats (headline counts/revenue plus chart aggregations:
14-day IST trend, ordersByStatus, topRestaurants, ordersByCity,
partnerWorkload, vegSplit), GET /admin/orders/{code} (complete detail:
order + customer/restaurant/group enrichment, COD collect amount),
POST /admin/orders/{code}/status|assign|unassign. Orders carry
deliveryPartner + assignedAt; progression waits in
WAITING_PARTNER_ASSIGNMENT until a partner is assigned (assigning moves
PREPARING/WAITING_PARTNER_ASSIGNMENT -> PARTNER_ASSIGNED; unassigning
before pickup returns to WAITING_PARTNER_ASSIGNMENT).
Partner dashboards (gateway forwards X-User-Id + X-User-Role; missing
user/role 401, wrong role 403; the account link is resolved from
auth-service GET /api/v1/auth/internal/users/{id} and ownership is
enforced in the service, 403 for another partner's order):
Restaurant (RESTAURANT, linked restaurantId; unlinked 403):
GET /partner/restaurant/orders?search=&status= (own orders, newest
first, PAYMENT_PENDING hidden), GET /partner/restaurant/orders/{code}
(complete detail, same builder as admin), POST
/partner/restaurant/orders/{code}/status {toStatus} — ACCEPTED,
PREPARING, ready as WAITING_PARTNER_ASSIGNMENT (PARTNER_ASSIGNED when a
partner is already assigned), CANCELLED = reject with the usual refund
path (legal only before PREPARING); delivery-leg statuses 403, illegal
steps 409.
Delivery (DELIVERY; profile row matched by linkedUserId, else by
id = numeric riderId — non-numeric riderId matches no row; no profile
404, row linked to another user 403; first self-service touch records
linkedUserId): GET/PUT /partner/delivery/profile {name,phone,area,
vehicle} (online/active/rating/trips/link not editable), POST
/partner/delivery/online {online} (persisted; inactive cannot go
online, 409), GET /partner/delivery/orders (assigned to me, any
status, plus the unassigned WAITING_PARTNER_ASSIGNMENT claim pool),
GET /partner/delivery/orders/{code} (complete detail when mine or in
the pool, else 403), POST /partner/delivery/orders/{code}/accept
(claim a pool order — row-locked so concurrent claims serialise, loser
409; must be active+online — or accept an order assigned to me, active
only, idempotent once in progress), POST
/partner/delivery/orders/{code}/status {toStatus} — PICKED_UP,
ON_THE_WAY, NEARBY on my orders only, POST
/partner/delivery/orders/{code}/deliver {otp} — DELIVERED only from
NEARBY with the customer's 4-digit OTP verified server-side. The OTP
is a random code generated/stored by tracking-service (not derivable
from the order), so order-service reads it via tracking's internal
POST /api/v1/tracking/internal/orders/{code}/init {userId}
(TRACKING_SERVICE_URL, default http://localhost:8086) and compares;
wrong OTP 422, tracking unavailable 503 (never delivered unverified).
Delivery collects COD, counts one trip for the partner, and fires the
usual notification/profile hooks. All partner paths are under
/api/v1/orders.
