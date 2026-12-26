# tracking-service

Phase 4. Port 8086, PostgreSQL `tracking_db` (Flyway), gateway route
`/api/v1/tracking/**`.

Design choice: tracking records are created lazily on first read and
re-synced from order-service (`GET /api/v1/orders/internal/{code}`) on
every read/SSE tick, mirroring status + `order_status_events` into the
8-step timeline. This avoids a placement-time coupling (the order row is
not committed yet when it is placed) and needs no Kafka/Redis locally.
Live updates use SSE (`GET /orders/{code}/stream`, view every 5s until
terminal/~3 min) instead of WebSocket: one-way stream, plain HTTP through
the gateway. An admin-assigned partner from order-service is mirrored on every sync
(shown even before PARTNER_ASSIGNED, cleared on unassign before pickup);
with no assigned partner, assignment is simulated deterministically at
PARTNER_ASSIGNED; ETA/distance derive from status + time in step; a
4-digit delivery OTP is generated per order and shown to the customer.

Endpoints: `GET /orders/{code}`, `GET /orders/{code}/stream` (SSE),
`POST /orders/{code}/cancel` (passthrough to order-service),
`POST /orders/{code}/rating` (food + partner stars, comment, tip after
delivery), `POST /orders/{code}/tip`,
`POST /internal/orders/{code}/init` (optional explicit init).
