# cart-service (:8083, cart_db)
Per-user cart (X-User-Id from gateway), one-restaurant rule (409 + replace),
server-side pricing via catalog-service internal dish lookup
(CATALOG_SERVICE_URL, default http://localhost:8082).
Bill: subtotal + delivery Rs.29 (FREE >= Rs.299) + GST 5% + platform fee Rs.5.
Endpoints: GET/DELETE /api/v1/cart, POST /items, POST /replace,
PUT/DELETE /items/{id}, internal GET/DELETE /internal/{userId} (order-service).
