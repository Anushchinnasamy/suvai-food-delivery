-- Partner (restaurant / delivery / admin) username-password accounts.
-- Additive only: existing customer rows keep working, new columns default
-- to "enabled, no password change required, token version 0".
-- Partner accounts are provisioned by an admin and may have no email or
-- mobile, so those columns become nullable (uniqueness still applies to
-- non-null values; PostgreSQL allows multiple NULLs in a unique column).

ALTER TABLE users ADD COLUMN username VARCHAR(40) UNIQUE;
ALTER TABLE users ADD COLUMN partner_restaurant_id BIGINT;
ALTER TABLE users ADD COLUMN rider_id VARCHAR(64);
ALTER TABLE users ADD COLUMN enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN temp_password_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN token_version INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN last_login_at TIMESTAMPTZ;

ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ALTER COLUMN mobile DROP NOT NULL;

CREATE INDEX idx_users_role ON users (role);
