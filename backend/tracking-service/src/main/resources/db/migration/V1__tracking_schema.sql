CREATE TABLE tracking_records (
    id BIGSERIAL PRIMARY KEY,
    order_code VARCHAR(40) NOT NULL UNIQUE,
    user_id BIGINT NOT NULL,
    restaurant_id BIGINT,
    restaurant_name VARCHAR(160),
    status VARCHAR(30) NOT NULL,
    delivery_otp VARCHAR(6) NOT NULL,
    total_distance_km DOUBLE PRECISION NOT NULL DEFAULT 3.2,
    partner_name VARCHAR(80), partner_rating DOUBLE PRECISION,
    partner_trips INT, partner_vehicle VARCHAR(60), partner_phone VARCHAR(20),
    food_rating INT, partner_rating_given INT, rating_comment VARCHAR(500),
    tip_added INT NOT NULL DEFAULT 0,
    order_created_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_tracking_user ON tracking_records(user_id);
CREATE TABLE tracking_events (
    id BIGSERIAL PRIMARY KEY,
    order_code VARCHAR(40) NOT NULL,
    status VARCHAR(30) NOT NULL,
    note VARCHAR(300),
    created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_tracking_events_order ON tracking_events(order_code, created_at);
