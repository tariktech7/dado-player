CREATE TABLE IF NOT EXISTS checkout_devices (
 subject TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, platform TEXT NOT NULL,
 credential_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS checkout_aliases (
 mac_hash TEXT NOT NULL, subject TEXT NOT NULL REFERENCES checkout_devices(subject),
 PRIMARY KEY(mac_hash, subject)
);
CREATE TABLE IF NOT EXISTS checkout_device_details (
 subject TEXT PRIMARY KEY REFERENCES checkout_devices(subject),
 registered_at INTEGER NOT NULL, trial_started_at INTEGER, device_type TEXT
);
CREATE TABLE IF NOT EXISTS checkout_pairs (
 token_hash TEXT PRIMARY KEY, subject TEXT NOT NULL REFERENCES checkout_devices(subject),
 expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS checkout_orders (
 id TEXT PRIMARY KEY, subject TEXT NOT NULL REFERENCES checkout_devices(subject),
 amount INTEGER NOT NULL, currency TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending',
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
 session_id TEXT UNIQUE, payment_id TEXT UNIQUE, paid_amount INTEGER, paid_currency TEXT,
 fee INTEGER, net INTEGER, settlement_currency TEXT, refunded_amount INTEGER NOT NULL DEFAULT 0,
 manual_hold INTEGER NOT NULL DEFAULT 0, last_lease_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS checkout_one_pending
 ON checkout_orders(subject) WHERE state IN ('pending', 'paid', 'disputed');
CREATE TABLE IF NOT EXISTS checkout_purchase_devices (
 order_id TEXT PRIMARY KEY REFERENCES checkout_orders(id),
 device_code TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS checkout_confirmations (
 order_id TEXT PRIMARY KEY REFERENCES checkout_orders(id),
 email TEXT NOT NULL, message TEXT NOT NULL,
 created_at INTEGER NOT NULL, sent_at INTEGER, receipt_id TEXT
);
CREATE TABLE IF NOT EXISTS checkout_events (
 key TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES checkout_orders(id),
 at INTEGER NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL, actor TEXT
);
CREATE TABLE IF NOT EXISTS checkout_limits (
 bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS checkout_withdrawals (
 order_id TEXT PRIMARY KEY REFERENCES checkout_orders(id),
 name TEXT NOT NULL, email TEXT NOT NULL, received_at INTEGER NOT NULL, receipt_id TEXT
);
CREATE TABLE IF NOT EXISTS checkout_recoveries (
 token_hash TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES checkout_orders(id),
 source TEXT NOT NULL, target TEXT NOT NULL REFERENCES checkout_devices(subject),
 expires_at INTEGER NOT NULL
);
