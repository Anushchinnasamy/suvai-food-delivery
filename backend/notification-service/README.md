# notification-service

Phase 4. Port 8087, PostgreSQL `notification_db` (Flyway), gateway route
`/api/v1/notifications/**`.

- `POST /api/v1/notifications/internal` — service-to-service create
  `{userId,type,title,body,orderId}` (order-service calls it on every
  status change, failure-tolerant).
- `GET /api/v1/notifications` — list (seeds a welcome notification once).
- `GET /api/v1/notifications/unread-count`, `PUT /{id}/read`, `PUT /read-all`.

No Docker/Kafka/Redis locally; production fan-out design is documented in
`../../docs/kafka-redis-production-design.md`.
