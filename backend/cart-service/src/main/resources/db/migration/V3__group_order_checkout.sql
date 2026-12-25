-- Group checkout: host places the locked group through normal checkout;
-- the group then records the placed order code for all members.
ALTER TABLE group_orders ADD COLUMN IF NOT EXISTS order_code VARCHAR(40);
ALTER TABLE group_orders ADD COLUMN IF NOT EXISTS ordered_at TIMESTAMPTZ;
ALTER TABLE group_orders DROP CONSTRAINT IF EXISTS group_orders_status_check;
ALTER TABLE group_orders ADD CONSTRAINT group_orders_status_check
    CHECK (status IN ('OPEN', 'LOCKED', 'ORDERED', 'CANCELLED'));
