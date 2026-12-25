
CREATE TABLE carts (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL UNIQUE,
    restaurant_id BIGINT,
    restaurant_name VARCHAR(160),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE cart_items (
    id BIGSERIAL PRIMARY KEY,
    cart_id BIGINT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    dish_id BIGINT NOT NULL,
    dish_name VARCHAR(160) NOT NULL,
    veg BOOLEAN NOT NULL DEFAULT TRUE,
    unit_price INT NOT NULL,
    addon_total INT NOT NULL DEFAULT 0,
    addons VARCHAR(500) NOT NULL DEFAULT '',
    spice_level VARCHAR(20),
    instructions VARCHAR(300),
    quantity INT NOT NULL CHECK (quantity > 0)
);
CREATE INDEX idx_cart_items_cart ON cart_items(cart_id);
