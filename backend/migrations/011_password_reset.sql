BEGIN;

-- Password reset links. Only a SHA-256 hash of each token is stored; tokens are
-- single-use, expire after 30 minutes, and a new request cancels older ones.
CREATE TABLE password_reset_tokens (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_password_reset_tokens_user
    ON password_reset_tokens(user_id, created_at);

COMMIT;
