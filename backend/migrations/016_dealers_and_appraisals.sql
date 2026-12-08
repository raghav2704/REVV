BEGIN;

-- Dealer accounts. A signed-in user applies with their business details and NZ
-- Motor Vehicle Traders Register number; an admin verifies and approves. Only
-- approved dealers get dealer-only features (trade-in appraisal, appraisal
-- history, the verified-dealer badge).
CREATE TABLE dealer_profiles (
    user_id INTEGER PRIMARY KEY
        REFERENCES users(id) ON DELETE CASCADE,
    business_name VARCHAR(120) NOT NULL,
    trader_number VARCHAR(12) NOT NULL
        CHECK (trader_number ~ '^M[0-9]{6,9}$'),
    region VARCHAR(60) NOT NULL,
    contact_phone VARCHAR(30) NOT NULL DEFAULT '',
    status VARCHAR(12) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
    admin_note VARCHAR(500) NOT NULL DEFAULT '',
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    reviewed_by INTEGER
        REFERENCES users(id) ON DELETE SET NULL
);

-- One live application or approval per trader number.
CREATE UNIQUE INDEX uq_dealer_profiles_trader_live
    ON dealer_profiles(trader_number)
    WHERE status IN ('pending', 'approved');

CREATE INDEX idx_dealer_profiles_status
    ON dealer_profiles(status, applied_at);

-- A dealer's saved trade-in appraisals. Photos are never stored: only the
-- structured result (identification, condition, price range, offer).
CREATE TABLE dealer_appraisals (
    id SERIAL PRIMARY KEY,
    dealer_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    label VARCHAR(80) NOT NULL DEFAULT '',
    result JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_dealer_appraisals_dealer
    ON dealer_appraisals(dealer_id, created_at DESC);

COMMIT;
