BEGIN;

-- Who may use premium dealer features.
-- plan 'beta'    : granted free by an admin during the invite-only beta.
-- plan 'premium' : reserved for paid subscriptions (no payment integration yet).
CREATE TABLE premium_entitlements (
    user_id INTEGER PRIMARY KEY
        REFERENCES users(id) ON DELETE CASCADE,
    plan VARCHAR(20) NOT NULL
        CHECK (plan IN ('beta', 'premium')),
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'revoked')),
    granted_by INTEGER
        REFERENCES users(id) ON DELETE SET NULL,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ,
    note VARCHAR(200) NOT NULL DEFAULT ''
);

-- Stored AI listing analyses: cache (same fingerprint = same inputs) and
-- the record used for per-dealer daily usage limits.
CREATE TABLE dealer_ai_analyses (
    id BIGSERIAL PRIMARY KEY,
    vehicle_id INTEGER NOT NULL
        REFERENCES vehicles(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    fingerprint CHAR(64) NOT NULL,
    ai_generated BOOLEAN NOT NULL,
    model VARCHAR(60) NOT NULL DEFAULT '',
    result JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_dealer_ai_vehicle
    ON dealer_ai_analyses(vehicle_id, user_id, created_at DESC);

CREATE INDEX idx_dealer_ai_usage
    ON dealer_ai_analyses(user_id, created_at)
    WHERE ai_generated;

COMMIT;
