
CREATE TABLE coupons (
    id BIGSERIAL PRIMARY KEY,
    code VARCHAR(30) NOT NULL UNIQUE,
    description VARCHAR(200) NOT NULL,
    discount_type VARCHAR(20) NOT NULL, -- PERCENT, FLAT, FREE_DELIVERY
    discount_value INT NOT NULL DEFAULT 0,
    min_order INT NOT NULL DEFAULT 0,
    max_discount INT NOT NULL DEFAULT 0,
    active BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO coupons(code,description,discount_type,discount_value,min_order,max_discount) VALUES
 ('SUVAI50','50% OFF up to Rs.100 on orders above Rs.199','PERCENT',50,199,100),
 ('FIRST100','Flat Rs.100 OFF on orders above Rs.399','FLAT',100,399,100),
 ('FREEDEL','Free delivery on orders above Rs.149','FREE_DELIVERY',0,149,29),
 ('WELCOME20','20% OFF up to Rs.60, no minimum order','PERCENT',20,0,60);
CREATE TABLE orders (
    id BIGSERIAL PRIMARY KEY,
    order_code VARCHAR(40) NOT NULL UNIQUE,
    user_id BIGINT NOT NULL,
    restaurant_id BIGINT NOT NULL,
    restaurant_name VARCHAR(160) NOT NULL,
    status VARCHAR(30) NOT NULL,
    payment_method VARCHAR(20) NOT NULL,
    payment_status VARCHAR(30) NOT NULL,
    payment_ref VARCHAR(60),
    idempotency_key VARCHAR(120) NOT NULL UNIQUE,
    address_label VARCHAR(30), flat VARCHAR(120), street VARCHAR(300), landmark VARCHAR(200),
    city VARCHAR(80), pin_code VARCHAR(10), receiver_name VARCHAR(120), receiver_phone VARCHAR(20),
    instructions VARCHAR(400), contactless BOOLEAN NOT NULL DEFAULT FALSE,
    scheduled_at TIMESTAMPTZ,
    coupon_code VARCHAR(30),
    item_subtotal INT NOT NULL, coupon_discount INT NOT NULL DEFAULT 0,
    delivery_fee INT NOT NULL, gst INT NOT NULL, platform_fee INT NOT NULL,
    tip INT NOT NULL DEFAULT 0, total INT NOT NULL,
    eta_minutes INT NOT NULL DEFAULT 35,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_orders_user ON orders(user_id, created_at DESC);
CREATE TABLE order_items (
    id BIGSERIAL PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    dish_id BIGINT NOT NULL, dish_name VARCHAR(160) NOT NULL, veg BOOLEAN NOT NULL DEFAULT TRUE,
    unit_price INT NOT NULL, addon_total INT NOT NULL DEFAULT 0, addons VARCHAR(500) NOT NULL DEFAULT '',
    spice_level VARCHAR(20), instructions VARCHAR(300), quantity INT NOT NULL, line_total INT NOT NULL
);
CREATE TABLE order_status_events (
    id BIGSERIAL PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    from_status VARCHAR(30), to_status VARCHAR(30) NOT NULL,
    note VARCHAR(300), published BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_events_order ON order_status_events(order_id, created_at);
