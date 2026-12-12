CREATE TABLE sync_device_names (
    device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    name TEXT NOT NULL
);

CREATE TABLE sync_daily_budget (
    device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    day INTEGER NOT NULL,
    used INTEGER NOT NULL CHECK(used BETWEEN 1 AND 5)
);
CREATE INDEX sync_daily_budget_day ON sync_daily_budget(day);

CREATE TABLE sync_active_devices (
    group_id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE
);
