BEGIN;

-- Dealerships (Sprint 2): organisations with branches and staff, verified by
-- REVV admins, plus an append-only audit log of sensitive actions.
--
-- Roles (enforced in app/dealers/permissions.py, never only in the UI):
--   owner, admin                    whole organisation
--   branch_manager, sales_manager,  their own branch (branch_id) unless NULL,
--   salesperson, inventory_manager  which means every branch

CREATE TABLE dealer_organisations (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    -- NZ Business Number (13 digits) and Motor Vehicle Traders Register number.
    nzbn VARCHAR(13) CHECK (nzbn ~ '^[0-9]{13}$'),
    mvtr_number VARCHAR(20),
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'verified', 'rejected', 'suspended')),
    status_note VARCHAR(300),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX idx_dealer_organisations_nzbn
    ON dealer_organisations(nzbn) WHERE nzbn IS NOT NULL;

CREATE TABLE dealer_branches (
    id SERIAL PRIMARY KEY,
    org_id INTEGER NOT NULL
        REFERENCES dealer_organisations(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    location VARCHAR(100) NOT NULL,
    phone VARCHAR(30),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, name),
    UNIQUE (org_id, id)
);

CREATE TABLE dealer_memberships (
    user_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    org_id INTEGER NOT NULL
        REFERENCES dealer_organisations(id) ON DELETE CASCADE,
    role VARCHAR(30) NOT NULL CHECK (role IN (
        'owner', 'admin', 'branch_manager', 'sales_manager', 'salesperson', 'inventory_manager'
    )),
    branch_id INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, org_id),
    -- A branch must belong to the same organisation.
    FOREIGN KEY (org_id, branch_id) REFERENCES dealer_branches(org_id, id) ON DELETE SET NULL (branch_id),
    -- Organisation-wide roles are never tied to a branch.
    CHECK (role NOT IN ('owner', 'admin') OR branch_id IS NULL)
);

CREATE INDEX idx_dealer_memberships_org
    ON dealer_memberships(org_id);

-- Every organisation keeps at least one owner (checked in the app on removal
-- and role changes; this index makes owner lookups cheap).
CREATE INDEX idx_dealer_memberships_owner
    ON dealer_memberships(org_id) WHERE role = 'owner';

-- Dealer listings belong to an organisation (and optionally a branch); the
-- existing owner_id stays the person who created the listing.
ALTER TABLE vehicles
    ADD COLUMN IF NOT EXISTS org_id INTEGER REFERENCES dealer_organisations(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS branch_id INTEGER REFERENCES dealer_branches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_vehicles_org
    ON vehicles(org_id, branch_id) WHERE org_id IS NOT NULL;

-- Append-only audit log for sensitive actions (dealer administration, staff and
-- role changes, verification decisions). The app never updates or deletes rows.
CREATE TABLE audit_log (
    id BIGSERIAL PRIMARY KEY,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    org_id INTEGER REFERENCES dealer_organisations(id) ON DELETE SET NULL,
    action VARCHAR(60) NOT NULL,
    target_type VARCHAR(30),
    target_id INTEGER,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_log_org
    ON audit_log(org_id, created_at DESC);

COMMIT;
