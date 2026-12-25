-- Saved payment methods gain a default flag so checkout can preselect the
-- user's preferred UPI/card. Existing rows: promote the newest method per
-- user to default so checkout preselection works immediately after upgrade.
ALTER TABLE saved_payment_methods
    ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE saved_payment_methods p
SET is_default = TRUE
WHERE p.id = (
    SELECT q.id FROM saved_payment_methods q
    WHERE q.user_id = p.user_id
    ORDER BY q.created_at DESC, q.id DESC
    LIMIT 1
)
AND NOT EXISTS (
    SELECT 1 FROM saved_payment_methods d
    WHERE d.user_id = p.user_id AND d.is_default
);
