BEGIN;

-- REVV seller analytics (migration 010).
--
-- Adds what the seller dashboard needs and could not be derived before:
--   1. vehicles.listed_at: when a listing first went live (days listed).
--   2. vehicle_price_changes: an append-only price history.
--   3. vehicle_anon_view_events + analytics_daily_salts: de-duplicated views from
--      signed-out visitors. No IP address or user agent is stored. A visitor key is
--      SHA-256(daily random salt, listing, IP, user agent); the salt is deleted after
--      two days, so keys cannot be recomputed or linked across days.
--
-- Signed-in views keep using vehicle_view_events (migration 006), unchanged.
-- Everything here is additive: older application code ignores it safely.

-- 1. Days listed -----------------------------------------------------------
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS listed_at TIMESTAMPTZ;
-- TRUE when listed_at was backfilled by this migration: the real first-listed
-- time was never recorded, so the dashboard shows "at least N days".
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS listed_at_estimated BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE vehicles
SET listed_at = NOW(), listed_at_estimated = TRUE
WHERE listed_at IS NULL AND listing_status = 'active';

-- Stamp listed_at the first time a listing becomes active, whatever the write path.
CREATE OR REPLACE FUNCTION revv_stamp_listed_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.listing_status = 'active' AND NEW.listed_at IS NULL THEN
        NEW.listed_at := NOW();
        NEW.listed_at_estimated := FALSE;
    END IF;
    RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS vehicles_stamp_listed_at ON vehicles;
CREATE TRIGGER vehicles_stamp_listed_at
    BEFORE INSERT OR UPDATE OF listing_status ON vehicles
    FOR EACH ROW EXECUTE FUNCTION revv_stamp_listed_at();

-- 2. Price history -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS vehicle_price_changes (
    id BIGSERIAL PRIMARY KEY,
    vehicle_id INTEGER NOT NULL
        REFERENCES vehicles(id) ON DELETE CASCADE,
    old_price_nzd INTEGER NOT NULL CHECK (old_price_nzd > 0),
    new_price_nzd INTEGER NOT NULL CHECK (new_price_nzd > 0),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_price_changes_vehicle
    ON vehicle_price_changes(vehicle_id, changed_at DESC);

CREATE OR REPLACE FUNCTION revv_record_price_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO vehicle_price_changes (vehicle_id, old_price_nzd, new_price_nzd)
    VALUES (NEW.id, OLD.price_nzd, NEW.price_nzd);
    RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS vehicles_record_price_change ON vehicles;
CREATE TRIGGER vehicles_record_price_change
    AFTER UPDATE OF price_nzd ON vehicles
    FOR EACH ROW
    WHEN (OLD.price_nzd IS DISTINCT FROM NEW.price_nzd)
    EXECUTE FUNCTION revv_record_price_change();

-- 3. Signed-out views ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS analytics_daily_salts (
    day DATE PRIMARY KEY,
    salt BYTEA NOT NULL CHECK (octet_length(salt) = 32)
);

-- One counted view per anonymous visitor key, per listing, per NZ calendar day.
CREATE TABLE IF NOT EXISTS vehicle_anon_view_events (
    vehicle_id INTEGER NOT NULL
        REFERENCES vehicles(id) ON DELETE CASCADE,
    visitor_hash CHAR(64) NOT NULL,
    viewed_on DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (vehicle_id, visitor_hash, viewed_on)
);

CREATE INDEX IF NOT EXISTS idx_vehicle_anon_views_vehicle
    ON vehicle_anon_view_events(vehicle_id, viewed_on);

COMMIT;
