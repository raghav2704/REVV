BEGIN;

-- REVV AI car advisor.
--
-- advisor_conversations holds each chat's model transcript server-side so the
-- client can never forge earlier assistant or tool turns, and so the history the
-- model sees is append-only (required by Claude's preserved thinking). The
-- transcript is the minimum needed to continue the chat; conversations expire
-- after 24 hours and are deleted by the app on access. No IP address is stored.
CREATE TABLE advisor_conversations (
    id UUID PRIMARY KEY,
    user_id INTEGER
        REFERENCES users(id) ON DELETE CASCADE,
    provider VARCHAR(20) NOT NULL,
    transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
    preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    turns INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_advisor_conversations_updated
    ON advisor_conversations(updated_at);

-- One row per UTC day: enforces the daily AI spend cap across all workers.
CREATE TABLE ai_usage_daily (
    day DATE PRIMARY KEY,
    requests INTEGER NOT NULL DEFAULT 0,
    input_tokens BIGINT NOT NULL DEFAULT 0,
    output_tokens BIGINT NOT NULL DEFAULT 0,
    cache_read_tokens BIGINT NOT NULL DEFAULT 0,
    cache_write_tokens BIGINT NOT NULL DEFAULT 0,
    cost_usd NUMERIC(10, 4) NOT NULL DEFAULT 0
);

COMMIT;
