# Suvai Admin Management

The admin dashboard (`#admin`, admin role only, isolated shell — no
customer screens) manages the complete platform. **Every create,
edit, deactivate and assignment calls a real backend API, persists in
PostgreSQL, and reloads from the backend.** Nothing is stored in
localStorage or mocked. Every admin endpoint is role-checked
server-side (auth re-checks the caller in the database; catalog and
order services require the gateway-forwarded `X-User-Role: ADMIN`,
which the gateway sets from the JWT and strips from client requests).

## Tabs

Overview (stat cards + real-data charts), Users, Restaurants,
Delivery Partners, Menu Items, Orders, Partner Accounts, System
Health, Profile.

Charts (custom SVG/CSS, animated, responsive): orders & revenue
trend (14 days), orders by status donut, top restaurants, orders by
city/area, delivery partner workload, veg vs non-veg, menu by meal,
restaurants by area. Data comes from backend aggregations
(`GET /api/v1/orders/admin/stats`, `GET /api/v1/catalog/admin/stats`).

## APIs

### Users — auth-service (`/api/v1/auth`)
- `GET /admin/users?search=&role=`
- `POST /admin/users` — create customer (email+mobile) or partner
  (username + temporary password, forced change, 48h expiry)
- `PUT /admin/users/{id}` — edit incl. role/enabled/links
- `DELETE /admin/users/{id}` — safely deactivate (row kept, sessions revoked)
- `POST /admin/users/{id}/reset-password`
- `PUT /me` — admin's own profile

Self-disable/demote and last-enabled-admin removal are rejected.

### Restaurants & menu items — catalog-service (`/api/v1/catalog/admin`)
- `GET/POST /restaurants`, `PUT/DELETE /restaurants/{id}`
- `GET/POST /dishes`, `PUT/DELETE /dishes/{id}`
- `GET /stats` (counts + restaurantsByArea, dishesByMeal, vegSplit)

Delete = deactivate (`active=false` / `available=false`, Flyway V4).
Inactive restaurants and unavailable dishes disappear from all
customer catalog reads and cannot be ordered. Catalog admin GETs
require a JWT at the gateway (excluded from public catalog browsing).

### Delivery partners, orders, assignment — order-service (`/api/v1/orders/admin`)
- `GET/POST /delivery-partners`, `PUT/DELETE /delivery-partners/{id}`
  (Flyway V2 `delivery_partners` table; delete deactivates)
- `GET /orders?search=&status=` — complete order list
- `GET /stats` — counts/revenue + trend, ordersByStatus,
  topRestaurants, ordersByCity, partnerWorkload, vegSplit
  (Asia/Kolkata days; trend revenue excludes cancelled/payment-pending)
- `POST /orders/{code}/status` — legal next step or cancel, same
  refund/COD/notification side effects as the customer flow
- `POST /orders/{code}/assign {deliveryPartnerId}` — partner must be
  active + online; assignment stored on the order (`assigned_partner_id`,
  `assigned_at`); from PREPARING/WAITING_PARTNER_ASSIGNMENT the order
  moves to PARTNER_ASSIGNED
- `GET /orders/{code}` — complete order detail for the admin
  click-through view: stored order (items, bill, payment, instructions,
  status-event timeline, assigned partner, COD amount to collect) plus
  best-effort enrichment — customer account name/email/mobile from
  auth-service, restaurant area/cuisines/rating from catalog-service
  (restaurants have no phone field), and group-order code/host/member
  split from cart-service when the order came from a group. Enrichment
  failures degrade to the stored order data, never an error.
- `POST /orders/{code}/unassign` — before pickup only

Background progression moves orders PLACED → ACCEPTED → PREPARING →
WAITING_PARTNER_ASSIGNMENT (labelled "Waiting for partner assignment")
and stops there until an admin assigns a partner; after assignment it
completes PARTNER_ASSIGNED → PICKED_UP → ON_THE_WAY → NEARBY →
DELIVERED server-side (default pickup 2m, delivered ~5m after
assignment), even with no browser open. Customer tracking shows the assigned
partner (name/phone/vehicle) synced from the order; the simulated
partner remains only as a fallback for unassigned orders already past
PARTNER_ASSIGNED.

### Partner accounts — auth-service
Existing `/api/v1/auth/admin/partners` create/reset/disable/enable.
Delivery accounts link to a delivery partner created in the Delivery
Partners tab; restaurant accounts link to a restaurant.

## Admin profile & ordering food

Profile tab: edit own name/email/mobile (`PUT /api/v1/auth/me`),
change password, logout. Admin accounts manage the platform only —
to order food, log out and sign in with a separate customer account.

## Verification note

Frontend builds (`npm run build`). Backend unit tests were added in
auth/catalog/order/tracking/gateway but could not be run on the build
machine (no JDK/Maven); run `mvn test` in `backend/` on a JDK 21
machine / CI before relying on them.
