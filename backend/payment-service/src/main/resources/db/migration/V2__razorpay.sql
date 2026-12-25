-- Razorpay test/live integration: provider tracking + webhook idempotency.
ALTER TABLE payments ADD COLUMN provider VARCHAR(20) NOT NULL DEFAULT 'simulated';
ALTER TABLE payments ADD COLUMN razorpay_order_id VARCHAR(60);
ALTER TABLE payments ADD COLUMN razorpay_payment_id VARCHAR(60);
ALTER TABLE payments ADD COLUMN razorpay_refund_id VARCHAR(60);
CREATE INDEX idx_payments_razorpay_order ON payments(razorpay_order_id);
CREATE INDEX idx_payments_razorpay_payment ON payments(razorpay_payment_id);

CREATE TABLE payment_webhook_events (
    id BIGSERIAL PRIMARY KEY,
    event_id VARCHAR(80) NOT NULL UNIQUE,
    event_type VARCHAR(60) NOT NULL,
    order_id VARCHAR(40),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
