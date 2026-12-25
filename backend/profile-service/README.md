# profile-service

Phase 4. Port 8088, PostgreSQL `profile_db` (Flyway). Gateway routes
`/api/v1/profile/**`, `/api/v1/wallet/**`, `/api/v1/referrals/**`
(addresses/favourites/coupons/settings/help/payment-methods/loyalty nest
under `/profile`).

- Profile summary + edit display name (identity from auth-service internal API).
- Addresses CRUD + set-default; favourites add/remove/toggle/list
  (enriched from catalog-service, failure-tolerant).
- Wallet: balance, simulated top-up, append-only ledger, internal
  debit/credit with balance guard + idempotency keys (order-service wallet
  payments really debit; wallet cancellations credit back).
- Coupons view (consistent with order-service coupon seeds).
- Referrals: own code, Rs.100 credited to referrer after the referred
  user's first delivered order (order-service calls
  `POST /api/v1/profile/internal/order-delivered` on DELIVERED, which also
  earns loyalty points, 1 per Rs.10, once per order).
- Settings (notifications, veg-only, language), help FAQs + requests,
  saved payment methods (masked only, full detail never stored).

No Docker/Kafka/Redis locally.
