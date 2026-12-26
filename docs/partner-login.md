# Partner login (backend)

Username + password accounts for restaurant, delivery and admin partners,
provisioned by an admin. Customer registration/login (mobile + OTP /
password) is unchanged; partner accounts live in the same `users` table
(Flyway `V2__partner_accounts.sql` in auth-service) with a `username`,
an optional link to a restaurant (`partner_restaurant_id`) or rider
(`rider_id`), an `enabled` flag, a must-change-password flag with a
temporary-password expiry, a token version and a last-login timestamp.
Partner accounts may have no email/mobile.

All responses use the standard envelope (`{success, data, error,
correlationId, timestamp}`); the payloads below are the `data` part.

## Flow

1. **Bootstrap the first admin** (see below), or an existing admin creates
   the partner account with a temporary password.
2. Partner signs in with `POST /api/v1/auth/partner/login`. The response
   carries `mustChangePassword: true` while the temporary password is
   still in place — the client must send the partner to the
   change-password screen before anything else.
3. Partner sets a real password with `POST /api/v1/auth/change-password`.
   This revokes every existing refresh token and returns a fresh token
   pair with `mustChangePassword: false`.
4. Temporary passwords expire **48 hours** after they are set (creation,
   reset or bootstrap). After that, partner login and refresh are blocked
   until an admin resets the password.
5. Admins manage accounts under `/api/v1/auth/admin/partners`: create,
   reset password, disable, enable. An admin whose own password is still
   temporary cannot use these endpoints until they change it.

## Endpoints

### `POST /api/v1/auth/partner/login` (public)

```json
{ "username": "kitchen.one", "password": "temp-pass-123" }
```

Returns `{accessToken, refreshToken, expiresInSeconds, user,
mustChangePassword}` where `user` is the usual user view plus `username`,
`mustChangePassword`, `restaurantId` and `riderId`.

- Unknown username, wrong password and customer accounts all fail with
  the same generic `401 Invalid username or password`.
- Disabled account (correct password): `403`.
- Expired temporary password: `401` with a message telling the partner
  to ask an admin for a reset.
- Updates `lastLoginAt`; issues a normal rotating refresh session.

### `POST /api/v1/auth/change-password` (authenticated)

```json
{ "currentPassword": "temp-pass-123", "newPassword": "new-pass-456" }
```

Identity comes from the gateway-forwarded `X-User-Id`; when the token
carries a `tv` claim the gateway also forwards `X-Token-Version` and it
must still match the account, so a token issued before a reset/disable
cannot change the password. New password: minimum 8 characters (max 72),
must differ from the current one. On success the token version is
bumped, **all** refresh tokens are revoked, and a fresh token pair is
returned with `mustChangePassword: false`.

### Admin only — `/api/v1/auth/admin/partners`

Caller must be an enabled `ADMIN` who has already changed their own
temporary password (checked in auth-service from `X-User-Id`, never from
the role header alone). Non-admins get `403`.

- `GET /api/v1/auth/admin/partners` — all non-customer accounts, newest
  first: `{id, name, username, role, restaurantId, riderId, enabled,
  mustChangePassword, tempPasswordExpiresAt, createdAt, lastLoginAt,
  email, mobile}`.
- `POST /api/v1/auth/admin/partners` — `201`. Body:
  `{name, username, role: RESTAURANT|DELIVERY|ADMIN, temporaryPassword,
  restaurantId?, riderId?, email?, mobile?}`.
  - Username: `^[a-z0-9._-]{3,40}$`, stored lowercase, unique
    (case-insensitive); duplicates get `409`.
  - Temporary password: minimum 8 characters (max 72).
  - `restaurantId` is required for `RESTAURANT`. For `DELIVERY`,
    `riderId` is optional: leave it out (admin UI: "Auto-create new
    profile", the default) and a rider profile is auto-created in
    order-service from the account name plus optional
    `deliveryPhone`/`deliveryArea`/`deliveryVehicle` (defaults: mobile,
    Chennai, Bike) and linked both ways. Selecting an existing profile
    validates and links it instead. A link that does not match the role
    is stored as null.
  - Existing DELIVERY logins with no rider profile auto-create and link
    one on first delivery dashboard load (idempotent, race-safe via a
    unique `linked_user_id` index). The auth↔order internal endpoints
    require the shared `INTERNAL_SERVICE_KEY` and are never routed by
    the gateway.
  - Email/mobile are optional but must be valid and unique when given.
  - The account starts verified + enabled, `mustChangePassword: true`,
    temporary password expiring in 48 hours.
- `POST /api/v1/auth/admin/partners/{id}/reset-password`
  `{temporaryPassword}` — sets a new temporary password
  (`mustChangePassword: true`, 48-hour expiry), bumps the token version
  and revokes all refresh tokens.
- `POST /api/v1/auth/admin/partners/{id}/disable` — disables the
  account, bumps the token version and revokes all refresh tokens.
  An admin cannot disable their own account (`400`).
- `POST /api/v1/auth/admin/partners/{id}/enable` — re-enables the
  account (old refresh tokens stay revoked; the partner logs in again).

Customer account ids under these routes return `404`.

## First-admin bootstrap

There is no hardcoded admin password. To create the first admin:

1. Set `ADMIN_USERNAME` and `ADMIN_TEMP_PASSWORD` on the **auth service
   only** (already declared with `sync: false` for `suvai-auth` in
   `render.yaml`, so Render prompts for the values; locally export them
   before starting auth-service). Username must match
   `^[a-z0-9._-]{3,40}$`; the temporary password needs at least
   8 characters.
2. Start/restart auth-service. If both variables are set and **no ADMIN
   exists yet**, one is created (`mustChangePassword: true`, temporary
   password expires in 48 hours) and only the username is logged — never
   the password.
3. Sign in via `POST /api/v1/auth/partner/login` and immediately change
   the password.
4. Remove `ADMIN_TEMP_PASSWORD` (and optionally `ADMIN_USERNAME`) from
   the environment afterwards. Leaving them set is harmless — bootstrap
   is a no-op once any ADMIN exists — but removing them avoids keeping a
   stale secret around. Note it will **not** reset an existing admin's
   password; use the admin reset endpoint (or another admin) for that.

If bootstrap is skipped (invalid username/password, username already
taken by a non-admin), auth-service still starts and logs the reason
without the password.

## Security notes

- Passwords are BCrypt-hashed; temporary passwords are only ever known
  to the admin who set them and the partner who receives them — share
  them out of band, never in logs or tickets.
- Access tokens live 15 minutes and now carry a `tv` (token version)
  claim. The gateway forwards it as `X-Token-Version`; auth-service
  checks it on change-password. Other services do not check it yet, so
  **after a disable/reset/password change an already-issued access token
  can still be used for up to 15 minutes** on ordinary APIs. Refresh
  tokens, however, are revoked immediately, so the session cannot be
  extended past that window.
- Disabled accounts are blocked at partner login, customer password/OTP
  login and refresh. An expired temporary password also blocks refresh,
  so a session cannot outlive the 48-hour window without a password
  change.
- The gateway strips client-supplied `X-User-Id` / `X-User-Role` /
  `X-Token-Version` headers on public paths and overwrites them from
  the validated JWT on authenticated paths.
- Partner login errors are generic (unknown user = wrong password =
  customer account) to avoid username/role enumeration. The disabled
  and expired-temporary-password messages are only revealed after the
  correct password is presented.
