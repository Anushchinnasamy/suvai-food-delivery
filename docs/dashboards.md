# Admin, Restaurant and Delivery dashboards

Three partner dashboards share the customer app's structure and heritage
theme. They are additive screens; existing customer flows are unchanged.

## Entry points

- Profile menu: **Admin Dashboard**, **Restaurant Dashboard**,
  **Delivery Dashboard** (sidebar on desktop, chips on mobile).
- Deep links: `#admin`, `#restaurant`, `#delivery`.
- Each dashboard header switches between the three; the mobile bottom
  tab bar stays visible and content is padded clear of it.

## Roles

The JWT already carries a role (`CUSTOMER`, `RESTAURANT`, `DELIVERY`,
`ADMIN` — see `backend/common/.../security/Role.java`). Each dashboard
checks the signed-in role and says plainly when the account is a
customer account; figures then cover only data visible to that account.
Registration currently creates customer accounts, so partner accounts
must be provisioned by updating the role in the auth database.

## Data sources (existing APIs only)

| Dashboard | APIs used |
| --- | --- |
| Admin | `GET /api/v1/catalog/restaurants`, `/areas`, `/dishes`, `GET /api/v1/orders`, gateway `/actuator/health` |
| Restaurant | Catalog restaurants + `GET /api/v1/catalog/restaurants/{id}/menu`, `GET /api/v1/orders`, `POST /api/v1/orders/{code}/advance`, `POST /api/v1/orders/{code}/cancel` |
| Delivery | `GET /api/v1/orders`, `POST /api/v1/orders/{code}/advance`, `GET /api/v1/tracking/orders/{code}` (delivery OTP check) |

Order status changes go through the existing state machine
(`PLACED → ACCEPTED → PREPARING → WAITING_PARTNER_ASSIGNMENT →
PARTNER_ASSIGNED → PICKED_UP →
ON_THE_WAY → NEARBY → DELIVERED`, cancel from `PLACED`/`ACCEPTED`),
which the order service enforces server-side. Background progression
stops at `WAITING_PARTNER_ASSIGNMENT` until assignment and at `NEARBY`
afterwards: only the assigned delivery partner marks `DELIVERED`, by
confirming the customer's OTP. Restaurant order cards/details show the
assigned partner (name/phone/vehicle/area/online/assigned time) or
"Waiting for partner assignment".

## Known API gaps (shown honestly in the UI)

- No user-directory endpoint: the Admin users section states this
  instead of inventing data.
- Orders are scoped to the signed-in account (`GET /api/v1/orders`
  returns that user's orders). A platform-wide admin/partner order
  feed needs a new role-checked backend endpoint.
- No menu-availability endpoint: restaurant availability toggles and
  the rider online switch are saved on the device
  (`localStorage`) and labelled as such.
- Earnings are computed from orders visible to the account
  (restaurant: item subtotal; delivery: delivery fee + tip).

## Partner dashboards (backend-connected)

Restaurant and Delivery dashboards are role-isolated and fully
backend-connected (no localStorage/mock data). Ownership is enforced
server-side from the auth account link (`restaurantId` / `riderId`),
resolved via the auth internal user view.

| Dashboard | APIs |
| --- | --- |
| Restaurant | `GET/PUT /api/v1/catalog/partner/restaurant`, `GET/POST /api/v1/catalog/partner/dishes`, `PUT/DELETE /api/v1/catalog/partner/dishes/{id}`, `GET /api/v1/orders/partner/restaurant/orders`, `GET .../orders/{code}`, `POST .../orders/{code}/status` |
| Delivery | `GET/PUT /api/v1/orders/partner/delivery/profile`, `POST /api/v1/orders/partner/delivery/online`, `GET /api/v1/orders/partner/delivery/orders`, `GET .../orders/{code}`, `POST .../accept`, `POST .../status`, `POST .../deliver {otp}` (OTP verified server-side against tracking-service) |

Charts (revenue/earnings trend, status donut, top dishes, workload)
are computed from the real partner order lists returned by these APIs.
