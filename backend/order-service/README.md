# order-service (:8084, order_db)
Checkout from cart-service snapshot, seeded coupons (SUVAI50, FIRST100,
FREEDEL, WELCOME20), idempotent placement (Idempotency-Key), state machine
PLACED->ACCEPTED->PREPARING->WAITING_PARTNER_ASSIGNMENT->PARTNER_ASSIGNED
->PICKED_UP->ON_THE_WAY->NEARBY->DELIVERED + CANCELLED,
order_status_events outbox-style history, cancel before PREPARING with
payment refund. Server-side background progression (poll
ORDER_PROGRESSION_POLL_SECONDS, default 15s; per-phase
ORDER_ACCEPT/PREPARING/READY/PICKUP/ON_THE_WAY/NEARBY/DELIVERED_DELAY_SECONDS,
defaults 60/60/180/120/60/60/60) runs with no browser open, stops at
WAITING_PARTNER_ASSIGNMENT until an admin assigns a partner, then
completes to DELIVERED; scheduled orders wait for their slot. COD skips payment; WALLET tries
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
