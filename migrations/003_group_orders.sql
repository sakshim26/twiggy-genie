CREATE TABLE group_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    host_user_id UUID NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,

    invite_hash TEXT NOT NULL UNIQUE
        CHECK (char_length(invite_hash) = 64),

    title TEXT NOT NULL
        CHECK (char_length(title) BETWEEN 1 AND 80),

    city TEXT NOT NULL,

    max_total INTEGER NOT NULL
        CHECK (max_total BETWEEN 1 AND 100000),

    status TEXT NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'TRANSFERRED', 'CANCELLED')),

    expires_at TIMESTAMPTZ NOT NULL
        DEFAULT NOW() + INTERVAL '24 hours',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    transferred_at TIMESTAMPTZ
);

CREATE TABLE group_members (
    group_id UUID NOT NULL
        REFERENCES group_orders(id) ON DELETE CASCADE,

    user_id UUID NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,

    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (group_id, user_id)
);

CREATE TABLE group_items (
    group_id UUID NOT NULL,

    user_id UUID NOT NULL,

    dish_id TEXT NOT NULL REFERENCES dishes(id),

    quantity INTEGER NOT NULL
        CHECK (quantity BETWEEN 1 AND 100),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (group_id, user_id, dish_id),

    FOREIGN KEY (group_id, user_id)
        REFERENCES group_members(group_id, user_id)
        ON DELETE CASCADE
);

CREATE INDEX group_members_user_idx
    ON group_members(user_id);

CREATE INDEX group_orders_host_idx
    ON group_orders(host_user_id, created_at DESC);
