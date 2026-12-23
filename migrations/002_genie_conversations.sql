CREATE TABLE IF NOT EXISTS genie_conversations (
    user_id UUID PRIMARY KEY
        REFERENCES users(id) ON DELETE CASCADE,

    history JSONB NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(history) = 'array'),

    pending JSONB
        CHECK (
            pending IS NULL
            OR jsonb_typeof(pending) = 'object'
        ),

    last_order_id UUID
        REFERENCES orders(id) ON DELETE SET NULL,

    run_id UUID,
    lease_until TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CHECK (
        (run_id IS NULL AND lease_until IS NULL)
        OR
        (run_id IS NOT NULL AND lease_until IS NOT NULL)
    )
);
