# Kafka & Redis — Production Design (documented, not run locally)

This repo is intentionally **lightweight**: it runs directly in VS Code with
only JDK 21, Maven and Node — **no Docker, no Kafka broker, no Redis server**.
Kafka and Redis are part of the *production design* below so the architecture
can be explained honestly in interviews and swapped in later without changing
service boundaries or event/key contracts.

> **Honest interview phrasing:** "The system is designed for Kafka and Redis
> in production. The local profile uses in-process equivalents — Spring
> application events, an in-memory cache, an in-memory token bucket and
> database tables — so it runs on a laptop without Docker. The event
> envelopes, topic names, Redis key designs and TTLs are already defined, so
> swapping in the real infrastructure is a configuration/adapter change, not
> a redesign."

## 1. Kafka — event-driven flows (production)

Services never call each other synchronously for side effects. A service
commits its state change and an event; downstream services react
asynchronously. This decouples ordering from notifications, tracking and
refunds, and lets each consumer scale and fail independently.

### Topics and events

| Topic | Key | Events | Producer | Consumers |
|---|---|---|---|---|
| `order.events` | `orderId` | `order.placed`, `order.accepted`, `order.preparing`, `order.ready`, `order.cancelled`, `order.delivered` | order-service | tracking, notification, profile (loyalty/referral) |
| `payment.events` | `orderId` | `payment.succeeded`, `payment.failed`, `payment.refunded` | payment-service | order (confirm/release), notification |
| `delivery.events` | `orderId` | `partner.assigned`, `partner.picked_up`, `partner.nearby`, `partner.location_updated` | tracking-service | notification, order (status projection) |
| `notification.commands` | `userId` | `notification.send` (push/SMS/email intents) | any service | notification-service |
| `catalog.events` | `restaurantId` | `menu.updated`, `restaurant.availability_changed` | catalog-service | cart (price revalidation), cache invalidators |

Event payload = the `EventEnvelope` already in `backend/common`:
`eventId` (UUID), `eventType`, `aggregateId` (orderId), `occurredAt`,
`correlationId`, `payload`. Consumers must tolerate unknown fields
(additive schema evolution only).

### Transactional outbox (no dual-write problem)

Writing to the DB *and* publishing to Kafka in one request can half-fail.
Instead, in **one local DB transaction** the service writes:

1. the business row (e.g. the order), and
2. a row in an `outbox_events` table (`id, aggregate_id, event_type, payload, created_at, published_at`).

A relay (polling publisher, or Debezium CDC in a larger setup) reads
unpublished outbox rows, publishes them to Kafka, then marks them published.
Result: an event is published **iff** the transaction committed —
at-least-once delivery, never a lost or phantom event.

**Local equivalent:** the same `outbox_events` table is written in the same
transaction, and an in-process relay dispatches it as a Spring
`ApplicationEvent` to the same handler classes that would be Kafka listeners.
The outbox discipline (and its tests) stays identical; only the transport
changes.

### Partitioning and ordering

- Partition key is `orderId`, so all events for one order land on one
  partition and are consumed **in order** (placed → accepted → preparing …).
- Different orders spread across partitions for parallelism; global ordering
  is neither needed nor attempted.
- Producer: `acks=all`, idempotent producer enabled, retries with backoff.

### Consumer groups and idempotent consumers

- One consumer group per consuming service (`tracking-service`,
  `notification-service`, …): each group gets every event; instances within
  a group share partitions for scale-out.
- Delivery is **at-least-once**, so consumers are **idempotent**: each
  consumer records processed `eventId`s in a `processed_events` table
  (unique constraint) in the same transaction as its state change, and
  skips duplicates. Side effects like refunds and wallet credits also carry
  idempotency keys.
- Offsets are committed only after the DB transaction succeeds.

### Dead-letter queue (DLQ) and retries

- Transient failures: retry with exponential backoff (e.g. 1s → 5s → 30s,
  capped), using retry topics or a `RetryTemplate`.
- Poison messages (deserialization errors, repeatedly failing handlers) go
  to `<topic>.DLT` after max attempts, with the original payload, error and
  correlation id preserved for inspection and manual replay.
- Alert on DLQ depth > 0; a DLQ message is a bug or bad data, never silently
  dropped.

## 2. Redis — cache and ephemeral state (production)

Redis holds only **ephemeral, reconstructable** data — never the system of
record. Every key has a TTL; losing Redis degrades performance, not
correctness (except OTPs, which simply get re-issued).

| Use case | Key design | TTL | Why Redis |
|---|---|---|---|
| OTP storage | `otp:{mobile}` → hashed code + attempts | 5 min | Atomic expiry, attempt counting with `INCR`, no DB cleanup jobs |
| Catalog cache | `catalog:area:{areaId}:restaurants`, `catalog:restaurant:{id}:menu` | 60–300 s, invalidated on `catalog.events` | Home/menu reads are the hottest path; cache-aside with TTL + event invalidation |
| Distributed rate limiting | `ratelimit:{ip}:{route}` token bucket (Lua script) | window length | Limits must hold across gateway replicas, not per instance |
| Refresh-token / session blacklist | `blacklist:jti:{jti}` on logout/revocation | remaining token lifetime | Stateless JWTs still need instant revocation |
| Tracking location cache | `tracking:order:{orderId}:location` (latest partner lat/lng + timestamp) | ~2 min, refreshed on update | High-frequency writes, read by tracking screen; history stays in DB |
| Cart session (optional) | `cart:{userId}` | 24 h | Fast reads; order placement re-prices from catalog, so staleness is safe |

Patterns: cache-aside (read-through on miss), write-through invalidation on
menu changes, namespaced keys, no unbounded structures, `maxmemory` with
`allkeys-lru` eviction for cache data.

**Local equivalents:** OTPs in a DB table with an expiry column and attempt
counter; catalog cached in an in-memory TTL map (e.g. Caffeine/`ConcurrentHashMap`
with expiry); gateway rate limiting is the in-memory token bucket already
implemented in `RateLimitFilter`; token blacklist is a DB table checked on
refresh; latest partner location is a column/row updated in the tracking DB.

## 3. Local lightweight vs production swap-in

| Concern | Local profile (this repo, VS Code) | Production design |
|---|---|---|
| Event transport | In-process Spring `ApplicationEvent` via outbox relay | Kafka topics above, same `EventEnvelope` |
| Outbox | `outbox_events` table + polling relay (in-process dispatch) | Same table + relay/CDC publishing to Kafka |
| Consumer idempotency | `processed_events` table, same handlers | Same, with Kafka consumer groups + offsets |
| Failure handling | Retry with backoff, failed rows parked in outbox with error | Retry topics + DLQ (`<topic>.DLT`) |
| OTP store | DB table, expiry column, hashed codes | Redis `otp:{mobile}`, 5-min TTL |
| Catalog cache | In-memory TTL cache | Redis cache-aside + event invalidation |
| Rate limiting | In-memory token bucket in gateway (implemented) | Redis token bucket via Lua, shared across replicas |
| Token revocation | DB blacklist table | Redis `blacklist:jti:{jti}` with TTL |
| Partner location | Latest-location row in tracking DB | Redis `tracking:order:{id}:location`, DB keeps history |
| Database | PostgreSQL installed locally, database per service (no Docker) | PostgreSQL (managed/HA), database per service |
| Runtime | `mvn spring-boot:run` per service + `npm run dev` | Containers/orchestration (not part of this repo) |

The swap-in points are deliberately narrow: an `EventPublisher` interface
(local: Spring events; prod: Kafka producer), cache/OTP/blacklist interfaces
(local: DB/in-memory; prod: Redis), and Spring profiles
(`local` vs `prod`) selecting the adapters and datasource. Business logic,
event contracts and key designs do not change.

## 4. Production-only configuration (reference, not used locally)

```properties
# Kafka (production profile only)
spring.kafka.bootstrap-servers=${KAFKA_BOOTSTRAP_SERVERS}
spring.kafka.producer.acks=all
spring.kafka.producer.properties.enable.idempotence=true
spring.kafka.consumer.enable-auto-commit=false
spring.kafka.consumer.auto-offset-reset=earliest

# Redis (production profile only)
spring.data.redis.host=${REDIS_HOST}
spring.data.redis.port=6379
spring.data.redis.password=${REDIS_PASSWORD}

# PostgreSQL (local: installed directly, no Docker; production: managed/HA)
spring.datasource.url=jdbc:postgresql://${DB_HOST}:5432/order_db
spring.datasource.username=${DB_USERNAME}
spring.datasource.password=${DB_PASSWORD}
```

These values are documentation only. Nothing in the local build reads them,
and no Kafka/Redis/PostgreSQL dependency is on the local classpath.
