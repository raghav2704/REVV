BEGIN;

-- Offers and counter-offers expire if the other side doesn't respond in time
-- (72 hours by default; REVV_OFFER_TTL_HOURS). Each counter resets the window.
-- An expired negotiation can be reopened with a fresh offer; history is kept
-- in vehicle_offer_events.
ALTER TABLE vehicle_offers
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

-- Rows inserted without an explicit deadline still get one.
ALTER TABLE vehicle_offers
    ALTER COLUMN expires_at SET DEFAULT NOW() + INTERVAL '72 hours';

UPDATE vehicle_offers
SET expires_at = updated_at + INTERVAL '72 hours'
WHERE status IN ('pending_seller', 'pending_buyer')
  AND expires_at IS NULL;

ALTER TABLE vehicle_offers
    DROP CONSTRAINT IF EXISTS vehicle_offers_status_check;

ALTER TABLE vehicle_offers
    ADD CONSTRAINT vehicle_offers_status_check CHECK (status IN (
        'pending_seller',
        'pending_buyer',
        'accepted',
        'declined',
        'withdrawn',
        'expired'
    ));

-- A pending offer always has a deadline.
ALTER TABLE vehicle_offers
    ADD CONSTRAINT vehicle_offers_pending_has_expiry CHECK (
        status NOT IN ('pending_seller', 'pending_buyer') OR expires_at IS NOT NULL
    );

CREATE INDEX IF NOT EXISTS idx_vehicle_offers_pending_expiry
    ON vehicle_offers(expires_at)
    WHERE status IN ('pending_seller', 'pending_buyer');

COMMIT;
