BEGIN;

-- Signed-in buyers can save a Smart Car Finder search (structured filters only;
-- the free-text description is never stored) and see new matches since they
-- last checked. Vehicle ids are serial, so "new" means id > last_seen_vehicle_id.
CREATE TABLE saved_searches (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    query VARCHAR(2000) NOT NULL,
    last_seen_vehicle_id INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_saved_searches_user
    ON saved_searches(user_id, created_at);

COMMIT;
