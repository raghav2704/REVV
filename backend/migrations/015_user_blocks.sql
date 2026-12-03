BEGIN;

-- Users can block someone they've had a conversation with. A block stops the
-- blocked person's messages and new offers to the blocker.
CREATE TABLE user_blocks (
    blocker_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    blocked_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id)
);

CREATE INDEX idx_user_blocks_blocked
    ON user_blocks(blocked_id);

COMMIT;
