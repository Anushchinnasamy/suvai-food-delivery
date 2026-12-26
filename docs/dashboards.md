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
which the order service enforces server-side.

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
