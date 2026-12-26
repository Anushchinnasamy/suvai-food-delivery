-- One rider profile per login account: makes auto-create on admin
-- creation / first delivery load idempotent and race-safe.
-- De-duplicate any historical double-links first (keep the oldest row).
UPDATE delivery_partners dp
SET linked_user_id = NULL
WHERE dp.linked_user_id IS NOT NULL
  AND dp.id <> (SELECT MIN(dp2.id) FROM delivery_partners dp2
                WHERE dp2.linked_user_id = dp.linked_user_id);

CREATE UNIQUE INDEX uq_delivery_partners_linked_user
    ON delivery_partners(linked_user_id)
    WHERE linked_user_id IS NOT NULL;
