
CREATE TABLE payments (
    id BIGSERIAL PRIMARY KEY,
    order_id VARCHAR(40) NOT NULL,
    user_id BIGINT NOT NULL,
    amount INT NOT NULL CHECK (amount > 0),
    method VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL,
    gateway_ref VARCHAR(60) NOT NULL,
    idempotency_key VARCHAR(120) NOT NULL UNIQUE,
    detail_masked VARCHAR(120),
    failure_reason VARCHAR(200),
    refunded_amount INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_payments_order ON payments(order_id);
CREATE INDEX idx_payments_user ON payments(user_id);
