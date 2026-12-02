BEGIN;

-- Signed-in users can report a public listing; admins review the queue.
CREATE TABLE listing_reports (
    id SERIAL PRIMARY KEY,
    vehicle_id INTEGER NOT NULL
        REFERENCES vehicles(id) ON DELETE CASCADE,
    reporter_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    reason VARCHAR(40) NOT NULL CHECK (reason IN (
        'misleading', 'wrong_price', 'already_sold', 'scam', 'offensive', 'other'
    )),
    details VARCHAR(1000) NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'reviewed', 'dismissed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);

-- One open report per person per listing.
CREATE UNIQUE INDEX idx_listing_reports_open_once
    ON listing_reports(vehicle_id, reporter_id) WHERE status = 'open';

CREATE INDEX idx_listing_reports_status
    ON listing_reports(status, created_at);

COMMIT;
