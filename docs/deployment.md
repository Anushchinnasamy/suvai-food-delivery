# Suvai deployment guide

Vercel hosts the **frontend only**. The Spring Boot microservices and
PostgreSQL need a backend host. Recommended free/cheap combo:
**Vercel (frontend) + Railway or Render (backend) + Neon (Postgres)**.

## 1. Database — Neon (or Supabase)

1. Create a Neon project; create 8 databases: `auth_db`, `catalog_db`,
   `cart_db`, `order_db`, `payment_db`, `tracking_db`,
   `notification_db`, `profile_db` (or reuse one database with the
   `*_DB_URL` variables pointing at separate databases — database per
   service is the design).
2. For each, build a JDBC URL:
   `jdbc:postgresql://<host>/<db>?sslmode=require`
3. Note the username/password for `DB_USERNAME` / `DB_PASSWORD`.
   Flyway migrations + seeders run automatically on service startup.

## 2. Backend — Railway / Render

Deploy each module in `backend/` as its own service
(`api-gateway`, `auth-service`, `catalog-service`, `cart-service`,
`order-service`, `payment-service`, `tracking-service`,
`notification-service`, `profile-service`).

- Build: `mvn -pl <service> -am -DskipTests package`
  (from `backend/`), start:
  `java -jar <service>/target/<service>-0.1.0-SNAPSHOT.jar`
- Railway: one service per module from the same repo, root directory
  `backend`, custom build/start commands above. Use Railway private
  networking URLs for the `*_SERVICE_URL` variables.
- Render: one Web Service per module (free tier sleeps — first request
  will be slow; fine for demos).
- Only the **gateway** needs a public URL. Other services should stay
  private/internal where the platform allows.

Environment variables per service (names only):

- All: `DB_USERNAME`, `DB_PASSWORD`, `JWT_SECRET` (≥32 chars)
- Each service: its `*_DB_URL`; gateway also `CORS_ALLOWED_ORIGINS`
  (include your Vercel domain, e.g.
  `https://suvai-food-delivery.vercel.app`)
- Service discovery URLs: `AUTH_SERVICE_URL`, `CATALOG_SERVICE_URL`,
  `CART_SERVICE_URL`, `ORDER_SERVICE_URL`, `PAYMENT_SERVICE_URL`,
  `TRACKING_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`,
  `PROFILE_SERVICE_URL`
- Optional: `GEMINI_API_KEY`, `GEMINI_MODEL` (catalog-service);
  `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
  (payment-service, test keys)
- Ports: platforms inject `PORT`; map it if needed via the service's
  `*_PORT` variable / `server.port` configuration.

Health check: `GET /actuator/health` on the gateway.

## 3. Frontend — Vercel

1. Vercel → Add New Project → import the GitHub repo.
2. **Root Directory:** `frontend` · Framework preset: **Vite**
   (`frontend/vercel.json` already sets build/output/SPA rewrite).
3. Environment variable: `VITE_API_URL=https://<your-gateway-host>`
   (no trailing slash). Redeploy after changing it — Vite inlines it
   at build time.
4. Deploy → you get `https://<project>.vercel.app`. Add a custom
   domain later under Project → Settings → Domains if desired.
5. Make sure the gateway `CORS_ALLOWED_ORIGINS` contains the exact
   Vercel origin, then restart the gateway.

Without `VITE_API_URL` the deployed site loads the design but API
calls fail (they would target the Vercel origin itself).

## 4. Smoke test

1. Open the Vercel URL → home loads restaurants/dishes.
2. Register/login with OTP (demo OTP flow), add a dish, checkout COD.
3. Order celebration → tracking; AI assistant answers (Gemini badge if
   key set, otherwise local picks); group order create/join/split.


Live: frontend https://suvai-food-delivery.vercel.app, gateway https://suvai-api-gateway.onrender.com (Render free).
