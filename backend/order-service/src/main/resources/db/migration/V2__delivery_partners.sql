
-- Admin-managed delivery partners. Deleting a partner in the admin API
-- only deactivates the row (active=false, online=false); the row stays so
-- historical order assignments keep resolving.
CREATE TABLE delivery_partners (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    phone VARCHAR(20) NOT NULL,
    area VARCHAR(120) NOT NULL,
    vehicle VARCHAR(120),
    online BOOLEAN NOT NULL DEFAULT FALSE,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    linked_user_id BIGINT,
    rating DOUBLE PRECISION NOT NULL DEFAULT 0
        CHECK (rating >= 0 AND rating <= 5),
    trips INT NOT NULL DEFAULT 0 CHECK (trips >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_delivery_partners_active_online
    ON delivery_partners(active, online);

ALTER TABLE orders
    ADD COLUMN assigned_partner_id BIGINT
        REFERENCES delivery_partners(id) ON DELETE SET NULL,
    ADD COLUMN assigned_at TIMESTAMPTZ;
CREATE INDEX idx_orders_assigned_partner ON orders(assigned_partner_id);
CREATE INDEX idx_orders_created_at ON orders(created_at DESC);
