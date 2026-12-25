# payment-service (:8085, payment_db)
Simulated gateway, idempotent by Idempotency-Key. Methods UPI/CARD/
NETBANKING/COD/WALLET. Decline simulation: UPI fail@okbank, card ending 0002.
Endpoints: POST /api/v1/payments, POST /{id}/refund,
POST /refund-by-order/{orderId}, GET /{id}, GET /by-order/{orderId}.
