CREATE TABLE profile_accounts (
    user_id BIGINT PRIMARY KEY,
    display_name VARCHAR(120),
    referral_code VARCHAR(20) UNIQUE,
    referred_by_code VARCHAR(20),
    wallet_balance INT NOT NULL DEFAULT 0 CHECK (wallet_balance >= 0),
    loyalty_points INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE addresses (
    id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL,
    label VARCHAR(30) NOT NULL, flat VARCHAR(120) NOT NULL, street VARCHAR(300) NOT NULL,
    landmark VARCHAR(200), city VARCHAR(80) NOT NULL DEFAULT 'Chennai', pin_code VARCHAR(10),
    receiver_name VARCHAR(120), receiver_phone VARCHAR(20),
    is_default BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_addresses_user ON addresses(user_id);
CREATE TABLE favourites (
    id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL, restaurant_id BIGINT NOT NULL,
    restaurant_name VARCHAR(160), created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(user_id, restaurant_id)
);
CREATE TABLE wallet_transactions (
    id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL,
    type VARCHAR(20) NOT NULL, amount INT NOT NULL, balance_after INT NOT NULL,
    reason VARCHAR(200) NOT NULL, order_id VARCHAR(40),
    idempotency_key VARCHAR(120) UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_wallet_tx_user ON wallet_transactions(user_id, created_at DESC);
CREATE TABLE referral_rewards (
    id BIGSERIAL PRIMARY KEY, referrer_user_id BIGINT NOT NULL, referred_user_id BIGINT NOT NULL UNIQUE,
    amount INT NOT NULL, order_id VARCHAR(40), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE loyalty_transactions (
    id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL, points INT NOT NULL,
    reason VARCHAR(200) NOT NULL, order_id VARCHAR(40) UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE user_settings (
    user_id BIGINT PRIMARY KEY,
    notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    veg_only BOOLEAN NOT NULL DEFAULT FALSE,
    language VARCHAR(20) NOT NULL DEFAULT 'en'
);
CREATE TABLE help_requests (
    id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL,
    category VARCHAR(60) NOT NULL, message VARCHAR(1000) NOT NULL,
    order_id VARCHAR(40), status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE saved_payment_methods (
    id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL,
    type VARCHAR(20) NOT NULL, label VARCHAR(80) NOT NULL, detail_masked VARCHAR(120) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
