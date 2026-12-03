BEGIN;

-- Account deletion anonymises the user instead of deleting the row, so the other
-- party's conversations and offer history stay intact (they show "Deleted user").
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

COMMIT;
