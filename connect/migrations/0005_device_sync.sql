CREATE TABLE sync_members (
    device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL,
    linked_at INTEGER NOT NULL
);
CREATE INDEX sync_members_group ON sync_members(group_id);

CREATE TABLE sync_invites (
    owner_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL UNIQUE,
    qr_hash TEXT NOT NULL UNIQUE,
    pending_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
    expires INTEGER NOT NULL
);
CREATE UNIQUE INDEX sync_one_join_request ON sync_invites(pending_id) WHERE pending_id IS NOT NULL;

CREATE TABLE sync_items (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id TEXT NOT NULL,
    profile_key TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('favorite','history')),
    item_key TEXT NOT NULL,
    changed_ms INTEGER NOT NULL,
    cipher TEXT NOT NULL,
    UNIQUE(group_id,profile_key,kind,item_key)
);
CREATE INDEX sync_items_updates ON sync_items(group_id,profile_key,seq);
