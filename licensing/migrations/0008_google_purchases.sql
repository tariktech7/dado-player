CREATE TABLE google_device_purchases (
 subject TEXT PRIMARY KEY REFERENCES devices(subject),
 token_id TEXT NOT NULL,
 license_id TEXT NOT NULL,
 is_test INTEGER NOT NULL DEFAULT 0,
 verified_at INTEGER NOT NULL
);
CREATE INDEX google_device_purchases_token ON google_device_purchases(token_id);
