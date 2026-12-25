-- Group orders: a host creates a shareable 6-char code, members join and add
-- their own items (single-restaurant rule), host locks, bill is split.
CREATE TABLE group_orders (
    id BIGSERIAL PRIMARY KEY,
    code VARCHAR(6) NOT NULL UNIQUE,
    host_user_id BIGINT NOT NULL,
    host_name VARCHAR(80) NOT NULL,
    restaurant_id BIGINT,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'LOCKED', 'CANCELLED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE group_members (
    id BIGSERIAL PRIMARY KEY,
    group_id BIGINT NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL,
    display_name VARCHAR(80) NOT NULL,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (group_id, user_id)
);
CREATE TABLE group_items (
    id BIGSERIAL PRIMARY KEY,
    group_id BIGINT NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL,
    dish_id BIGINT NOT NULL,
    dish_name VARCHAR(160) NOT NULL,
    restaurant_id BIGINT NOT NULL,
    restaurant_name VARCHAR(160) NOT NULL,
    unit_price INT NOT NULL,
    quantity INT NOT NULL CHECK (quantity > 0),
    added_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_group_members_group ON group_members(group_id);
CREATE INDEX idx_group_items_group ON group_items(group_id);
CREATE INDEX idx_group_items_group_user ON group_items(group_id, user_id);
