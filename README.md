# Suvai — Microservices Edition (Model 2)

Full-stack food-delivery platform: **React + TypeScript frontend** and
**Java 21 / Spring Boot 3 microservices** (API gateway + 8 services),
each service with its own **PostgreSQL** database.

**Lightweight by design:** everything runs directly in **VS Code** with
only JDK 21, Maven, Node and a local PostgreSQL install.
**No Docker. No Kafka broker. No Redis server. No H2.**
Kafka and Redis exist only in the documented production design —
[`docs/kafka-redis-production-design.md`](docs/kafka-redis-production-design.md) —
with in-process equivalents used locally so a normal laptop stays fast.

All five phases are complete: foundation/gateway, auth + catalog,
cart + order + payment, tracking + notification + profile, and final
verification + handover (this README, Postman collection, end-to-end run).

## Two working models

| | Model 1 | Model 2 (this repo) |
|---|---|---|
| What | Production-polished customer website | Full-stack microservices codebase |
| Purpose | Portfolio / public demo | GitHub, interviews, real architecture |
| Status | Complete, tested, kept untouched | Complete (Phases 1–5) |

**Design-parity rule:** Model 2's frontend reuses the exact design,
fonts, colours, layout and animations of Model 1. No redesign — the
backend APIs are shaped to serve the existing UI, and screens are
verified side by side against Model 1.

## Architecture

```text
React + TypeScript frontend (Vite, Tailwind)              :5173
  Auth · Home · Menu · Cart · Checkout · Orders · Tracking · Profile
        |
        |  REST /api/v1/**  (JWT Bearer + X-Correlation-Id)
        |  SSE  /api/v1/tracking/orders/{code}/stream
        v
API Gateway (Spring Cloud Gateway)                        :8080
  routing · JWT validation · rate limiting · CORS · correlation IDs
        |
        +-- auth-service          :8081   PostgreSQL auth_db
        +-- catalog-service       :8082   PostgreSQL catalog_db
        +-- cart-service          :8083   PostgreSQL cart_db
        +-- order-service         :8084   PostgreSQL order_db
        +-- payment-service       :8085   PostgreSQL payment_db
        +-- tracking-service      :8086   PostgreSQL tracking_db
        +-- notification-service  :8087   PostgreSQL notification_db
        +-- profile-service       :8088   PostgreSQL profile_db

Shared library: backend/common (ApiResponse envelope, error codes,
correlation IDs, event envelope, roles).

Local profile:  in-process Spring events + transactional outbox table,
                in-memory TTL cache + token-bucket rate limiter, DB
                tables for OTP / refresh tokens — nothing extra to run.
Production design (documented only, NOT run locally):
                Kafka topics + outbox relay, Redis (OTP / cache / rate
                limits / blacklist / tracking), PostgreSQL per service.
                See docs/kafka-redis-production-design.md
```

How a request flows: the frontend only ever talks to the gateway
(Vite proxies `/api` to `:8080`). The gateway validates the JWT
(public paths: auth register/login/OTP/refresh and catalog GETs),
forwards `X-User-Id` / `X-User-Role`, applies per-IP token-bucket rate
limiting, adds a correlation ID, and routes by path prefix. Services
trust the forwarded identity headers (they are not exposed directly in
production) and call each other over REST for synchronous needs
(cart → catalog for prices, order → cart/payment/profile/notification,
tracking → order, profile → auth/catalog). Side effects that would be
Kafka events in production go through the outbox/in-process events
locally. Roles: `CUSTOMER`, `RESTAURANT`, `DELIVERY`, `ADMIN`.

## Prerequisites

- **JDK 21** (Temurin recommended) — `java -version`
- **Maven 3.9+** — `mvn -version`
- **Node 20+** and npm — `node -v`
- **PostgreSQL** installed locally with `psql` on PATH — `psql --version`

No Docker, no Kafka, no Redis.

## Database setup (one time)

PostgreSQL runs directly on your laptop (no Docker). Create the eight
service databases once, from the repo root:

```bash
psql -U postgres -f db/create-databases.sql
```

This creates `auth_db`, `catalog_db`, `cart_db`, `order_db`,
`payment_db`, `tracking_db`, `notification_db`, `profile_db`.
(If a database already exists, psql prints an error for that line and
continues — that is fine.) Flyway creates the tables automatically on
first service start; catalog-service seeds 6 areas × 8 restaurants
with menus, and order-service seeds coupons (`SUVAI50`, `FIRST100`,
`FREEDEL`, `WELCOME20`), if their tables are empty.

## Environment variables

Every setting has a localhost default, so the only variable most
people must set is `DB_PASSWORD` (your local PostgreSQL password;
default `postgres`). Set it in **each backend terminal** before
starting a service:

```powershell
# Windows PowerShell
$env:DB_PASSWORD = "your-postgres-password"
```

```bash
# macOS / Linux / Git Bash
export DB_PASSWORD=your-postgres-password
```

| Variable | Default | Used by |
|---|---|---|
| `DB_USERNAME` | `postgres` | all services |
| `DB_PASSWORD` | `postgres` | all services — set to your local password |
| `AUTH_DB_URL`, `CATALOG_DB_URL`, `CART_DB_URL`, `ORDER_DB_URL`, `PAYMENT_DB_URL`, `TRACKING_DB_URL`, `NOTIFICATION_DB_URL`, `PROFILE_DB_URL` | `jdbc:postgresql://localhost:5432/<service>_db` | respective service |
| `JWT_SECRET` | dev-only default (≥32 chars) | auth (issuer) + gateway (validator) — must match |
| `DEMO_OTP_ENABLED` | `true` | auth — returns the simulated OTP in the response |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | gateway |
| `RATE_LIMIT_CAPACITY` / `RATE_LIMIT_REFILL_PER_MINUTE` | `120` / `120` | gateway |
| `ORDER_DEMO_PROGRESSION_ENABLED` / `ORDER_PROGRESSION_INTERVAL_SECONDS` | `true` / `25` | order — simulated status progression |
| `PAYMENT_PROVIDER` | blank | payment — `razorpay` or `simulated`; blank = Razorpay when keys are set, else simulated |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | blank | payment — Razorpay API keys (test keys start `rzp_test_`) |
| `RAZORPAY_WEBHOOK_SECRET` | blank | payment — secret for verifying Razorpay webhook signatures |
| `CATALOG_CACHE_TTL_SECONDS`, `CATALOG_SEED_ENABLED` | `60`, `true` | catalog |
| `*_SERVICE_URL` / `*_SERVICE_URI` | `http://localhost:808x` | inter-service / gateway routing overrides |
| `GATEWAY_PORT`, `AUTH_PORT`, … `PROFILE_PORT` | `8080`–`8088` | port overrides |

See `.env.example` for the full list. Production Kafka/Redis settings
are documented in `docs/kafka-redis-production-design.md` and are not
read by the local build.

## Run it in VS Code

Open this folder in VS Code. You need **10 terminals** for the full
stack (gateway + 8 services + frontend): **Terminal → New Terminal**
(or `` Ctrl+` ``) for each. In every backend terminal, set
`DB_PASSWORD` first (above) if your PostgreSQL password is not
`postgres`. Start order does not matter much, but gateway + auth +
catalog first lets you log in and browse earliest.

```bash
# Terminal 1 — API gateway (:8080)
cd backend && mvn -pl api-gateway -am spring-boot:run

# Terminal 2 — auth-service (:8081)
cd backend && mvn -pl auth-service -am spring-boot:run

# Terminal 3 — catalog-service (:8082)
cd backend && mvn -pl catalog-service -am spring-boot:run

# Terminal 4 — cart-service (:8083)
cd backend && mvn -pl cart-service -am spring-boot:run

# Terminal 5 — order-service (:8084)
cd backend && mvn -pl order-service -am spring-boot:run

# Terminal 6 — payment-service (:8085)
cd backend && mvn -pl payment-service -am spring-boot:run

# Terminal 7 — tracking-service (:8086)
cd backend && mvn -pl tracking-service -am spring-boot:run

# Terminal 8 — notification-service (:8087)
cd backend && mvn -pl notification-service -am spring-boot:run

# Terminal 9 — profile-service (:8088)
cd backend && mvn -pl profile-service -am spring-boot:run

# Terminal 10 — frontend (:5173)
cd frontend && npm install && npm run dev   # npm install first time only
```

Wait for each service to log `Started ...Application`, then open
**http://localhost:5173**. Health check:
`http://localhost:8080/actuator/health`.

**Running a subset:** you do not need all 10 for every task.
Gateway + auth + catalog + frontend is enough to register, log in and
browse home/menu. Add cart + order + payment for checkout, tracking
for live status, notification + profile for alerts/wallet/profile.
Screens whose service is down show an error toast instead of crashing.

**First run note:** the first `mvn` run downloads dependencies and
compiles the shared `common` module (`-am` = also make dependencies),
so it takes a few minutes. Later starts are much faster. Stop a
service with `Ctrl+C` in its terminal.

## Demo OTP (no SMS is sent)

Login is mobile + OTP. While `DEMO_OTP_ENABLED=true` (local default),
the OTP is **shown on the OTP screen** and returned as `demoOtp` with
`demo: true` in the API response — type that 6-digit code to log in.
Behind the scenes it is still real: hashed storage, 5-minute expiry,
attempt limit. Set `DEMO_OTP_ENABLED=false` when a real SMS provider
is connected. Password login also works if you set a password at
registration.

## Test on your phone (same Wi-Fi)

Vite is configured with `host: true`, so `npm run dev` prints a
**Network** URL like `http://192.168.1.5:5173`. Open that exact URL in
your phone browser (phone and laptop on the same Wi-Fi). API calls are
proxied by Vite to the gateway on the laptop, so login, catalog, cart,
checkout and tracking all work from the phone too. If it does not
load, allow Node.js through the Windows firewall when prompted, and
check both devices are on the same network (not mobile data / guest
Wi-Fi).

## API summary

All paths are through the gateway (`http://localhost:8080`). Catalog
GETs and auth register/login/OTP/refresh are public; everything else
needs `Authorization: Bearer <accessToken>`. Responses use a common
envelope: `{ success, data, error, correlationId }`.
A ready-to-import Postman collection is at
[`postman/suvai-microservices.postman_collection.json`](postman/suvai-microservices.postman_collection.json)
(`baseUrl` + `token` variables; the OTP-verify/login test script saves
the token automatically).

| Service | Port | DB | Key endpoints |
|---|---|---|---|
| api-gateway | 8080 | — | routing, JWT validation, rate limiting, CORS, `/actuator/health` |
| auth-service | 8081 | `auth_db` | `POST /api/v1/auth/register`, `/otp/request`, `/otp/verify`, `/login`, `/refresh`, `/logout`, `GET /api/v1/auth/me` |
| catalog-service | 8082 | `catalog_db` | `GET /api/v1/catalog/areas`, `/categories`, `/restaurants?area=…`, `/restaurants/{id}`, `/restaurants/{id}/menu` |
| cart-service | 8083 | `cart_db` | `GET/DELETE /api/v1/cart`, `POST /api/v1/cart/items`, `POST /api/v1/cart/replace`, `PUT/DELETE /api/v1/cart/items/{itemId}` |
| order-service | 8084 | `order_db` | `POST/GET /api/v1/orders`, `GET /api/v1/orders/{code}`, `POST /api/v1/orders/{code}/cancel`, `/advance`, `GET …/reorder`, `…/invoice`, `GET /api/v1/orders/coupons`, `POST /api/v1/checkout/validate-coupon` |
| payment-service | 8085 | `payment_db` | `POST /api/v1/payments`, `GET /api/v1/payments/config`, `POST /api/v1/payments/razorpay/verify`, `POST /api/v1/payments/razorpay/webhook` (public, signature-verified), `GET /api/v1/payments/{id}`, `GET /api/v1/payments/by-order/{orderId}`, `POST …/{id}/refund`, `POST …/refund-by-order/{orderId}` |
| tracking-service | 8086 | `tracking_db` | `GET /api/v1/tracking/orders/{code}`, `GET …/stream` (SSE), `POST …/cancel`, `…/rating`, `…/tip` |
| notification-service | 8087 | `notification_db` | `GET /api/v1/notifications`, `GET …/unread-count`, `PUT …/{id}/read`, `PUT …/read-all` |
| profile-service | 8088 | `profile_db` | `GET/PUT /api/v1/profile`, `/profile/addresses`, `/profile/favourites`, `/profile/coupons`, `/profile/loyalty`, `/profile/settings`, `/profile/help/*`, `/profile/payment-methods`, `GET /api/v1/wallet`, `POST /api/v1/wallet/topup`, `GET /api/v1/referrals` |

Order placement and payments require an `Idempotency-Key` header.
Simulated payment decline: UPI id containing `fail@okbank`, or a card
number ending `0002`.

## Tests

```bash
cd backend && mvn test          # unit tests, mocked repositories, no DB needed
cd frontend && npm run build    # TypeScript check + production build
```

## Interview talking points

- **Microservice boundaries:** one service per business capability
  (auth, catalog, cart, order, payment, tracking, notification,
  profile) behind a single gateway; the frontend knows only the
  gateway. Boundaries follow data ownership, not screens.
- **Database-per-service:** 8 PostgreSQL databases, no shared tables,
  no cross-service joins — services exchange IDs and call APIs.
  Flyway migrations per service, `ddl-auto: validate` so schema drift
  fails fast at startup.
- **JWT + refresh rotation:** short-lived (15 min) HS256 access tokens
  validated at the gateway; 30-day refresh tokens stored hashed,
  rotated on every use, with reuse detection revoking the whole
  session family. Identity is forwarded as `X-User-Id`/`X-User-Role`.
- **Gateway rate limiting:** per-IP token bucket (120/min default) at
  the edge, plus CORS and correlation IDs propagated to every service
  log line. Locally in-memory; in production the same design moves to
  Redis so limits are shared across gateway instances.
- **Server-side pricing:** the client never sends prices. Cart and
  order totals are recomputed from catalog data (item subtotal,
  delivery fee, GST, platform fee, coupon discount, tip) on the
  server, so a tampered client cannot change what it pays.
- **Idempotency:** order placement, payments and wallet movements
  require/store idempotency keys — a retried request replays the
  original result instead of double-charging or double-debiting.
- **Order state machine:** `PLACED → ACCEPTED → PREPARING →
  PARTNER_ASSIGNED → PICKED_UP → ON_THE_WAY → NEARBY → DELIVERED`
  (plus `CANCELLED`), with every transition recorded as a status
  event; invalid transitions are rejected, cancellation triggers
  refund/wallet-credit compensation.
- **Transactional outbox events:** state change + `outbox_events` row
  commit in one local transaction (no dual-write). Locally an
  in-process relay dispatches Spring events; in production the same
  outbox feeds Kafka topics — see
  [`docs/kafka-redis-production-design.md`](docs/kafka-redis-production-design.md).
- **In-memory cache + Redis design:** catalog reads use an in-memory
  TTL cache locally; the production design maps each use (OTP, cache,
  rate limits, token blacklist, tracking) to Redis keys/TTLs without
  changing service code contracts.
- **Kafka design:** topic/key/consumer table, ordering by `orderId`
  partition key, at-least-once delivery with idempotent consumers —
  documented, deliberately not run locally (laptop-friendly).
- **SSE tracking:** live order status over Server-Sent Events
  (`text/event-stream`) with an authenticated fetch stream — simpler
  than WebSockets for one-way server→client updates, works through
  the gateway and the Vite proxy.
- **Wallet ledger:** append-only transactions with balance guard and
  idempotency keys; top-up, order debit and cancellation credit are
  ledger entries, never in-place balance edits, so the balance is
  always auditable/reconcilable.
- **One-restaurant cart rule, coupon engine, referral/loyalty:**
  cart replacement flow, percent/flat/free-delivery coupons validated
  server-side, referral credit + loyalty points on first delivered
  order.

## Honest limitations

- **Simulated externals:** OTP is shown in-app (no SMS); payments are
  Razorpay test mode when test keys are set (no real money) and
  simulated otherwise (decline triggers documented above),
  delivery-partner assignment/ETA and order-status progression are
  simulated on a timer (`ORDER_DEMO_PROGRESSION_*`), wallet top-up is
  simulated. The interfaces match what real providers would use.
- **No Docker/Kafka/Redis — by choice:** to keep the laptop run
  lightweight. They are production-design documents here, not running
  infrastructure; do not claim otherwise in interviews.
- **Local-only:** dev JWT secret and DB password defaults, services
  trust gateway-forwarded identity headers, no TLS, no service
  discovery/load balancing (fixed localhost URLs via env vars), rate
  limiting and cache are per-instance in-memory.
- **Tests** are unit tests with mocked repositories (no database
  needed); there is no Testcontainers/contract-test suite.
- Seed catalog data is generated demo data (6 areas × 8 restaurants),
  not real restaurant data.
